"""Capacity sheet: how much disk and how much time, from what was measured on this machine plus the assumptions in rules/capacity.toml."""
import tempfile
import time
import tomllib
from pathlib import Path

from . import images
from .convert import RULES
from .load import copy_study
from .make_old_server import image
from .nodes import Node


def measure(ports: tuple[int, int], tool=None) -> dict:
    """Move many small images and a few big ones through the real path (fetch, send, read back, compare).

    Two sizes are needed to separate the cost of each image from the cost of each megabyte.
    """
    tool, runs = tool or images.best_tool(), []
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "old").mkdir()
        for study, count, side in (("2.25.271828.1", 60, 32), ("2.25.271828.2", 6, 1600)):
            for k in range(count):
                image(tmp / "old" / f"{study}.1.{k}.dcm", f"{study}.1.{k}", study, "CT", "P0000", "MIHON^0", side, k)
        old, new = Node("old", tmp / "old", ports[0]).start(), Node("new", tmp / "new", ports[1]).start()
        try:
            for study, count in (("2.25.271828.1", 60), ("2.25.271828.2", 6)):
                wanted = {uid for uid in old.index if uid.startswith(study)}
                size = sum(old.index[uid][0].stat().st_size for uid in wanted) / 1e6
                start = time.perf_counter()
                sent, _ = copy_study(tool, images.Address("old", ports[0]), images.Address("new", ports[1]), study, wanted, tmp)
                assert len(sent) == count
                runs.append((count, size, time.perf_counter() - start))
        finally:
            old.stop()
            new.stop()
    (n1, m1, t1), (n2, m2, t2) = runs  # n·a + m·b = t, two equations
    per_mb = max((t2 * n1 - t1 * n2) / (m2 * n1 - m1 * n2), 0.0)
    return {"tool": tool.name, "runs": [{"images": n, "mb": round(m, 2), "seconds": round(t, 3)} for n, m, t in runs],
            "seconds_per_image": round(max((t1 - m1 * per_mb) / n1, 0.0), 5), "seconds_per_mb": round(per_mb, 5)}


def sheet(image_count: int, image_mb: float, database_mb: float, speed: dict, a: dict) -> dict:
    """Pure arithmetic, repeated in PHP by the web page. Sizes are decimal: 1 GB = 1000 MB."""
    today = (image_count * image_mb + database_mb) / 1000
    yearly_share = sum((1 + a["yearly_growth"]) ** y for y in range(1, a["years"] + 1))
    grown = today + today / a["years_of_history"] * yearly_share
    seconds = image_count * (speed["seconds_per_image"] + image_mb * speed["seconds_per_mb"])
    hours = seconds / 3600
    return {"today_gb": round(today, 3), "after_years_gb": round(grown, 3), "disk_to_buy_gb": round(grown * a["copies"] / (1 - a["free_share"]), 3),
            "copy_hours": round(hours, 3), "nights": max(1, -int(-hours // a["hours_per_night"]))}


def assumptions() -> dict:
    return tomllib.loads((RULES / "capacity.toml").read_text())
