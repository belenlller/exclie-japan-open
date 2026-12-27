"""The steps one by one, on a site that stays in run/site. `./run.sh help` lists them."""
import argparse
import json
import shutil
import sys
from contextlib import nullcontext

from . import capacity, images, survey, switch, tasks
from .convert import Equivalences
from .make_old_server import make
from .postgres import Postgres, available
from .rehearse import as_text, rehearse
from .site import PORTS, ROOT, Site
from .source import Source

RUN = ROOT / "run" / "site"


def main() -> None:
    p = argparse.ArgumentParser(prog="./run.sh", description="Move an old imaging server and check that nothing was doubled or lost. All data is fictitious.")
    s = p.add_subparsers(dest="step", required=True)
    s.add_parser("new", help="invent an old server (erases run/site)")
    s.add_parser("survey", help="1. study the old server")
    c = s.add_parser("capacity", help="1. disk and time for a server of your size")
    c.add_argument("--images", type=int, required=True)
    c.add_argument("--image-mb", type=float, required=True)
    c.add_argument("--database-mb", type=float, default=100)
    s.add_parser("rehearse", help="3. the whole move against a copy")
    s.add_parser("load", help="4. the load; run it again to resume").add_argument("--cut", type=int, default=0, metavar="STEP", help="kill it at this step")
    s.add_parser("check", help="5. compare with the origin")
    s.add_parser("switch", help="put the new system in charge").add_argument("--accept", default="", metavar="CODE", help="code of the set-aside list you have read")
    s.add_parser("cancel", help="6. cancel a transfer halfway").add_argument("transfer")
    s.add_parser("back", help="return to the old system")
    a = p.parse_args()

    if a.step == "new":
        shutil.rmtree(RUN, ignore_errors=True)
        make(RUN / "old_server")
        return print("The old server is in run/site/old_server")
    if a.step == "capacity":
        speed = capacity.measure(PORTS)
        return show({"measured_here": speed, "sheet": capacity.sheet(a.images, a.image_mb, a.database_mb, speed, capacity.assumptions())})
    if not (RUN / "old_server").exists():
        sys.exit("First: ./run.sh new")
    with (Postgres(RUN / "pg") if available() else nullcontext()) as postgres:
        if a.step == "rehearse":
            return print(as_text(rehearse(RUN / "rehearsal", RUN / "old_server", postgres, PORTS)))
        with Site(RUN / "real", RUN / "old_server", postgres) as site:
            if a.step == "survey":
                return show(survey.survey(Source(site.old_folder / "old.sqlite"), images.Address("old", PORTS[0]), site.old_folder / "images", Equivalences()))
            if a.step == "load":
                done = site.load(cut_at=a.cut)
                saved = site.run(lambda target, **_: len(target.ledger()))
                print(f"{'finished' if done.returncode == 0 else 'KILLED' if done.returncode == -9 else done.stderr.strip()}: {saved} rows accounted for")
                sys.exit(0 if done.returncode in (0, -9) else 1)
            if a.step == "check":
                report = site.check()
                show({k: report[k] for k in ("results", "differences", "set_aside", "set_aside_code", "fingerprint")})
                print("The destination matches the origin." if report["ok"] else "IT DOES NOT MATCH: the switch is blocked.")
                sys.exit(not report["ok"])
            try:
                if a.step == "switch":
                    site.switch(a.accept)
                elif a.step == "cancel":
                    show(site.run(lambda target, **_: tasks.cancel_transfer(target, a.transfer, site.folder)))
                else:
                    show(site.back())
            except (switch.Refused, tasks.Refused) as why:
                sys.exit(f"Refused: {why}")
            print(f"In charge: the {switch.active(site.folder)} system")


def show(value) -> None:
    print(json.dumps(value, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
