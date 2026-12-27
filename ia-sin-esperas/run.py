"""python3 run.py                 replays the recorded runs: no key, no network, no installation
python3 run.py --live           repeats every call with your own key (stops at --budget dollars, 1 by default)
python3 run.py --only waiting   or --only fit
"""
import argparse
import json
from datetime import datetime
from pathlib import Path

from engine.claude import ROOT, Claude

DEMOS = {"waiting": "run_waiting", "fit": "run_fit"}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--budget", type=float, default=1.0)
    ap.add_argument("--only", choices=DEMOS)
    ap.add_argument("--folder", type=Path, help="where recordings are read from, or written to with --live")
    a = ap.parse_args()
    folder = a.folder or (ROOT / "my-runs" / datetime.now().strftime("%Y%m%d-%H%M%S") if a.live else ROOT / "recordings")
    out = ROOT / "out"
    out.mkdir(exist_ok=True)
    for name, module in DEMOS.items():
        if a.only in (None, name):
            demo = __import__(f"engine.{module}", fromlist=["run"])
            claude = Claude(folder / name, live=a.live, budget=a.budget)
            result = demo.run(claude)
            (out / f"{name}.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
            print(demo.summary(result) + "\n")
            print(f"{'Spent now' if a.live else 'Replayed, spent'}: {claude.spent() if a.live else 0:.2f} USD. Recordings: {folder / name}\n")


if __name__ == "__main__":
    main()
