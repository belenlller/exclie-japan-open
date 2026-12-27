"""Runs everything from zero: invents the hospitals, starts the nodes, sends, analyses, scores and shuts down.

  python -m demo.run [--run FOLDER] [--seed N]        one full run → run/result.json
  python -m demo.run --live                           the same, slower, and leaves the page open until Ctrl-C
"""
import argparse
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

from nodes.common import HOST, MODALITIES, PORTS

from . import feed, generate
from .report import report

ROOT = Path(__file__).resolve().parent.parent


def listening(port):
    with socket.socket() as s:
        s.settimeout(0.3)
        return s.connect_ex((HOST, port)) == 0


class Nodes:
    """The processes this run started. Leaving the `with` block stops them all, whatever happened inside."""

    def __init__(self, run):
        self.run, self.alive = run, []

    def __enter__(self):
        return self

    def start(self, name, args, *ports):
        with open(self.run / f"{name}.log", "wb") as log:
            p = subprocess.Popen([str(a) for a in args], stdout=log, stderr=log, stdin=subprocess.DEVNULL, cwd=ROOT)
        self.alive.append(p)
        limit = time.monotonic() + 30
        while not all(listening(x) for x in ports):
            if p.poll() is not None or time.monotonic() > limit:
                raise RuntimeError(f"{name} did not start: {(self.run / f'{name}.log').read_text()[-500:]}")
            time.sleep(0.05)

    def __exit__(self, *_):
        for p in reversed(self.alive):
            p.terminate()
        for p in self.alive:
            try:
                p.wait(10)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()


def wait_for_registry(run, files):
    """The last file has been read when the receiver moves it out of the inbox."""
    limit = time.monotonic() + 30
    while len(list((run / "inbox/registry-c/done").glob("*.csv"))) < files:
        if time.monotonic() > limit:
            raise RuntimeError("the receiver did not finish reading the registry files")
        time.sleep(0.05)


def once(run, seed, live=False):
    if busy := [p for p in PORTS.values() if listening(p)]:
        raise SystemExit(f"Ports already in use: {busy}. Is another run still open?")
    if run.exists():
        if any(run.iterdir()) and not (run / "source").is_dir():
            raise SystemExit(f"{run} exists and is not a run folder: nothing was deleted.")
        shutil.rmtree(run)
    run.mkdir(parents=True, mode=0o700)
    generate.main(run, seed)
    python = [sys.executable, "-m"]
    with Nodes(run) as nodes:
        page = f"http://{HOST}:{PORTS['page']}"
        nodes.start("receiver", ["node", "--disable-warning=ExperimentalWarning", "--experimental-strip-types", ROOT / "receiver/server.ts",
                                 run, ROOT / "mappings", PORTS["mllp"], PORTS["http"], page], PORTS["mllp"], PORTS["http"])
        if live:
            os.environ["DATOS_RUN"] = str(run)
            nodes.start("page", ["php", "-S", f"{HOST}:{PORTS['page']}", "-t", ROOT / "web/public"], PORTS["page"])
            print(f"Open {page}/live.php and press Enter to start sending.", flush=True)
            input()
        feed.everything(run, PORTS["mllp"], 0.06 if live else 0)
        wait_for_registry(run, 2)
        # Only now: the worklist takes its patients from what the hospitals have just sent.
        nodes.start("worklist", [*python, "nodes.worklist", run, PORTS["worklist"]], PORTS["worklist"])
        nodes.start("archive", [*python, "nodes.archive", run / "archive", PORTS["archive"]], PORTS["archive"])
        scanners = {ae: subprocess.Popen([*python, "nodes.modality", ae, str(PORTS["worklist"]), str(PORTS["archive"]),
                                          str(run / f"source/typed-{ae}.json"), str(run / f"{ae}.json")], cwd=ROOT) for ae in MODALITIES}
        nodes.alive += scanners.values()
        if failed := [ae for ae, p in scanners.items() if p.wait(300) != 0]:
            raise RuntimeError(f"these scanners could not finish: {failed}")
        result = report(run)
        if live:
            print(f"Done. The two views are at {page}/ - Ctrl-C to stop.", flush=True)
            signal.pause()
    if left := [p for p in PORTS.values() if listening(p)]:
        raise RuntimeError(f"still listening after shutdown: {left}")
    return result


def summary(r):
    s, u = r["score"], r["score"]["unions"]
    return f"""
Messages     {r['messages']['stored']} stored, {r['messages']['duplicate']} repeated, {sum(r['messages']['set_aside'].values())} set aside {r['messages']['set_aside']}
Images       {r['images']} in {r['studies']['total']} studies
Patients     {r['identity']['numbers']} numbers → between {r['identity']['at_least']} and {r['identity']['people']} people (really {s['real_people']})
Unions       {u['right']} right, {u['wrong']} wrong, {u['in_review']} waiting for a person, {u['missed']} missed
Studies      {s['studies']['right']} right, {s['studies']['wrong']} wrong, {s['studies']['in_review']} waiting for a person
Cohort       by number {r['default']['by_number']['confirmed']}; confirmed {r['default']['people']['confirmed']} + {r['default']['people']['waiting']} waiting (really {s['cohort']['real']})
"""


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--run", type=Path, default=ROOT / "run")
    p.add_argument("--seed", type=int, default=20261226)
    p.add_argument("--live", action="store_true")
    a = p.parse_args()
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    try:
        print(summary(once(a.run.resolve(), a.seed, a.live)))
    except KeyboardInterrupt:
        print("Stopped.")
