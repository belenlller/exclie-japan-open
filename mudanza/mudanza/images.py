"""Fetch from one DICOM server and send to another. DICOM Toolkit does it when installed; pynetdicom otherwise."""
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

import pydicom
from pynetdicom import AE, build_role, evt
from pynetdicom.sop_class import StudyRootQueryRetrieveInformationModelFind, StudyRootQueryRetrieveInformationModelGet, Verification

from .content import fingerprint, sop_uid
from .nodes import AE_NAMES, CLIENT, IMAGE_KINDS, LEVELS, SYNTAXES


class NodeDown(Exception):
    """The server does not answer. This is never recorded as a missing image: the load stops and is resumed later."""


@dataclass
class Address:
    role: str
    port: int

    @property
    def ae(self) -> str:
        return AE_NAMES[self.role]


def _connect(node: Address, *contexts, **options):
    ae = AE(ae_title=CLIENT)
    ae.connection_timeout = ae.acse_timeout = 5
    ae.dimse_timeout = ae.network_timeout = 30
    for context in contexts:
        ae.add_requested_context(context, SYNTAXES)
    link = ae.associate("127.0.0.1", node.port, ae_title=node.ae, **options)
    if not link.is_established:
        raise NodeDown(node.ae)
    return link


def alive(node: Address) -> None:
    link = _connect(node, Verification)
    status = link.send_c_echo()
    link.release()
    if not status or status.Status != 0:
        raise NodeDown(node.ae)


def listing(node: Address) -> dict[str, str]:
    """{image UID: study UID} of everything the server says it has, asked level by level as DICOM defines it."""
    link = _connect(node, StudyRootQueryRetrieveInformationModelFind)

    def ask(level: str, **known) -> list:
        query = pydicom.Dataset()
        query.QueryRetrieveLevel = level
        for key in LEVELS[level]:
            setattr(query, key, known.get(key, ""))
        found, last = [], None
        for status, ds in link.send_c_find(query, StudyRootQueryRetrieveInformationModelFind):
            last = status.Status if status else None
            if last in (0xFF00, 0xFF01):
                found.append({key: str(ds[key].value) for key in LEVELS[level]})
        if last != 0x0000:  # an answer cut in half must not pass for a short list
            raise NodeDown(node.ae)
        return found

    result = {}
    for study in ask("STUDY"):
        for series in ask("SERIES", **study):
            result.update({i["SOPInstanceUID"]: i["StudyInstanceUID"] for i in ask("IMAGE", **series)})
    link.release()
    return result


class Dcmtk:
    name = "dcmtk"

    def get(self, node: Address, study: str, folder: Path) -> None:
        self._run("getscu", "-S", "-aet", CLIENT, "-aec", node.ae, "-od", folder, "-k", "QueryRetrieveLevel=STUDY",
                  "-k", f"StudyInstanceUID={study}", "127.0.0.1", node.port)

    def send(self, node: Address, files: list[Path]) -> None:
        self._run("storescu", "-aet", CLIENT, "-aec", node.ae, "127.0.0.1", node.port, *files)

    @staticmethod
    def _run(*command) -> None:
        # The exit code is not trusted either way: what counts is what is read back afterwards.
        subprocess.run([str(c) for c in command], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=600)


class Pynetdicom:
    name = "pynetdicom"

    def get(self, node: Address, study: str, folder: Path) -> None:
        def on_store(event):
            (folder / f"{event.request.AffectedSOPInstanceUID}.dcm").write_bytes(event.encoded_dataset())
            return 0x0000

        link = _connect(node, StudyRootQueryRetrieveInformationModelGet, *IMAGE_KINDS, evt_handlers=[(evt.EVT_C_STORE, on_store)],
                        ext_neg=[build_role(kind, scp_role=True) for kind in IMAGE_KINDS])
        query = pydicom.Dataset()
        query.QueryRetrieveLevel, query.StudyInstanceUID = "STUDY", study
        for _ in link.send_c_get(query, StudyRootQueryRetrieveInformationModelGet):
            pass
        link.release()

    def send(self, node: Address, files: list[Path]) -> None:
        link = _connect(node, *IMAGE_KINDS)
        for path in files:
            if link.is_established:
                link.send_c_store(path)
        link.release()


def best_tool():
    return Dcmtk() if shutil.which("getscu") and shutil.which("storescu") else Pynetdicom()


def fetch(tool, node: Address, study: str, folder: Path) -> dict[str, tuple[Path, str]]:
    """{image UID: (file, fingerprint)} of one study, exactly as the server delivers it."""
    into = Path(tempfile.mkdtemp(dir=folder))
    tool.get(node, study, into)
    alive(node)  # whatever is missing now is missing because the server could not deliver it, not because it went away
    return {sop_uid(p): (p, fingerprint(p)) for p in sorted(into.iterdir())}
