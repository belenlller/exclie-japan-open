"""Kill the load at random points, again and again, and compare the final fingerprint with the one of a load that was never cut."""
import random
import shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from queue import Queue

from .site import Site

WORKERS = 3


def random_cuts(folder: Path, old_folder: Path, postgres, times: int = 60, seed: int = 11, tool: str | None = None, base_port: int = 31520) -> dict:
    folder = Path(folder)
    shutil.rmtree(folder, ignore_errors=True)

    def trial(number: int, cuts: list, ports: tuple) -> dict:
        with Site(folder / f"t{number}", old_folder, postgres, f"cuts_{number}", ports, tool) as site:
            real = []
            for kind, value in cuts:
                result = site.load(cut_at=value) if kind == "step" else site.load(kill_after=value)
                if result.returncode == 0:
                    break  # this cut was scheduled after the end: the load had already finished
                if result.returncode != -9:
                    raise RuntimeError(result.stderr)
                real.append([kind, value])
            last = site.load()
            if last.returncode:
                raise RuntimeError(last.stderr)
            parts = site.parts()
            try:
                from .check import destination_fingerprint
                rows = parts["target"].execute("SELECT COUNT(*) FROM ledger")[0][0]
                return {"cuts": real, "fingerprint": destination_fingerprint(parts["target"], parts["new"]), "rows": rows, "steps": int(last.stdout)}
            finally:
                parts["target"].close()
                parts["source"].close()

    whole = trial(0, [], (base_port, base_port + 1))
    rnd, plans = random.Random(seed), []
    for n in range(1, times + 1):
        # Two thirds die at an exact step, the rest by the clock, in the middle of whatever they are doing. Each one, 1 to 3 times.
        plans.append([("step", rnd.randint(1, whole["steps"])) if n % 3 else ("clock", round(rnd.uniform(.3, 4), 2)) for _ in range(rnd.randint(1, 3))])
    free = Queue()
    for w in range(WORKERS):
        free.put((base_port + 2 * w, base_port + 2 * w + 1))

    def with_ports(job):
        ports = free.get()
        try:
            return trial(*job, ports)
        finally:
            free.put(ports)

    with ThreadPoolExecutor(WORKERS) as pool:
        trials = list(pool.map(with_ports, enumerate(plans, 1)))
    shutil.rmtree(folder, ignore_errors=True)
    return {"times": times, "steps": whole["steps"], "rows": whole["rows"], "fingerprint": whole["fingerprint"], "same": sum(t["fingerprint"] == whole["fingerprint"] for t in trials),
            "cuts": sum(len(t["cuts"]) for t in trials), "trials": [{"cuts": t["cuts"], "same": t["fingerprint"] == whole["fingerprint"]} for t in trials]}
