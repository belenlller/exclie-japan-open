"""The whole story from zero, for real, written down in recorded/run.json. That file is what the web page shows."""
import hashlib
import json
import platform
import shutil
import sys
import time
from contextlib import nullcontext
from pathlib import Path

from . import capacity, images, switch
from .convert import TABLES, Equivalences, SetAside, to_json
from .load import BATCH
from .make_old_server import make
from .nodes import Node
from .postgres import Postgres, available
from .random_cuts import random_cuts
from .records import from_new, from_old
from .rehearse import rehearse
from .site import PORTS, ROOT, Site
from .source import Source
from .survey import survey
from .tamper import KINDS, tampered_check
from .tasks import cancel_transfer

EXAMPLES = [("station", "W01"), ("station", "U01"), ("sex", "1"), ("sex", "F"), ("modality", "XR"), ("date", "S45.3.12"), ("date", "令和元年5月1日"),
            ("date", "H31.06.10"), ("date", "S64.02.30"), ("sex", "X"), ("modality", "ZZ"), ("station", "U09")]


def say(text: str) -> None:
    print(text, flush=True)


def demo(folder: Path, cuts: int = 60) -> dict:
    folder = Path(folder)
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir(parents=True)
    old, eq = folder / "old_server", Equivalences()
    say("0. Inventing an old server: two encodings, era dates, damaged files")
    make(old)
    with (Postgres(folder / "pg") if available() else nullcontext()) as postgres:
        out = {"recorded_on": time.strftime("%Y-%m-%d"), "machine": f"{platform.system()} {platform.machine()}", "tool": images.best_tool().name,
               "destination": "postgresql" if postgres else "sqlite"}

        say("1. Survey")
        node, source = Node("old", old / "images", PORTS[0]).start(), Source(old / "old.sqlite")
        try:
            out["survey"] = survey(source, images.Address("old", PORTS[0]), old / "images", eq)
        finally:
            node.stop()
        s, speed, a = out["survey"], capacity.measure(PORTS), capacity.assumptions()
        count = s["rows"]["images"]
        sizes = {"image_count": count, "image_mb": round(s["bytes"]["images"] / count / 1e6, 4), "database_mb": round(s["bytes"]["database"] / 1e6, 4)}
        out["capacity"] = {"speed": speed, "assumptions": a, "sizes": sizes, "sheet": capacity.sheet(**sizes, speed=speed, a=a)}
        say(f"   {sum(s['rows'].values())} rows; {s['encoding']['read_as_both']} texts can be read in two ways; damage: {s['quality']}")

        say("2. Equivalences")
        out["equivalences"] = [example(eq, *e) for e in EXAMPLES]

        say("3. Rehearsal on a copy")
        r = rehearse(folder / "rehearsal", old, postgres, PORTS)
        out["rehearsal"] = {k: r[k] for k in ("ok", "steps", "seconds", "origin_untouched", "set_aside_by_reason", "images_without_exam", "fingerprint")}
        say(f"   matches: {r['ok']}; set aside: {len(r['set_aside'])}")

        with Site(folder / "site", old, postgres) as site:
            say("4. The load, killed halfway and resumed")
            cut_at = r["steps"] * 3 // 5
            first = site.load(cut_at=cut_at)
            halfway = site.run(lambda target, **_: len(target.ledger()))
            second = site.load()
            assert (first.returncode, second.returncode) == (-9, 0), second.stderr
            out["load"] = units(site) | {"cut": {"step": cut_at, "steps": r["steps"], "saved": halfway}}
            say(f"   killed at step {cut_at} with {halfway} rows saved; resumed to {len(out['load']['units'])}")

            say("5. Check against the origin")
            report = site.check()
            assert report["ok"] and report["fingerprint"] == r["fingerprint"]
            out["check"] = {k: report[k] for k in ("ok", "results", "set_aside", "set_aside_code", "fingerprint")}
            out["studies"] = [[i, row["fee"], to_json(row)] for i, row in site.run(lambda target, **_: target.all("studies")).items()]
            out["tampered"] = {}
            for kind in KINDS:
                bad = tampered_check(site, kind)
                out["tampered"][kind] = {"ok": bad["ok"], "failed": [[x["what"], x["name"]] for x in bad["results"] if not x["ok"]]}
                say(f"   {kind}: {'NOT NOTICED' if bad['ok'] else 'blocked by ' + str(out['tampered'][kind]['failed'])}")

            say("6. Switch, cancel a transfer halfway, and go back")
            out["switch"] = {}
            try:
                site.switch()
            except switch.Refused as why:
                out["switch"]["without_accepting"] = str(why)
            site.switch(report["set_aside_code"])
            tasks = lambda target, **_: [t for t in target.all("tasks").values() if t["transfer_id"] == "T0001"]
            before = site.run(tasks)
            after = site.run(lambda target, **_: cancel_transfer(target, "T0001", site.folder))
            keep = ("id", "kind", "born", "state", "ward", "review")
            out["transfer"] = [{"before": {k: b[k] for k in keep}, "after": {k: t[k] for k in keep}} for b, t in zip(before, after)]

            say("7. Reports in old formats, read before and after")
            out["formats"] = formats(site, eq)
            assert all(f["same"] for f in out["formats"])

            saved = site.back()
            out["switch"] |= {"back": switch.active(site.folder), "origin_untouched": source.fingerprint() == s["origin"],
                              "saved_for_review": {t: len(rows) for t, rows in saved.items()}}
            source.close()

        say(f"8. {cuts} loads killed at random points (this takes a few minutes)")
        make(folder / "small_server", 14)
        out["random_cuts"] = random_cuts(folder / "cuts", folder / "small_server", postgres, cuts)
        say(f"   {out['random_cuts']['same']} of {cuts} ended with the same fingerprint, after {out['random_cuts']['cuts']} kills")
    return out


