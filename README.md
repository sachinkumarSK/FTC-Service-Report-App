# Fluidtec Service Reports

Records every service visit to a customer: who went, where, which machine, the complaint, cause and solution, and what is still pending. From a report, **Make quotation** or **Make DC** opens the Quotation app or the DC app with everything already filled in, and the report can be printed for the customer to sign and seal.

**Online at https://service.fluidteccontrols.com** (live since 5 Dec 2026). It runs on Cloudflare (free plan) next to quote.fluidteccontrols.com and dc.fluidteccontrols.com.

## Using it

- **On a PC or phone**: open https://service.fluidteccontrols.com, enter your email and the code Cloudflare emails you. The sign-in lasts a month.
- **On a phone**: open it in Chrome, then **⋮ → Add to Home screen** to use it like an app.
- **Who can sign in**: Cloudflare dashboard → Zero Trust → Access → **Policies** → *fluidtec controls Service Report* → the **Emails** list. Add or remove an email there; no code change. The policy must stay an **Emails** rule (a "Login Methods" rule alone would let anyone in).

## What it does

- **Almost no typing.** Everything is a dropdown or a tap:
  - **Service person and assistants**: tap a name chip (most frequent first); as many assistants as needed, in order (Assist 1, 2, 3 …).
  - **Customer**: the Quotation app's customer list, with plants ("DEVI POLYMERS → Unit -B").
  - **Incharge person**: that customer's saved contacts plus people met on earlier visits (this plant first).
  - **Machine**: machines already serviced at that customer (this plant first, with visit counts), then machine names used elsewhere.
  - **Type of work**: Breakdown, Installation, Commissioning …
  - **Materials** (optional): search the Quotation app's product list.
