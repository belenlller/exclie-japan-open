"""Step 3: the whole move against a copy, in another destination. The origin is only read, and that is proved too."""
import shutil
import sqlite3
import time
from collections import Counter
from pathlib import Path

from .site import Site
from .source import Source


def rehearse(folder: Path, old_folder: Path, postgres, ports: tuple) -> dict:
    folder, old_folder = Path(folder), Path(old_folder)
    shutil.rmtree(folder, ignore_errors=True)
    copy = folder / "copy"
    copy.mkdir(parents=True)
    before = Source(old_folder / "old.sqlite").fingerprint()
    origin, target = sqlite3.connect(f"{(old_folder / 'old.sqlite').resolve().as_uri()}?mode=ro", uri=True), sqlite3.connect(copy / "old.sqlite")
    origin.backup(target)  # a consistent copy even if somebody is working on it
    origin.close()
    target.close()
    shutil.copytree(old_folder / "images", copy / "images")
    with Site(folder, copy, postgres, "rehearsal", ports) as site:
        start = time.perf_counter()
        load = site.load()
        if load.returncode:
            raise RuntimeError(load.stderr.strip())
        loaded = time.perf_counter()
        report = site.check()
        end = time.perf_counter()
    report |= {"steps": int(load.stdout), "seconds": {"load": round(loaded - start, 2), "check": round(end - loaded, 2)},
               "origin_untouched": Source(old_folder / "old.sqlite").fingerprint() == before == Source(copy / "old.sqlite").fingerprint(),
               "set_aside_by_reason": dict(Counter(reason.split(":")[0] for _, _, reason in report["set_aside"]).most_common())}
    (folder / "REPORT.md").write_text(as_text(report))
    return report


def as_text(r: dict) -> str:
    lines = ["# Rehearsal report", "", f"Result: {'the destination matches the origin' if r['ok'] else 'IT DOES NOT MATCH, do not switch'}",
             f"Load {r['seconds']['load']} s, check {r['seconds']['check']} s. Origin untouched: {r['origin_untouched']}.", "",
             "| Check | Of | Origin | Destination | |", "|---|---|---|---|---|"]
    lines += [f"| {x['what']} | {x['name']} | {x['origin']} | {x['destination']} | {'ok' if x['ok'] else 'DIFFERENT'} |" for x in r["results"]]
    lines += ["", f"## Set aside: {len(r['set_aside'])} rows. Read them before the switch. Code: `{r['set_aside_code']}`", ""]
    lines += [f"- {table} {key}: {reason}" for table, key, reason in r["set_aside"]]
    return "\n".join(lines + ["", f"Images moved whose exam is not in the new system: {r['images_without_exam']}", ""])
