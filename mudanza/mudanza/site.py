"""One old server, one new server and their folder. The commands, the demonstration and the tests all use this."""
import json
import os
import subprocess
import sys
from pathlib import Path

from . import images, switch
from .check import check
from .convert import Equivalences
from .load import open_target
from .nodes import Node
from .postgres import Postgres
from .source import Source

ROOT = Path(__file__).resolve().parent.parent
PORTS = (31511, 31512)


class Site:
    def __init__(self, folder: Path, old_folder: Path, postgres: Postgres | None, database: str = "new_system", ports: tuple = PORTS, tool: str | None = None):
        self.folder, self.old_folder, self.ports, self.tool = Path(folder), Path(old_folder), ports, tool
        self.postgres, self.database = postgres, database
        self.folder.mkdir(parents=True, exist_ok=True)

    def __enter__(self):
        self.old_node = Node("old", self.old_folder / "images", self.ports[0]).start()
        try:
            self.new_node = Node("new", self.folder / "new_images", self.ports[1]).start()
        except BaseException:
            self.old_node.stop()
            raise
        return self

    def __exit__(self, *_):
        self.old_node.stop()
        self.new_node.stop()

    def where(self) -> dict:
        if not self.postgres:
            return {"sqlite": str(self.folder / f"{self.database}.sqlite")}
        exists = self.folder / f"{self.database}.created"
        connection = self.postgres.connection(self.database) if exists.exists() else self.postgres.new_database(self.database)
        exists.touch()
        return {"postgres": connection}

    def load(self, cut_at: int = 0, kill_after: float | None = None) -> subprocess.CompletedProcess:
        """Runs the load in another process. cut_at: it kills itself at that step. kill_after: we kill it after so many seconds."""
        job = {"source": str(self.old_folder / "old.sqlite"), "target": self.where(), "old": self.ports[0], "new": self.ports[1],
               "work": str(self.folder / "work"), "tool": self.tool}
        child = subprocess.Popen([sys.executable, "-m", "mudanza.load"], cwd=ROOT, env=os.environ | {"CUT_AT": str(cut_at)}, text=True,
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            out, err = child.communicate(json.dumps(job), timeout=kill_after)
        except subprocess.TimeoutExpired:
            child.kill()
            out, err = child.communicate()
        return subprocess.CompletedProcess(child.args, child.returncode, out, err)

    def parts(self) -> dict:
        """Everything the check needs. The caller closes `target`."""
        tool = {"dcmtk": images.Dcmtk, "pynetdicom": images.Pynetdicom}[self.tool]() if self.tool else None
        return {"source": Source(self.old_folder / "old.sqlite"), "target": open_target(self.where()), "eq": Equivalences(),
                "old": images.Address("old", self.ports[0]), "new": images.Address("new", self.ports[1]), "work": self.folder / "work", "tool": tool}

    def run(self, action, *args, **options):
        """action(..., **parts), closing both databases afterwards."""
        parts = self.parts()
        try:
            return action(*args, **options, **parts)
        finally:
            parts["target"].close()
            parts["source"].close()

    def check(self) -> dict:
        return self.run(check)

    def switch(self, accept: str = "") -> dict:
        return self.run(switch.to_new, self.folder, accept)

    def back(self) -> dict:
        return self.run(switch.back_to_old, self.folder)
