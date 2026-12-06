-- Fluidtec Service Report database (Cloudflare D1 "fluidtec-service", or data/service.db on a PC).
--
-- Customers, plants, contact people and products live in the Quotation app's database
-- (D1 "fluidtec-quotation"), which this app only reads. The ids kept here (customer_id, address_id,
-- product_id) point there. Names and addresses are also copied onto each report, so an old report
-- never changes when a customer is edited later, and a customer typed here (not in the Quotation
-- app yet) still has its name.

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- failed password logins (office-PC mode only), used to slow down guessing
CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts(ip, ts);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sr_no TEXT NOT NULL UNIQUE,             -- FTC/SR/001/26-27
  seq INTEGER NOT NULL,
  fy TEXT NOT NULL,                       -- financial year, e.g. 26-27 (numbers restart every April)
  service_date TEXT NOT NULL,             -- YYYY-MM-DD

  -- our team
  service_person TEXT NOT NULL DEFAULT '',
  assistants TEXT NOT NULL DEFAULT '[]',  -- JSON array of names, in order (Assist 1, 2, ...)

  -- the customer (from the Quotation app's list, or typed here)
  customer_id INTEGER,
  address_id INTEGER,
  customer_name TEXT NOT NULL,
  address_label TEXT NOT NULL DEFAULT '', -- plant / unit
  address_text TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  incharge_name TEXT NOT NULL DEFAULT '',
  incharge_designation TEXT NOT NULL DEFAULT '',
  incharge_phone TEXT NOT NULL DEFAULT '',

  -- the work
  machine TEXT NOT NULL DEFAULT '',       -- e.g. 400 TON PRESS
  work_type TEXT NOT NULL DEFAULT '',     -- Breakdown, Installation, ...
  complaint TEXT NOT NULL DEFAULT '',     -- the problem reported
  work_done TEXT NOT NULL DEFAULT '',     -- "service attended"
  status TEXT NOT NULL DEFAULT 'done',    -- 'done' | 'pending' (more work to do)
  pending_work TEXT NOT NULL DEFAULT '',
  remarks TEXT NOT NULL DEFAULT '',
  materials TEXT NOT NULL DEFAULT '[]',   -- JSON [{ product_id, description, code_type, code, qty, unit }]: what is needed

  source TEXT NOT NULL DEFAULT '',        -- 'excel' for rows imported from SERVICE REPORT 2026.xlsx
  excel_customer TEXT NOT NULL DEFAULT '',-- the customer as written in the Excel sheet

  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_reports_date ON reports(service_date);
CREATE INDEX IF NOT EXISTS idx_reports_fy ON reports(fy, seq);
CREATE INDEX IF NOT EXISTS idx_reports_customer ON reports(customer_id);
CREATE INDEX IF NOT EXISTS idx_reports_customer_name ON reports(customer_name COLLATE NOCASE);

-- History of each report: created, edited, quotation / challan started from it
CREATE TABLE IF NOT EXISTS report_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_report_events ON report_events(report_id);

-- The dropdown lists. Most names are learned from saved reports (every name typed on a report is
-- offered next time). This table holds what was changed by hand in Settings:
--   kind 'staff' | 'work_type'; hidden = 1 takes a name off the dropdown (e.g. a misspelling)
CREATE TABLE IF NOT EXISTS picklist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kind, name)
);
