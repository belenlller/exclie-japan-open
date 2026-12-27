CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    idempotency_key TEXT UNIQUE,            -- NULL once the key expired
    reference TEXT NOT NULL, kind TEXT NOT NULL, month TEXT NOT NULL,
    customer TEXT NOT NULL, code TEXT, total INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'cancelled'))
);
CREATE INDEX IF NOT EXISTS documents_reference ON documents (reference);
CREATE INDEX IF NOT EXISTS documents_month ON documents (month, status);
CREATE TABLE IF NOT EXISTS faults (reference TEXT PRIMARY KEY, fault TEXT NOT NULL);
