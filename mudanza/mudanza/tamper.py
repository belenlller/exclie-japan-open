"""Damage the new system on purpose, one way at a time, to see whether the check notices. Each one is undone afterwards."""
from pathlib import Path

import pydicom

from .site import Site

KINDS = ("missing_row", "swapped_fees", "changed_letter", "changed_pixel")


def tampered_check(site: Site, kind: str) -> dict:
    parts = site.parts()
    target = parts["target"]
    try:
        if kind == "changed_pixel":
            uid = sorted(target.all("images"))[0]
            path = Path(site.folder) / "new_images" / f"{uid}.dcm"
            original, ds = path.read_bytes(), pydicom.dcmread(path)
            ds.PixelData = bytes([ds.PixelData[0] ^ 1]) + ds.PixelData[1:]  # one bit of one pixel
            ds.save_as(path)
            try:
                return site.check()
            finally:
                path.write_bytes(original)
        if kind == "missing_row":
            row = list(target.all("documents").values())[0]
            do, undo = [("DELETE FROM documents WHERE id = ?", (row["id"],))], None
        elif kind == "swapped_fees":  # the number of rows and the total stay right
            a, b = _two_fees(target)
            do = [("UPDATE studies SET fee = ? WHERE id = ?", (b["fee"], a["id"])), ("UPDATE studies SET fee = ? WHERE id = ?", (a["fee"], b["id"]))]
            undo = [("UPDATE studies SET fee = ? WHERE id = ?", (r["fee"], r["id"])) for r in (a, b)]
        else:
            row = list(target.all("patients").values())[0]
            do, undo = ([("UPDATE patients SET name = ? WHERE id = ?", (text, row["id"]))] for text in (row["name"][:-1] + "子子", row["name"]))
        for sql, values in do:
            target.execute(sql, values)
        target.commit()
        try:
            return site.check()
        finally:
            if undo is None:
                target.insert("documents", row)
            for sql, values in undo or []:
                target.execute(sql, values)
            target.commit()
    finally:
        target.close()
        parts["source"].close()


def _two_fees(target) -> tuple[dict, dict]:
    rows = list(target.all("studies").values())
    return rows[0], next(r for r in rows if r["fee"] != rows[0]["fee"])
