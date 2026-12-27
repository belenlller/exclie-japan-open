"""The load. It can die at any moment: running it again continues, with nothing lost and nothing twice.

The rule that makes it work: each row and its line in the ledger are saved in the SAME transaction. A row is done if, and only
if, it is in the ledger. For images there is no shared transaction with the DICOM server, so sending is safe to repeat and the
ledger line is written only after reading the image back from the new server and comparing it.
"""
import fcntl
import hashlib
import json
import shutil
import sys
from contextlib import contextmanager
from itertools import groupby
from pathlib import Path

from . import images
from .convert import TABLES, Equivalences, SetAside, convert, fingerprint, to_json
from .cut import count, tick
from .source import Source
from .target import PostgresTarget, Target

BATCH = 8


class Stopped(Exception):
    """The load cannot continue safely. Nothing is half done; the reason says what a person has to look at."""


class Load:
    def __init__(self, source: Source, target: Target, eq: Equivalences, old: images.Address, new: images.Address, work: Path, tool=None):
        self.source, self.target, self.eq, self.old, self.new = source, target, eq, old, new
        self.work, self.tool = Path(work), tool or images.best_tool()

    def run(self) -> None:
        for leftover in self.work.glob("tmp*"):
            shutil.rmtree(leftover, ignore_errors=True)
        listed = images.listing(self.old)
        self._same_plan(listed)
        for table in TABLES:
            self._table(table)
        self._images(listed)

    def _same_plan(self, listed: dict) -> None:
        """Half a load with one origin or one set of rules and half with another is not a load: refuse to continue."""
        plan = hashlib.sha256((self.source.fingerprint() + to_json(listed)).encode() + self.eq.bytes).hexdigest()
        saved = self.target.execute("SELECT fingerprint FROM plan")
        if not saved:
            self.target.insert("plan", {"id": 1, "fingerprint": plan})
            self.target.commit()
        elif saved[0][0] != plan:
            raise Stopped("the origin or the equivalences changed since this load began: start again on an empty destination")

    def _done(self, origin: str) -> set[str]:
        return {r[0] for r in self.target.execute("SELECT ref FROM ledger WHERE origin = ?", (origin,))}

    def _note(self, origin: str, ref: str, key, old: dict, status: str, reason: str | None = None) -> None:
        self.target.insert("ledger", {"origin": origin, "ref": ref, "key": str(key), "status": status, "reason": reason, "fingerprint": fingerprint(old),
                                      "original": to_json(old) if status == "set_aside" else None})  # set aside, never thrown away

    def _table(self, table: str) -> None:
        key, new_table, parents = TABLES[table]
        shared, done = self.source.classify(table, key), self._done(table)
        pending = [(ref, old) for ref, old in self.source.rows(table) if ref not in done]
        for start in range(0, len(pending), BATCH):
            for ref, old in pending[start:start + BATCH]:
                if shared.get(ref) == "repeated":
                    self._note(table, ref, old[key], old, "repeated")
                else:
                    try:
                        if shared.get(ref):
                            raise SetAside(shared[ref], key)
                        row = convert(table, old, self.eq)
                        self._parents_loaded(old, parents)
                        self.target.insert(new_table, row)
                        self._note(table, ref, old[key], old, "loaded")
                    except SetAside as why:
                        self._note(table, ref, old[key], old, "set_aside", f"{why.reason}:{why.field}")
                tick()
            self.target.commit()
            tick()

    def _parents_loaded(self, old: dict, parents: dict) -> None:
        for parent, column in parents.items():
            if old[column] is None and column == "TRNO":
                continue  # a task that has nothing to do with a transfer
            found = {r[0] for r in self.target.execute("SELECT status FROM ledger WHERE origin = ? AND key = ?", (parent, str(old[column])))}
            if "loaded" not in found:
                raise SetAside("parent_set_aside" if found else "no_parent", column)

    def _images(self, listed: dict[str, str]) -> None:
        """Everything the old database lists, plus whatever the old DICOM server has and its database forgot."""
        shared, done = self.source.classify("IMG", "SOPUID"), self._done("IMG")
        rows = self.source.rows("IMG")
        known = {old["SOPUID"] for _, old in rows}
        rows += [(f"node:{uid}", {"SOPUID": uid, "SUID": study}) for uid, study in sorted(listed.items()) if uid not in known]
        pending = sorted(((ref, old) for ref, old in rows if ref not in done), key=lambda r: (str(r[1]["SUID"]), r[0]))
        for study, group in groupby(pending, key=lambda r: r[1]["SUID"]):
            self._study(study, list(group), shared)

    def _study(self, study: str, group: list, shared: dict) -> None:
        wanted = {old["SOPUID"] for ref, old in group if ref not in shared}
        sent, received = copy_study(self.tool, self.old, self.new, study, wanted, self.work)
        for ref, old in group:
            uid = old["SOPUID"]
            if shared.get(ref) == "repeated":
                self._note("IMG", ref, uid, old, "repeated")
            elif shared.get(ref):
                self._note("IMG", ref, uid, old, "set_aside", f"{shared[ref]}:SOPUID")
            elif uid not in sent:
                self._note("IMG", ref, uid, old, "set_aside", "not_delivered:SOPUID")
            else:
                self.target.insert("images", {"id": uid, "study_uid": study, "content": received[uid][1]})
                self._note("IMG", ref, uid, old, "loaded")
            tick()
        self.target.commit()
        tick()
        shutil.rmtree(self.work / "tmp-study", ignore_errors=True)


def copy_study(tool, old: images.Address, new: images.Address, study: str, wanted: set[str], work: Path) -> tuple[dict, dict]:
    """Old server -> new server -> read back -> compare. Returns what the old one delivered and what the new one gave back."""
    folder = Path(work) / "tmp-study"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    sent = {}
    for _ in range(2):  # a second chance before saying that an image cannot be delivered
        if wanted - set(sent):
            sent = {u: v for u, v in images.fetch(tool, old, study, folder).items() if u in wanted} | sent
    tick()
    if not sent:
        return {}, {}
    tool.send(new, [path for path, _ in sent.values()])
    tick()
    received = images.fetch(tool, new, study, folder)
    tick()
    for uid, (_, content) in sent.items():
        if uid not in received:
            raise Stopped(f"the new server did not keep image {uid}")
        if received[uid][1] != content:
            raise Stopped(f"image {uid} is different in the new server")
    return sent, received


@contextmanager
def only_one(work: Path):
    """Two loads at once would step on each other. The system frees this lock by itself, even after a power cut."""
    work.mkdir(parents=True, exist_ok=True)
    with open(work / "lock", "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Stopped("another load is running") from None
        yield


def open_target(where: dict) -> Target:
    return PostgresTarget(**where["postgres"]) if "postgres" in where else Target(where["sqlite"])


if __name__ == "__main__":  # the load runs in its own process, so that it can really be killed; what it needs arrives by stdin
    job = json.load(sys.stdin)
    tools = {"dcmtk": images.Dcmtk, "pynetdicom": images.Pynetdicom}
    try:
        with only_one(Path(job["work"])):
            Load(Source(job["source"]), open_target(job["target"]), Equivalences(), images.Address("old", job["old"]),
                 images.Address("new", job["new"]), Path(job["work"]), tools[job["tool"]]() if job.get("tool") else None).run()
    except (Stopped, images.NodeDown) as why:
        sys.exit(f"stopped: {why}")
    print(count())
