"""Step 1: study the old server before touching anything. It uses no equivalences: its job is to say which ones are needed."""
import re
from collections import Counter
from pathlib import Path

from . import images
from .convert import TABLES, Equivalences, SetAside
from .source import Source

ENCODINGS = ("cp932", "euc_jp")


def _reads(raw, encoding: str) -> str | None:
    try:
        return raw.decode(encoding)
    except (UnicodeDecodeError, AttributeError):
        return None


def survey(source: Source, old: images.Address, image_folder: Path, eq: Equivalences) -> dict:
    rows = {t: [o for _, o in source.rows(t)] for t in (*TABLES, "IMG")}
    keys = {t: {o[TABLES[t][0]] for o in rows[t]} for t in TABLES}

    # Encoding, per workstation: how many of its texts can be read as each, and how many can be read as BOTH and say different things.
    stations, both, example = {}, 0, None
    for o in rows["PAT"]:
        for raw in (o["NAMEK"], o["NAMEN"]):
            read = {e: _reads(raw, e) for e in ENCODINGS}
            seen = stations.setdefault(o["STN"], {"texts": 0, **dict.fromkeys(ENCODINGS, 0)})
            seen["texts"] += 1
            for e in ENCODINGS:
                seen[e] += read[e] is not None
            if None not in read.values() and read["cp932"] != read["euc_jp"]:
                both += 1
                example = example or {"hex": raw.hex(" ").upper(), **read, "station": o["STN"]}

    shape = lambda v: re.sub(r"\d", "9", v or "(empty)")
    shapes = Counter(re.sub("9+", "9", shape(v)) for v in [o["BIRTH"] for o in rows["PAT"]] + [o["EXDATE"] for o in rows["EXM"]])
    values = {"station": Counter(o["STN"] for o in rows["PAT"] + rows["DOC"]), "sex": Counter(o["SEX"] for o in rows["PAT"]),
              "modality": Counter(o["MOD"] for o in rows["EXM"]), "transfer_state": Counter(o["ST"] for o in rows["TRF"]),
              "task_state": Counter(o["ST"] for o in rows["ORD"]), "task_born": Counter(o["BORN"] for o in rows["ORD"])}
    shared = {t: Counter(source.classify(t, k).values()) for t, k in [(t, TABLES[t][0]) for t in TABLES] + [("IMG", "SOPUID")]}
    people = Counter((bytes(o["NAMEK"] or b""), o["BIRTH"]) for o in {o["PID"]: o for o in rows["PAT"]}.values())

    listed, sizes = images.listing(old), {p.stem: p.stat().st_size for p in Path(image_folder).glob("*.dcm")}
    indexed = {o["SOPUID"]: o["BYTES"] for o in rows["IMG"]}
    bad_dates = sum(not _date(eq, v) for v in [o["BIRTH"] for o in rows["PAT"]] + [o["EXDATE"] for o in rows["EXM"]])
    return {
        "origin": source.fingerprint(),
        "rows": {TABLES[t][1]: len(rows[t]) for t in TABLES} | {"images": len(rows["IMG"])},
        "bytes": {"database": source.path.stat().st_size, "images": sum(sizes.values())},
        "encoding": {"stations": stations, "read_as_both": both, "example": example},
        "dates": {"shapes": dict(shapes.most_common()), "impossible": bad_dates},
        "values": {k: dict(sorted(v.items(), key=lambda i: str(i[0]))) for k, v in values.items()},
        "without_equivalence": {k: sorted(str(v) for v in c if str(v) not in eq.map[k]) for k, c in values.items()},
        "quality": {
            "repeated_rows": sum(c["repeated"] for c in shared.values()),
            "one_number_two_people": len({o["PID"] for r, o in source.rows("PAT") if source.classify("PAT", "PID").get(r) == "key_conflict"}),
            "maybe_same_person": sum(n > 1 for n in people.values()),
            "exams_without_patient": sum(o["PID"] not in keys["PAT"] for o in rows["EXM"]),
            "images_missing": len(set(indexed) - set(sizes)),
            "images_damaged": sum(uid in sizes and sizes[uid] != size for uid, size in indexed.items()),
            "images_not_in_database": len(set(listed) - set(indexed)),
        },
        "documents_by_format": {str(k): v for k, v in sorted(Counter(o["VER"] for o in rows["DOC"]).items())},
        "in_progress": {"transfers": sum(o["ST"] == "1" for o in rows["TRF"]), "tasks": sum(o["ST"] in ("1", "2") for o in rows["ORD"])},
    }


def _date(eq: Equivalences, value) -> bool:
    try:
        return bool(eq.date(value, ""))
    except SetAside:
        return False
