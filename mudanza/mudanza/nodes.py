"""Two small DICOM servers for the demonstration, on 127.0.0.1 only. The old one never accepts an image; the new one saves them.

    python -m mudanza.nodes old|new <folder> <port>
"""
import os
import sys
import threading
from pathlib import Path

import pydicom
from pydicom.uid import ExplicitVRLittleEndian, ImplicitVRLittleEndian
from pynetdicom import AE, evt
from pynetdicom.sop_class import (ComputedRadiographyImageStorage, CTImageStorage, MRImageStorage, StudyRootQueryRetrieveInformationModelFind,
                                  StudyRootQueryRetrieveInformationModelGet, UltrasoundImageStorage, Verification)

from .content import fingerprint

IMAGE_KINDS = [CTImageStorage, ComputedRadiographyImageStorage, MRImageStorage, UltrasoundImageStorage]
SYNTAXES = [ExplicitVRLittleEndian, ImplicitVRLittleEndian]
AE_NAMES = {"old": "OLD_SERVER", "new": "NEW_SERVER"}
CLIENT = "MUDANZA"
LEVELS = {"STUDY": ["StudyInstanceUID"], "SERIES": ["StudyInstanceUID", "SeriesInstanceUID"],
          "IMAGE": ["StudyInstanceUID", "SeriesInstanceUID", "SOPInstanceUID"]}


class Node:
    def __init__(self, role: str, folder: Path, port: int):
        self.role, self.folder, self.port, self.lock = role, Path(folder), port, threading.Lock()
        self.folder.mkdir(parents=True, exist_ok=True)
        self.index = {}
        for path in sorted(self.folder.glob("*.dcm")):
            self._add(path)

    def _add(self, path: Path) -> None:
        ds = pydicom.dcmread(path, stop_before_pixels=True)
        self.index[str(ds.SOPInstanceUID)] = (path, str(ds.StudyInstanceUID), str(ds.SeriesInstanceUID))

    def start(self):
        ae = AE(ae_title=AE_NAMES[self.role])
        ae.require_calling_aet = [CLIENT]
        ae.require_called_aet = True
        for service in (Verification, StudyRootQueryRetrieveInformationModelFind, StudyRootQueryRetrieveInformationModelGet):
            ae.add_supported_context(service)
        for kind in IMAGE_KINDS:  # scu_role: may the caller send images to us? Only to the new server.
            ae.add_supported_context(kind, SYNTAXES, scu_role=self.role == "new", scp_role=True)
        handlers = [(evt.EVT_C_FIND, self.on_find), (evt.EVT_C_GET, self.on_get), (evt.EVT_C_STORE, self.on_store)]
        self.server = ae.start_server(("127.0.0.1", self.port), block=False, evt_handlers=handlers)
        return self

    def stop(self) -> None:
        self.server.shutdown()

    def _matching(self, query) -> list[tuple[str, tuple]]:
        with self.lock:
            items = sorted(self.index.items())
        wanted = lambda key: str(query.get(key, "") or "")
        return [(uid, e) for uid, e in items if wanted("StudyInstanceUID") in ("", e[1])
                and wanted("SeriesInstanceUID") in ("", e[2]) and wanted("SOPInstanceUID") in ("", uid)]

    def on_find(self, event):
        keys, seen = LEVELS.get(event.identifier.get("QueryRetrieveLevel"), []), set()
        for uid, (_, study, series) in self._matching(event.identifier):
            answer = tuple([study, series, uid][:len(keys)])
            if keys and answer not in seen:
                seen.add(answer)
                ds = pydicom.Dataset()
                ds.QueryRetrieveLevel = event.identifier.QueryRetrieveLevel
                for key, value in zip(keys, answer):
                    setattr(ds, key, value)
                yield 0xFF00, ds

    def on_get(self, event):
        found, good = self._matching(event.identifier), []
        for _, (path, _, _) in found:
            try:
                ds = pydicom.dcmread(path)
                if len(ds.PixelData) >= ds.Rows * ds.Columns * ds.BitsAllocated // 8:
                    good.append(ds)
            except (EOFError, OSError, AttributeError, ValueError):
                pass  # a damaged file is left out without a word, the worst case: the client has to notice by itself
        yield len(good)
        for ds in good:
            yield 0xFF00, ds

    def on_store(self, event) -> int:
        """Safe to repeat: the same image twice is one image; a different one under the same number is refused."""
        if self.role != "new":
            return 0x0124  # not authorized
        uid = str(event.request.AffectedSOPInstanceUID)
        if not uid.replace(".", "").isdigit():
            return 0x0117  # it becomes a file name: digits and dots only
        with self.lock:
            part, final = self.folder / f"{uid}.part", self.folder / f"{uid}.dcm"
            with open(part, "wb") as f:
                f.write(event.encoded_dataset())
                f.flush()
                os.fsync(f.fileno())
            if final.exists():
                same = fingerprint(final) == fingerprint(part)
                part.unlink()
                return 0x0000 if same else 0x0111
            os.replace(part, final)  # a power cut leaves the whole file or none
            self._add(final)
        return 0x0000


if __name__ == "__main__":
    Node(sys.argv[1], Path(sys.argv[2]), int(sys.argv[3])).start()
    print("ready", flush=True)
    threading.Event().wait()
