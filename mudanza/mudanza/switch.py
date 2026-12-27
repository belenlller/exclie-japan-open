"""Which system is in charge, and the way back. One small file decides, and it is replaced in a single step."""
import json
import os
from pathlib import Path

from .check import check
from .convert import to_json


class Refused(Exception):
    pass


def active(folder: Path) -> str:
    pointer = Path(folder) / "active.json"
    return json.loads(pointer.read_text())["active"] if pointer.exists() else "old"


def _point(folder: Path, value: dict) -> None:
    part = Path(folder) / "active.json.part"
    with open(part, "w") as f:
        json.dump(value, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(part, Path(folder) / "active.json")


def to_new(folder: Path, accept: str = "", **parts) -> dict:
    """Checks again right now; an earlier report is not enough. `accept` is the code of the set-aside list a person has read."""
    if active(folder) == "new":
        raise Refused("the new system is already in charge")
    report = check(**parts)
    if not report["ok"]:
        raise Refused("the destination does not match the origin")
    if report["set_aside"] and accept != report["set_aside_code"]:
        raise Refused(f"a person must read the {len(report['set_aside'])} rows set aside and accept them with their code")
    _point(folder, {"active": "new", "check": report["fingerprint"], "accepted": accept})
    return report


def back_to_old(folder: Path, **parts) -> dict:
    """The old system was never written to, so it is as it was. What was born or changed in the new one is saved first."""
    if active(folder) != "new":
        raise Refused("the new system is not in charge")
    target = parts["target"]
    tables = {}
    for table, id_, what in check(**parts)["differences"]:
        row = {"id": id_, "deleted": True} if what == "missing" else target.all(table).get(id_, {"id": id_})
        tables.setdefault(table, []).append({"what": what, "row": json.loads(to_json(row))})
    number = 1
    while (saved := Path(folder) / f"after_switch_{number}.json").exists():  # never over an earlier one
        number += 1
    saved.write_text(json.dumps(tables, ensure_ascii=False, indent=1))
    os.chmod(saved, 0o600)
    _point(folder, {"active": "old"})
    return tables
