"""The new database. PostgreSQL when it is installed; SQLite otherwise. The rest of the code does not know which."""
import sqlite3
from pathlib import Path

TABLES = {
    "patients": "id TEXT PRIMARY KEY, name TEXT NOT NULL, kana TEXT NOT NULL, sex TEXT NOT NULL, birth DATE NOT NULL, written TEXT NOT NULL",
    "studies": "id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients, study_uid TEXT NOT NULL, fee BIGINT NOT NULL, "
               "modality TEXT NOT NULL, study_date DATE NOT NULL, written TEXT NOT NULL",
    "documents": "id TEXT PRIMARY KEY, study_id TEXT NOT NULL REFERENCES studies, format INTEGER NOT NULL, body BYTEA NOT NULL, "
                 "encoding TEXT NOT NULL, written TEXT NOT NULL",
    "transfers": "id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients, from_ward TEXT NOT NULL, to_ward TEXT NOT NULL, "
                 "state TEXT NOT NULL, written TEXT NOT NULL",
    "tasks": "id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients, transfer_id TEXT REFERENCES transfers, kind TEXT NOT NULL, "
             "ward TEXT NOT NULL, home_ward TEXT NOT NULL, born TEXT NOT NULL, state TEXT NOT NULL, review TEXT, written TEXT NOT NULL",
    "images": "id TEXT PRIMARY KEY, study_uid TEXT NOT NULL, content TEXT NOT NULL",
    # One line per row of the origin, saved in the same transaction as the row itself. This is what makes the load resumable.
    "ledger": "origin TEXT NOT NULL, ref TEXT NOT NULL, key TEXT NOT NULL, status TEXT NOT NULL, reason TEXT, fingerprint TEXT NOT NULL, "
              "original TEXT, PRIMARY KEY (origin, ref)",
    "plan": "id INTEGER PRIMARY KEY, fingerprint TEXT NOT NULL",
}


class Target:
    kind = "sqlite"

    def __init__(self, path: Path):
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA foreign_keys = ON")
        self._create()

    def _create(self) -> None:
        for name, columns in TABLES.items():
            self.execute(f"CREATE TABLE IF NOT EXISTS {name} ({columns})")
        self.commit()

    def execute(self, sql: str, values: tuple = ()) -> list[tuple]:
        return self.db.execute(sql, values).fetchall()

    def insert(self, table: str, row: dict) -> None:
        self.execute(f"INSERT INTO {table} ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})", tuple(row.values()))

    def all(self, table: str) -> dict[str, dict]:
        """{id: row} with dates as text and bytes as bytes, the same from either database."""
        names = [c.strip().split()[0] for c in TABLES[table].split(",")]
        clean = lambda v: bytes(v) if isinstance(v, (bytes, bytearray, memoryview)) else v if v is None or isinstance(v, int) else str(v)
        return {r[0]: dict(zip(names, map(clean, r))) for r in self.execute(f"SELECT {', '.join(names)} FROM {table} ORDER BY id")}

    def ledger(self) -> dict[tuple[str, str], dict]:
        names = ("origin", "ref", "key", "status", "reason", "fingerprint", "original")
        return {(r[0], r[1]): dict(zip(names, r)) for r in self.execute(f"SELECT {', '.join(names)} FROM ledger ORDER BY origin, ref")}

    def commit(self) -> None:
        self.db.commit()

    def rollback(self) -> None:
        self.db.rollback()

    def close(self) -> None:
        self.db.close()


class PostgresTarget(Target):
    kind = "postgresql"

    def __init__(self, **connection):
        import pg8000.dbapi
        self.db = pg8000.dbapi.connect(**connection)
        self._create()

    def execute(self, sql: str, values: tuple = ()) -> list[tuple]:
        cursor = self.db.cursor()
        cursor.execute(sql.replace("?", "%s"), values)
        return [tuple(r) for r in cursor.fetchall()] if cursor.description else []
