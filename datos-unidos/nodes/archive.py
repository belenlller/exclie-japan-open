"""Image archive (Storage SCP): keeps what the equipment sends, one file per image.

  python -m nodes.archive <folder> <port>

An image that is already there is answered with success and not written again: sending twice does not duplicate.
"""
import re
import sys
import threading
from pathlib import Path

from pydicom.uid import CTImageStorage
from pynetdicom import AE, evt
from pynetdicom.sop_class import Verification

from .common import ARCHIVE, MODALITIES, serve

UID_SHAPE = re.compile(r"[0-9.]{1,64}")


def store(event, folder):
    ds, meta = event.dataset, event.file_meta
    # The UID becomes a file name, so nothing but digits and dots gets through.
    if not UID_SHAPE.fullmatch(str(ds.get("SOPInstanceUID", ""))) or ds.SOPInstanceUID != event.request.AffectedSOPInstanceUID:
        return 0xA900
    target = folder / f"{ds.SOPInstanceUID}.dcm"
    if target.exists():
        return 0x0000
    # Who sent it, as the network saw it. The hospital is taken from here and not from anything typed in the header.
    meta.SourceApplicationEntityTitle = event.assoc.requestor.ae_title.strip()
    ds.file_meta = meta
    partial = folder / f"{ds.SOPInstanceUID}.{threading.get_ident()}.part"
    ds.save_as(partial, enforce_file_format=True)
    partial.replace(target)
    return 0x0000


def node():
    ae = AE(ae_title=ARCHIVE)
    ae.require_called_aet, ae.require_calling_aet = True, list(MODALITIES)
    ae.add_supported_context(CTImageStorage)
    ae.add_supported_context(Verification)
    return ae


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    serve(node(), int(sys.argv[2]), [(evt.EVT_C_STORE, store, [folder])])