def example(eq: Equivalences, kind: str, value: str) -> dict:
    try:
        return {"kind": kind, "old": value, "new": eq.date(value, kind) if kind == "date" else eq.code(kind, value)}
    except SetAside as why:
        return {"kind": kind, "old": value, "new": None, "reason": why.reason}


def units(site: Site) -> dict:
    """Every row in the order it was loaded, with the number of the transaction that saved it."""
    source, ledger = Source(site.old_folder / "old.sqlite"), site.run(lambda target, **_: target.ledger())
    result, group = [], 0
    for table, (_, name, _) in TABLES.items():
        for n, (ref, _) in enumerate(source.rows(table)):
            group += n % BATCH == 0
            result.append([name, ledger.pop((table, ref)), group])
    study_of = {ref: old["SUID"] for ref, old in source.rows("IMG")}
    source.close()
    study = lambda ref: study_of.get(ref) or ref.removeprefix("node:").rsplit(".", 2)[0]
    last = None
    for (_, ref), line in sorted(ledger.items(), key=lambda i: (study(i[0][1]), i[0][1])):
        group, last = group + (study(ref) != last), study(ref)
        result.append(["images", line, group])
    rows = [[name, line["status"], hashlib.sha256(to_json(line).encode()).hexdigest()[:16], g] for name, line, g in result]
    return {"units": rows, "fingerprint": hashlib.sha256("\n".join(sorted(u[2] for u in rows)).encode()).hexdigest()}


def formats(site: Site, eq: Equivalences) -> list[dict]:
    def compare(source, target, **_):
        result, docs = [], target.all("documents")
        for version in (1, 2, 3):
            doc = next(d for d in docs.values() if d["format"] == version and (version != 1 or d["encoding"] == "euc_jp"))
            new, old = from_new(target, doc["study_id"]), from_old(source, doc["study_id"], eq)
            result.append({"format": version, "encoding": {1: doc["encoding"], 2: "cp932", 3: "utf-8"}[version], "first_bytes": doc["body"][:18].hex(" ").upper(),
                           "report": new["reports"][0], "same": new == old})
        return result
    return site.run(compare)


if __name__ == "__main__":
    result = demo(ROOT / "run" / "demo", int(sys.argv[1]) if len(sys.argv) > 1 else 60)
    (ROOT / "recorded").mkdir(exist_ok=True)
    (ROOT / "recorded" / "run.json").write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")
    say("Written: recorded/run.json")
