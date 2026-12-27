"""A private PostgreSQL inside the run folder: 127.0.0.1 only, its own port and password. Never an existing server."""
import os
import secrets
import shutil
import subprocess
from pathlib import Path

PORT = 31532


def available() -> bool:
    return bool(shutil.which("initdb") and shutil.which("pg_ctl"))


class Postgres:
    def __init__(self, folder: Path, port: int = PORT):
        self.folder, self.port = Path(folder), port
        self.data, self.password_file = self.folder / "data", self.folder / "password"

    def __enter__(self):
        if not self.data.exists():
            self.folder.mkdir(parents=True, exist_ok=True, mode=0o700)
            with open(os.open(self.password_file, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600), "w") as f:
                f.write(secrets.token_urlsafe(24))
            self._run("initdb", "-D", self.data, "-U", "mudanza", "-E", "UTF8", "--locale=C", "-A", "scram-sha-256", f"--pwfile={self.password_file}")
        options = f"-p {self.port} -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c shared_buffers=32MB"
        self._run("pg_ctl", "-D", self.data, "-l", self.folder / "log", "-w", "-o", options, "start")
        return self

    def __exit__(self, *_):
        self._run("pg_ctl", "-D", self.data, "-w", "-m", "fast", "stop")

    def connection(self, database: str) -> dict:
        return {"user": "mudanza", "password": self.password_file.read_text(), "host": "127.0.0.1", "port": self.port, "database": database}

    def new_database(self, name: str) -> dict:
        import pg8000.dbapi
        db = pg8000.dbapi.connect(**self.connection("postgres"))
        db.autocommit = True
        db.cursor().execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        db.cursor().execute(f'CREATE DATABASE "{name}"')
        db.close()
        return self.connection(name)

    @staticmethod
    def _run(*command) -> None:
        # Output goes to a file handle, not a pipe: the server would keep a pipe open and this would never return.
        r = subprocess.run([str(c) for c in command], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if r.returncode:
            raise RuntimeError(f"{command[0]} failed ({r.returncode})")
