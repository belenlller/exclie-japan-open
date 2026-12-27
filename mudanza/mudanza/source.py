"""The old server's database. It is opened read-only: SQLite itself refuses any write."""
import hashlib
import sqlite3
from collections import defaultdict
from pathlib import Path

from .convert import fingerprint


class Source:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.db = sqlite3.connect(f"{self.path.resolve().as_uri()}?mode=ro", uri=True)
        self.db.row_factory = sqlite3.Row

    def rows(self, table: str) -> list[tuple[str, dict]]:
        """[(row number, row)] in order. Table names come from our own constants, never from outside."""
        result = []
        for row in self.db.execute(f"SELECT * FROM {table} ORDER BY ROWNO"):
            old = dict(row)
            result.append((str(old.pop("ROWNO")), old))
        return result

    def classify(self, table: str, key: str) -> dict[str, str]:
        """Rows that share a key. Identical ones: the first stays, the rest are 'repeated'. Different ones: all 'key_conflict'."""
        groups = defaultdict(list)
        for ref, old in self.rows(table):
            groups[old[key]].append((ref, fingerprint(old)))
        result = {}
        for group in groups.values():
            if len({f for _, f in group}) > 1:
                result.update({ref: "key_conflict" for ref, _ in group})
            else:
                result.update({ref: "repeated" for ref, _ in group[1:]})
        return result

    def fingerprint(self) -> str:
        """Of everything stored, table by table. If one letter of the origin changes, this changes."""
        h = hashlib.sha256()
        for table in ("PAT", "EXM", "DOC", "TRF", "ORD", "IMG"):
            for ref, old in self.rows(table):
                h.update(f"{table}:{ref}:{fingerprint(old)}\n".encode())
        return h.hexdigest()

    def close(self) -> None:
        self.db.close()
