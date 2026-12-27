"""Old row -> new row, and back. Whatever has no equivalence raises SetAside; nothing is guessed."""
import datetime as dt
import hashlib
import json
import re
import tomllib
from pathlib import Path

from . import documents

RULES = Path(__file__).resolve().parent.parent / "rules"

# Old table: (key column, new table, {parent table: column that points to it}). Parents are always loaded first.
TABLES = {
    "PAT": ("PID", "patients", {}),
    "EXM": ("EXNO", "studies", {"PAT": "PID"}),
    "DOC": ("DOCNO", "documents", {"EXM": "EXNO"}),
    "TRF": ("TRNO", "transfers", {"PAT": "PID"}),
    "ORD": ("ORNO", "tasks", {"PAT": "PID", "TRF": "TRNO"}),
}


class SetAside(Exception):
    def __init__(self, reason: str, field: str):
        super().__init__(f"{reason}: {field}")
        self.reason, self.field = reason, field


def fingerprint(row: dict) -> str:
    """SHA-256 of a row. Bytes are hashed as bytes, so a wrong character set cannot hide."""
    return hashlib.sha256(to_json(row).encode()).hexdigest()


def to_json(row: dict) -> str:
    return json.dumps(row, sort_keys=True, ensure_ascii=False, separators=(",", ":"),
                      default=lambda v: {"hex": bytes(v).hex()} if isinstance(v, (bytes, memoryview)) else str(v))


def from_json(text: str) -> dict:
    return json.loads(text, object_hook=lambda d: bytes.fromhex(d["hex"]) if set(d) == {"hex"} else d)


class Equivalences:
    def __init__(self, path: Path = RULES / "equivalences.toml"):
        self.bytes = Path(path).read_bytes()
        self.map = tomllib.loads(self.bytes.decode())

    def code(self, kind: str, value) -> str:
        try:
            return self.map[kind][str(value)]
        except KeyError:
            raise SetAside("no_equivalence", kind) from None

    def text(self, raw: bytes, station: str, field: str) -> str:
        encoding = self.code("station", station)
        try:
            text = raw.decode(encoding)
        except (UnicodeDecodeError, AttributeError):  # AttributeError: the field was empty (NULL) or not bytes
            raise SetAside("unreadable_text", field) from None
        if "\0" in text:
            raise SetAside("unreadable_text", field)
        return text

    def date(self, written: str, field: str) -> str:
        """'S45.3.12', 'R01.05.01', '昭和45年3月12日', '元年', '19700312', '1970/03/12' -> '1970-03-12'."""
        text = (written or "").strip()
        try:
            if m := re.fullmatch(r"(\d{4})[/.-]?(\d{2})[/.-]?(\d{2})", text, re.ASCII):
                return dt.date(*map(int, m.groups())).isoformat()
            m = re.fullmatch(r"([MTSHR]|明治|大正|昭和|平成|令和)(\d{1,2}|元)[.年](\d{1,2})[.月](\d{1,2})日?", text, re.ASCII)
            if m:
                letter = {"明治": "M", "大正": "T", "昭和": "S", "平成": "H", "令和": "R"}.get(m[1], m[1])
                era = self.map["era"][letter]
                year = 1 if m[2] == "元" else int(m[2])
                date = dt.date(era["start"].year + year - 1, int(m[3]), int(m[4]))
                if year >= 1 and era["start"] <= date <= era.get("written_until", era["until"]):
                    return date.isoformat()
        except (ValueError, KeyError):
            pass
        raise SetAside("impossible_date", field)