- **A new name typed in any box is added to the dropdown** from then on: staff member, machine, incharge person or customer.
- **Last visit**: picking a customer shows the last visit; one tap fills the same plant, machine and incharge.
- **Complaint / Cause / Solution**, time in and out, remarks.
- **A job over several days is one report**: on a pending report, **Add next day's work** (date, team, time, work done) and save it as *still pending* or *completed*, or tap **Mark completed**. It shows as **Work pending** until completed. **New visit, same machine** starts a new report from a completed one.
- **Materials have a type**: *Spare* (goes on the quotation), *Our tool* (returnable, must come back), *For trial* (returnable: e.g. three pump sizes, the one that fits stays). Our tools never go onto a quotation.
- **Make quotation**: a new quotation in the Quotation app with the customer, plant, Kind Attn and materials filled in. Its *Your Reference* is `Service Report FTC/SR/012/26-27 dt …`, and **the service report is printed after the quotation**, so it goes with the quotation PDF (WhatsApp, email, download).
- **Make DC / Raise DC**: choose *Returnable – our tools*, *Returnable – for trial* (with the return date), *Billed* or *Unbilled*, tick the items; the DC app opens with the challan set up (customer, contact, items, purpose, return date). The report number goes in the challan note.
- **Made from this report**: the quotations (with their status: Awaiting order, Order received, Billed, Cleared, Closed, Revised) and challans made from the report.
- **Printed service report (PDF)**: **Print / PDF**, **Download PDF**, **Share PDF**. Same letterhead as the challan. Customer, Kind Attn, number, dates and status, machine and team, Complaint / Cause / Solution, the days on site, pending work, materials with their type; at the bottom of the page: customer feedback tick-boxes, remarks, a seal box and the signatures (customer, service engineer, For Fluidtec Controls with the signature from the Quotation app's settings).
- **Staff service report** (tab): a period (last 7 / 10 / 15 / 30 days, this month, last month or any dates) and a person:
  - **One person**: days with service work, visits, as service person / assistant, Sundays worked, a day-by-day register, customers visited, who they worked with, every visit; the **Staff Service Report** PDF ends with a summary.
  - **Everyone**: days worked per person; the **Team work register** PDF shows every person against every date.
- **Numbers**: `FTC/SR/001/26-27`, restarting every April. Settings → *Report numbers* to continue from another number.
- **Settings**: our service staff (add, hide, **Rename** a misspelling on every report), types of work, export to Excel (CSV, one row per day, same columns as the old sheet plus Cause and times), JSON backup.
- **History**: all 516 rows of `SERVICE REPORT 2026.xlsx` (Nov 2025 – Nov 2026) are in, numbered in date order (25-26: 001–203, 26-27: 001–313).

## How it is hosted (Cloudflare)

| Part | Cloudflare | |
| --- | --- | --- |
| Web app (`dist/`) and API (`api/` via `worker/index.js`) | Worker `fluidtec-service` | `service.fluidteccontrols.com` |
| Service reports, staff list, settings | D1 `fluidtec-service` (binding `DB`) | this app's own database |
| Customers, plants, contacts, products, quotations | D1 `fluidtec-quotation` (binding `QDB`) | **the Quotation app's own database, not a copy; read only** |
| Challans made from reports | D1 `fluidtec-dc` (binding `DCDB`) | read only |
| Sign-in | Zero Trust → Access application **service** | policy *fluidtec controls Service Report* |

- **This app never changes the Quotation or DC data**: every query on them is a `SELECT`, and migrations never run on them (in `wrangler.jsonc` their `migrations_dir` is a folder that does not exist). A customer or person typed on a report is kept on the report; it reaches the Quotation app's list when a quotation is made from the report.
- **Sign-in is checked twice**: Cloudflare Access sits in front of the whole site, and the Worker checks Access's signed token itself (`api/access.js`, with `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` in `wrangler.jsonc`). If the Access application is ever recreated, put its new **AUD tag** in `ACCESS_AUD` and run `npm run cf:deploy`.
- **The other two apps** read this app's database: the Quotation app (binding `SRDB`, read only) to print the service report after a quotation; the DC app only receives the link.

### Day-to-day commands (in this folder)

| Task | Command |
| --- | --- |
| Publish changes | `npm test`, then `npm run cf:deploy` |
| Download a backup of the service database | `npm run cf:backup` (saves `data/service-cloudflare-backup.sql`) |
| Database change | add a new numbered file in `migrations/` (never edit an applied one), then `npm run cf:migrate` |
| Change the service report PDF | edit `src/pdf/servicePdf.js`, copy it to `../Quotation_App/src/pdf/servicePdf.js` (a test checks they match), deploy both apps |

Wrangler is logged in on this PC (`npx wrangler whoami`). Backups taken before the first release: `../Quotation_App/data/live-before-service-report-release.sql`, `../Deliver_Challan_Generation/data/dc-live-before-service-report-release.sql`.

## Trying changes on this PC first (optional)

The online app is the one to use. For trying a code change before publishing, the three apps can run on this PC on **test copies** of the data (nothing typed there reaches the online data):

```
npm install                      (once)
npm run copy-master -- --live    fresh test copy of the online Quotation data (reads only)
npm run local                    the three apps: service :3200, quotation :3201, DC :3202
```

`npm run local -- --build` after code changes; `Ctrl+C` stops all three. `start-local.bat` does the same. Test data lives in `data/` (`service.db`, `quotation.db`, `test-dc/`); the other apps' own `data/` folders are not used.

## The Excel import

`scripts/import_excel.py` matches the sheet's short customer names to the Quotation app's customers and plants (table `CUSTOMERS` at the top of the script), e.g. `DEVI GUINDY` → DEVI POLYMERS PVT LTD, Unit -B; `SBL PADI` → SUNDARAM BRAKE LININGS LTD, Padi Plant.

- Not matched, kept as written: `SAF TVM` (42 visits), `SRKF` (9), `SRKF PMM` (4), `SIVASAKTHI INDUSTRIES` (7), `MMF PADAPAI` (2), `PHEONIX` (1).
- Matched, worth a look: `SGI AUTOMATION` → SGI AUTOMOTIVE PVT LTD; `ADDISON` → ADDISON & CO; `SONA COMSTAR` → SONA BLW PRECISION FORGINGS LTD; `SUPER AUTO KPM` → SUPER AUTO FORGE, Kanchipuram plant.
- Staff spellings merged: `PANEER`/`PANNEET` → PANNEER, `SUKHVINDAR` → SUKVINDAR.

The import was done once (online: `npm run cf:import-excel`). **Do not run it again online** now that reports are being made in the app: it replaces the imported rows and their numbers start from 001.

## Changes made in the other two apps

| App | File | Change |
| --- | --- | --- |
| Quotation | `src/lib/fromService.js`, `src/pages/QuoteEditor.jsx` | `#/quote/new?sr=…` starts a quotation from a service report (same checks as the DC link); the report number goes into *Your Reference* |
| Quotation | `src/pdf/servicePdf.js`, `src/pdf/quotePdf.js`, `src/pages/QuoteView.jsx`, `api/app.js` (`/api/service-report`) | the service report printed after the quotation; `wrangler.jsonc` binding `SRDB` (read only) |
| DC | `src/lib/fromService.js`, `src/pages/DcEditor.jsx` | `#/dc/new?type=…&sr=…` fills customer, plant, contact, items, purpose and return date; the report number in the note |

Without a service report in the link, both apps work exactly as before.

## Project layout

| Path | What it is |
| --- | --- |
| `api/app.js` | REST API (Hono): reports, days, dropdown lists, staff list, export. Same code on Cloudflare and this PC |
| `api/master.js` | Reading the Quotation data and the challans / quotations made from a report. SELECT only |
| `migrations/` | Service database tables (`0001_init.sql`, `0002_days_cause.sql`) |
| `src/pages/SrEditor.jsx` | The report form |
| `src/pages/DayEditor.jsx` | Next day of a pending job |
| `src/pages/SrView.jsx` | A report: Make quotation / Make DC / Raise DC, days, links, history |
| `src/pages/StaffReport.jsx` | Staff service report |
| `src/pdf/servicePdf.js` | The service report PDF (**shared** with the Quotation app) |
| `src/pdf/srPdf.js` | Staff service report and team register PDFs |
| `src/lib/staffReport.js` | Days worked, Sundays, visits per person (screen, PDF and tests) |
| `src/lib/links.js` | What Make quotation / Make DC send (in the link after `#`, never to a server) |
| `src/lib/sr.js`, `src/lib/validate.js` | Numbers, names, material types, checks (app and server) |
| `scripts/import_excel.py` | Excel history import |
| `scripts/local-suite.mjs` | `npm run local` |
| `src/styles.css`, `src/suite.css`, `src/components/ui.jsx`, `src/lib/rich.js`, `src/pdf/common.js` | Copied from the DC app so the apps look and print the same |
