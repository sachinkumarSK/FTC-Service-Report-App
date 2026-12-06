"""
Imports the service history from SERVICE REPORT 2026.xlsx into the service report database.

    python scripts/import_excel.py [--xlsx FILE] [--db data/quotation.db] [--out data/excel-import.sql]

Writes a .sql file (it does not change any database itself):
  * this PC:     npm run import-excel          (makes the file, then loads it into data/service.db)
  * Cloudflare:  npm run cf:import-excel       (makes the file, then runs it on D1 fluidtec-service)

Each Excel row becomes one service report, numbered FTC/SR/001/25-26 ... in date order per financial year.
Running it again replaces the rows imported before (source = 'excel'); reports made in the app are kept.
Import ONCE, before reports are made in the app: the numbers start from 001 in each year.

The short customer names in the sheet ("DEVI GUINDY", "SBL PADI") are matched to the Quotation app's
customers and plants with the table CUSTOMERS below. Names not in it are kept as written in the sheet,
and the app offers them as typed customers. The quotation database is only read (to find the ids).
"""
import argparse
import datetime
import json
import os
import re
import sqlite3
import sys

import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Excel name -> (Quotation app customer name, plant)   plant: 'label:<plant label>' | 'addr:<words in the address>' | None
CUSTOMERS = {
    'A VALEO CLUTCH': ('AMALGAMATION VALEO CLUTCH (P) LTD', None),
    'ADDISON': ('ADDISON & CO', None),
    'ADDISION': ('ADDISON & CO', None),
    'AMAGALGAMATION REPCO': ('AMALGAMATION REPCO LTD', None),
    'REPCO RGD': ('AMALGAMATION REPCO LTD', 'label:RGD'),
    'BLORE GODREJ': ('GODREJ INTRALOGISTICS PRIVATE LIMITED', None),
    'GODREJ BLORE': ('GODREJ INTRALOGISTICS PRIVATE LIMITED', None),
    'GODREJ': ('GODREJ & BOYCE MFG. CO. LTD', None),
    'GODREJ & BOYCE': ('GODREJ & BOYCE MFG. CO. LTD', None),
    'BS&B': ('BS & B SAFETY SYSTEMS (INDIA) LTD', None),
    'COASTEL STEELS': ('COASTEL STEELS', None),
    'DEVI EKKATUTHANGAL': ('DEVI POLYMERS PVT LTD', 'label:Unit -C'),
    'DEVI UNIT C': ('DEVI POLYMERS PVT LTD', 'label:Unit -C'),
    'DEVI GUINDY': ('DEVI POLYMERS PVT LTD', 'label:Unit -B'),
    'ICF': ('ICF - SHELL DIVISION', None),
    'INDUSTRAIL RUBBER': ('INDUSTRIAL RUBBER PRODUCTS', None),
    'KARPAGAM ENGINNERS': ('KARPAGAM ENGINEERS PVT LTD', None),
    'KRS INDUSTRIES': ('K.R.S. INDUSTRIES & COMPANY', None),
    'LIASON': ('LIASON ENGINEERS PVT LTD', None),
    'LUCAS TVS': ('LUCAS-TVS LTD', None),
    'M. K. ENGINEERING': ('M.K. ENGINEERING WORKS', None),
    'MADRAS RADIATORS': ('MADRAS RADIATORS AND PRESSINGS LTD', None),
    'MECHOLIGHT': ('MECHOLIGHT COMPONENTS (CHENGAI) PVT LTD', None),
    'METAL FORM': ('METAL FORMS PVT LTD', None),
    'MIL INDUSTRIES': ('MIL INDUSTRIES LTD', None),
    'PALLAVAM TANNERS': ('PALLAVARAM TANNERS INDUSTRIAL EFFLUENT TREATMENT CO LTD', None),
    'PENNAR': ('PENNAR INDUSTRIES LTD', None),
    'R.K. INDUSTRIES': ('R.K. INDUSTRIES', None),
    'RANE BRAKE LINE': ('RANE BRAKE LININGS LTD', None),
    'SBL PADI': ('SUNDARAM BRAKE LININGS LTD', 'label:Padi Plant'),
    'SUNDARAM BRAKE PADI': ('SUNDARAM BRAKE LININGS LTD', 'label:Padi Plant'),
    'SFL PADI': ('SUNDRAM FASTENERS LTD', 'addr:Padi'),
    'SUNDARAM FASTENERS': ('SUNDRAM FASTENERS LTD', None),
    'SGI AUTOMATION': ('SGI AUTOMOTIVE PVT LTD', None),
    'SHARADA CERAMICS': ('SHARADAA CERAMICS PVT LTD', None),
    'SONA COMSTAR': ('SONA BLW PRECISION FORGINGS LTD', None),
    'SREE MPF': ('SREE M.P.F. INDUSTRIES', None),
    'SREE MPF IND': ('SREE M.P.F. INDUSTRIES', None),
    'SS ENGINEERS': ('SS. ENGINEERS & ASSOCIATES', None),
    'SS INDUSTRIES': ('S.S. INDUSTRIES', None),
    'STEEL STEIPS': ('STEEL STRIPS WHEELS LTD', None),
    'SUN FAB 2': ('SUN FAB', 'label:Plant 2'),
    'SUPER AUTO KPM': ('SUPER AUTO FORGE PVT LTD', 'addr:Kanchipuram'),
    'WHEELS INDIA LTD': ('WHEELS INDIA LIMITED', None),
}