def convert(table: str, old: dict, eq: Equivalences) -> dict:
    """New row for an old one. `written` keeps codes and dates exactly as the old system had them."""
    if table == "PAT":
        new = {"id": old["PID"], "name": eq.text(old["NAMEK"], old["STN"], "NAMEK"),
               "kana": eq.text(old["NAMEN"], old["STN"], "NAMEN"),
               "sex": eq.code("sex", old["SEX"]), "birth": eq.date(old["BIRTH"], "BIRTH")}
        written = {k: old[k] for k in ("SEX", "BIRTH", "STN")}
        for column, text in (("NAMEK", new["name"]), ("NAMEN", new["kana"])):
            if not _writes_back(text, eq.code("station", old["STN"]), old[column]):
                written[column] = old[column]  # same letter, two codes (髙): keep the original bytes too
    elif table == "EXM":
        if not isinstance(old["FEE"], int):
            raise SetAside("impossible_amount", "FEE")
        new = {"id": old["EXNO"], "patient_id": old["PID"], "study_uid": old["SUID"], "fee": old["FEE"],
               "modality": eq.code("modality", old["MOD"]), "study_date": eq.date(old["EXDATE"], "EXDATE")}
        written = {k: old[k] for k in ("MOD", "EXDATE")}
    elif table == "DOC":
        if old["VER"] not in documents.READERS:
            raise SetAside("unknown_format", "VER")
        # The document travels untouched, with what is needed to read it: its format and its encoding.
        new = {"id": old["DOCNO"], "study_id": old["EXNO"], "format": old["VER"], "body": bytes(old["BODY"]),
               "encoding": eq.code("station", old["STN"])}
        try:
            documents.read(new["format"], new["body"], new["encoding"])
        except documents.Unreadable:
            raise SetAside("unreadable_document", "BODY") from None
        written = {"STN": old["STN"]}
    elif table == "TRF":
        new = {"id": old["TRNO"], "patient_id": old["PID"], "from_ward": old["FROMW"], "to_ward": old["TOW"],
               "state": eq.code("transfer_state", old["ST"])}
        written = {"ST": old["ST"]}
    else:
        new = {"id": old["ORNO"], "patient_id": old["PID"], "transfer_id": old["TRNO"], "kind": old["KIND"],
               "ward": old["WARD"], "home_ward": old["HOMEW"], "born": eq.code("task_born", old["BORN"]),
               "state": eq.code("task_state", old["ST"]), "review": None}
        written = {"BORN": old["BORN"], "ST": old["ST"]}
    for column, value in new.items():
        if value is None and column not in ("transfer_id", "review"):
            raise SetAside("empty_field", column)
    return new | {"written": to_json(written)}


def rebuild(table: str, new: dict, eq: Equivalences) -> dict:
    """The way back: the old row, written again from the new one. The check compares it with the origin, byte by byte."""
    w = from_json(new["written"])
    if table == "PAT":
        encoding = eq.code("station", w["STN"])
        return {"PID": new["id"], "NAMEK": w.get("NAMEK") or new["name"].encode(encoding),
                "NAMEN": w.get("NAMEN") or new["kana"].encode(encoding), "SEX": w["SEX"], "BIRTH": w["BIRTH"], "STN": w["STN"]}
    if table == "EXM":
        return {"EXNO": new["id"], "PID": new["patient_id"], "SUID": new["study_uid"], "MOD": w["MOD"],
                "EXDATE": w["EXDATE"], "FEE": new["fee"]}
    if table == "DOC":
        return {"DOCNO": new["id"], "EXNO": new["study_id"], "VER": new["format"], "BODY": new["body"], "STN": w["STN"]}
    if table == "TRF":
        return {"TRNO": new["id"], "PID": new["patient_id"], "FROMW": new["from_ward"], "TOW": new["to_ward"], "ST": w["ST"]}
    return {"ORNO": new["id"], "PID": new["patient_id"], "TRNO": new["transfer_id"], "KIND": new["kind"],
            "WARD": new["ward"], "HOMEW": new["home_ward"], "BORN": w["BORN"], "ST": w["ST"]}


def _writes_back(text: str, encoding: str, raw: bytes) -> bool:
    try:
        return text.encode(encoding) == raw
    except UnicodeEncodeError:
        return False
