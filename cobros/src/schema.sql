CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('patient', 'tender', 'insurer', 'company')),
    name TEXT NOT NULL,
    code TEXT,                              -- fictional billing code; clients need it, patients do not
    patient_pct INTEGER NOT NULL DEFAULT 0  -- share the patient pays under rule "split"
);
CREATE TABLE IF NOT EXISTS tariffs (
    procedure TEXT NOT NULL, valid_from TEXT NOT NULL, price INTEGER NOT NULL CHECK (price >= 0),
    PRIMARY KEY (procedure, valid_from)
);
-- The study is typed once. Everything below is derived from it.
CREATE TABLE IF NOT EXISTS studies (
    id INTEGER PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES customers (id),
    client_id TEXT REFERENCES customers (id),   -- NULL: private patient, no third party
    moment TEXT NOT NULL, payer TEXT NOT NULL, done_on TEXT NOT NULL,
    procedures TEXT NOT NULL,                   -- JSON list
    status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'finished', 'cancelled'))
);
CREATE TABLE IF NOT EXISTS charges (
    id INTEGER PRIMARY KEY,
    study_id INTEGER NOT NULL UNIQUE REFERENCES studies (id),
    month TEXT NOT NULL,                        -- accounting month, not always the month of the study
    rule TEXT,                                  -- NULL: no rule for that combination
    net INTEGER NOT NULL, total INTEGER NOT NULL, due_now INTEGER NOT NULL, due_monthly INTEGER NOT NULL,
    voided INTEGER NOT NULL DEFAULT 0,
    CHECK (rule IS NULL OR due_now + due_monthly = total)
);
CREATE INDEX IF NOT EXISTS charges_month ON charges (month, id);
CREATE INDEX IF NOT EXISTS charges_without_rule ON charges (month) WHERE rule IS NULL;
CREATE TABLE IF NOT EXISTS charge_items (
    charge_id INTEGER NOT NULL REFERENCES charges (id), procedure TEXT NOT NULL, amount INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS charge_items_charge ON charge_items (charge_id);
CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY, charge_id INTEGER NOT NULL REFERENCES charges (id), month TEXT NOT NULL,
    method TEXT NOT NULL, amount INTEGER NOT NULL   -- negative: refund
);
CREATE INDEX IF NOT EXISTS payments_charge ON payments (charge_id);
CREATE INDEX IF NOT EXISTS payments_month ON payments (month);
-- What we asked the invoicing service to do. Written BEFORE calling it.
CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY,
    reference TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('invoice', 'credit')),
    charge_id INTEGER REFERENCES charges (id),  -- NULL: monthly invoice
    customer_id TEXT NOT NULL REFERENCES customers (id),
    month TEXT NOT NULL, total INTEGER NOT NULL CHECK (total > 0),
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'sending', 'issued', 'rejected', 'voiding', 'void')),
    folio TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS documents_charge ON documents (charge_id);
CREATE INDEX IF NOT EXISTS documents_month ON documents (month, status);
CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL REFERENCES documents (id),
    role TEXT NOT NULL, error TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS chart (              -- what the medical record shows about the bill
    id INTEGER PRIMARY KEY, study_id INTEGER NOT NULL REFERENCES studies (id), event TEXT NOT NULL, detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chart_study ON chart (study_id);
CREATE TABLE IF NOT EXISTS closings (
    month TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('closing', 'closed')),
    cursor INTEGER NOT NULL DEFAULT 0,          -- last charge already in the monthly list
    counted INTEGER NOT NULL DEFAULT 0, repriced INTEGER NOT NULL DEFAULT 0,
    report TEXT
);
CREATE TABLE IF NOT EXISTS statement_lines (
    charge_id INTEGER NOT NULL UNIQUE REFERENCES charges (id),
    month TEXT NOT NULL, client_id TEXT NOT NULL REFERENCES customers (id), amount INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS lines_month ON statement_lines (month, client_id);