# the same person written two ways in the sheet -> one name
STAFF_SPELLING = {'PANEER': 'PANNEER', 'PANNEET': 'PANNEER', 'SUKHVINDAR': 'SUKVINDAR'}


def clean(v):
    return re.sub(r'\s+', ' ', str(v or '')).strip()


def staff(v):
    n = re.sub(r'^(MR|MRS|MS|DR)\.?\s+', '', clean(v).upper())
    if n in ('', 'NIL', 'NONE', '-'):
        return ''
    return STAFF_SPELLING.get(n, n)


def fy_of(d):
    start = d.year if d.month >= 4 else d.year - 1
    return f'{start % 100:02d}-{(start + 1) % 100:02d}'


def sql(v):
    if v is None:
        return 'NULL'
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--xlsx', default=os.path.join(ROOT, 'SERVICE REPORT 2026.xlsx'))
    ap.add_argument('--db', default=os.path.join(ROOT, 'data', 'quotation.db'), help='the Quotation database (read only), to find customer ids')
    ap.add_argument('--out', default=os.path.join(ROOT, 'data', 'excel-import.sql'))
    ap.add_argument('--prefix', default='FTC/SR/')
    a = ap.parse_args()

    q = sqlite3.connect(f'file:{a.db}?mode=ro', uri=True)
    customers = {name.upper(): cid for cid, name in q.execute('SELECT id, name FROM customers')}
    addresses = {}
    for aid, cid, label, addr, gstin in q.execute('SELECT id, customer_id, label, address, gstin FROM addresses ORDER BY sort, id'):
        addresses.setdefault(cid, []).append((aid, label or '', addr or '', gstin or ''))

    def resolve(excel_name):
        m = CUSTOMERS.get(excel_name)
        if not m:
            return None, None, excel_name, '', '', ''
        name, plant = m
        cid = customers.get(name.upper())
        if not cid:
            print(f'  ! "{name}" is not in the Quotation database: "{excel_name}" kept as written', file=sys.stderr)
            return None, None, excel_name, '', '', ''
        addrs = addresses.get(cid, [])
        pick = None
        if plant and plant.startswith('label:'):
            pick = next((x for x in addrs if x[1].strip().lower() == plant[6:].lower()), None)
        elif plant and plant.startswith('addr:'):
            pick = next((x for x in addrs if plant[5:].lower() in x[2].lower()), None)
        elif len({x[2].strip() for x in addrs}) == 1:
            pick = addrs[0]  # one address (or the same one saved several times)
        if plant and not pick:
            print(f'  ! plant {plant} of {name} not found: "{excel_name}" saved without the plant', file=sys.stderr)
        if pick:
            return cid, pick[0], name, pick[1], pick[2].replace('\r\n', '\n'), pick[3]
        return cid, None, name, '', '', ''

    ws = openpyxl.load_workbook(a.xlsx, read_only=True, data_only=True).active
    rows = []
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not r or not isinstance(r[0], (datetime.date, datetime.datetime)) or not clean(r[8]):
            continue
        rows.append(r)
    rows.sort(key=lambda r: r[0])  # numbers in date order (stable: same-day rows keep the sheet order)

    seq = {}
    out = [
        '-- Service history imported from SERVICE REPORT 2026.xlsx (scripts/import_excel.py). Replaces an earlier import.',
        "DELETE FROM report_events WHERE report_id IN (SELECT id FROM reports WHERE source = 'excel');",
        "DELETE FROM reports WHERE source = 'excel';",
    ]
    unmatched = {}
    for r in rows:
        d = r[0].date() if isinstance(r[0], datetime.datetime) else r[0]
        fy = fy_of(d)
        seq[fy] = seq.get(fy, 0) + 1
        no = f'{a.prefix}{seq[fy]:03d}/{fy}'
        lead = staff(r[3])
        assistants = []
        for x in r[4:8]:
            n = staff(x)
            if n and n != lead and n not in assistants:
                assistants.append(n)
        excel_name = clean(r[8]).upper()
        cid, aid, cname, label, addr, gstin = resolve(excel_name)
        if not cid:
            unmatched[excel_name] = unmatched.get(excel_name, 0) + 1
        remarks = clean(r[12]) if len(r) > 12 else ''
        values = {
            'sr_no': no, 'seq': seq[fy], 'fy': fy, 'service_date': d.isoformat(), 'last_date': d.isoformat(), 'completed_date': d.isoformat(),
            'service_person': lead, 'assistants': json.dumps(assistants),
            'customer_id': cid, 'address_id': aid, 'customer_name': cname, 'address_label': label, 'address_text': addr, 'gstin': gstin,
            'incharge_name': clean(r[9]), 'machine': clean(r[10]).upper(), 'work_done': str(r[11] or '').strip(),
            'status': 'done', 'remarks': remarks, 'source': 'excel', 'excel_customer': excel_name, 'created_by': 'Excel import',
        }
        cols = ', '.join(values)
        out.append(f'INSERT INTO reports ({cols}) VALUES ({", ".join(sql(v) for v in values.values())});')

    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    with open(a.out, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(out) + '\n')
    print(f'\n  {len(rows)} reports -> {a.out}')
    print('  numbers: ' + ', '.join(f'{fy}: 001-{n:03d}' for fy, n in sorted(seq.items())))
    if unmatched:
        print('  kept as written in the sheet (not matched to a Quotation app customer):')
        for n, c in sorted(unmatched.items()):
            print(f'    {n} ({c})')


if __name__ == '__main__':
    main()
