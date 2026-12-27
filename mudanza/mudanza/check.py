"""Compare the destination with the origin, row by row and image by image. One difference blocks the change of system."""
import hashlib
import shutil
from pathlib import Path

from . import images
from .convert import TABLES, Equivalences, SetAside, convert, fingerprint, from_json, rebuild, to_json
from .source import Source
from .target import Target


def check(source: Source, target: Target, eq: Equivalences, old: images.Address, new: images.Address, work: Path, tool=None) -> dict:
    results, ledger = [], target.ledger()

    def compare(what: str, name: str, origin, destination) -> None:
        results.append({"what": what, "name": name, "origin": origin, "destination": destination, "ok": origin == destination})

    differences = []  # rows of the destination that are not what the origin says
    for table, (key, new_table, _) in TABLES.items():
        rows, stored = source.rows(table), target.all(new_table)
        lines = {ref: line for (origin, ref), line in ledger.items() if origin == table}
        loaded = [(ref, was) for ref, was in rows if lines.get(ref, {}).get("status") == "loaded"]
        others = sum(line["status"] != "loaded" for line in lines.values())
        compare("count", new_table, len(rows), len(stored) + others)
        good = 0
        for ref, was in loaded:
            if (row := stored.pop(was[key], None)) is not None and _same(table, was, row, eq):
                good += 1
            else:
                differences.append([new_table, was[key], "changed" if row else "missing"])
        differences += [[new_table, id_, "extra"] for id_ in stored]
        compare("rows", new_table, len(rows) - others, good)
        compare("kept", new_table, others, sum(_kept(ref, was, lines.get(ref)) for ref, was in rows))
        if table == "EXM":
            left_out = sum(was["FEE"] for ref, was in rows if lines.get(ref, {}).get("status") != "loaded" and isinstance(was["FEE"], int))
            total = sum(was["FEE"] for _, was in rows if isinstance(was["FEE"], int))
            compare("sum", "fees", total - left_out, int(target.execute("SELECT COALESCE(SUM(fee), 0) FROM studies")[0][0]))
    differences += _images(source, target, ledger, old, new, Path(work), tool or images.best_tool(), compare)
    compare("differences", "all", 0, len(differences))
    aside = [[o, line["key"], line["reason"]] for (o, _), line in ledger.items() if line["status"] == "set_aside"]
    return {"ok": all(r["ok"] for r in results), "results": results, "differences": differences, "set_aside": aside,
            "images_without_exam": _loose(target), "set_aside_code": hashlib.sha256(to_json({"a": aside}).encode()).hexdigest()[:12], "fingerprint": destination_fingerprint(target, new)}


def _loose(target: Target) -> int:
    """Moved, but nobody can reach them from an exam: a person has to look at them."""
    return target.execute("SELECT COUNT(*) FROM images WHERE study_uid NOT IN (SELECT study_uid FROM studies)")[0][0]


def _same(table: str, old: dict, row: dict, eq: Equivalences) -> bool:
    """Both ways: the origin converted gives this row, and this row written back gives the origin, byte by byte."""
    try:
        return convert(table, old, eq) == row and fingerprint(rebuild(table, row, eq)) == fingerprint(old)
    except (SetAside, KeyError, ValueError):
        return False


def _kept(ref: str, old: dict, line: dict | None) -> bool:
    """A row that was not loaded is still there: complete if it was set aside, or identical to another one if repeated."""
    if line is None or line["status"] == "loaded" or line["fingerprint"] != fingerprint(old):
        return False
    return line["status"] == "repeated" or fingerprint(from_json(line["original"])) == fingerprint(old)


def _images(source, target, ledger, old, new, work, tool, compare) -> list:
    listed_old, listed_new, stored = images.listing(old), images.listing(new), target.all("images")
    lines = {ref: line for (origin, ref), line in ledger.items() if origin == "IMG"}
    rows = source.rows("IMG")
    known = {o["SOPUID"] for _, o in rows}
    rows += [(f"node:{uid}", {"SOPUID": uid, "SUID": study}) for uid, study in listed_old.items() if uid not in known]
    others = sum(line["status"] != "loaded" for line in lines.values())
    compare("count", "images", len(rows), len(stored) + others)
    compare("kept", "images", others, sum(_kept(ref, o, lines.get(ref)) for ref, o in rows))
    studies = {}
    for ref, o in rows:
        studies.setdefault(o["SUID"], []).append((o["SOPUID"], lines.get(ref, {}).get("status")))
    good, differences = 0, [["images", uid, "extra"] for uid in sorted((set(listed_new) | set(stored)) - {o["SOPUID"] for _, o in rows})]
    for study, group in studies.items():
        folder = work / "tmp-check"
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(parents=True)
        before, after = images.fetch(tool, old, study, folder), images.fetch(tool, new, study, folder)
        for uid, status in group:
            a, b = before.get(uid, (0, None))[1], after.get(uid, (0, None))[1]
            if status == "loaded" and a and a == b == stored.get(uid, {}).get("content"):
                good += 1
            elif status == "loaded" or status is None or (a and status == "set_aside"):  # it can be delivered now: load it
                differences.append(["images", uid, "changed" if b else "missing"])
        shutil.rmtree(folder)
    compare("rows", "images", len(rows) - others, good)
    return differences


def destination_fingerprint(target: Target, new: images.Address) -> str:
    """Of everything in the new system: tables, ledger and the images its DICOM server lists."""
    h = hashlib.sha256()
    for table in [t for _, t, _ in TABLES.values()] + ["images"]:
        for id_, row in target.all(table).items():
            h.update(f"{table}:{id_}:{fingerprint(row)}\n".encode())
    for (origin, ref), line in sorted(target.ledger().items()):
        h.update(f"{origin}:{ref}:{fingerprint(line)}\n".encode())
    h.update(to_json(images.listing(new)).encode())
    return h.hexdigest()
