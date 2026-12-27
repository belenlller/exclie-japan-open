"""Fingerprint of a DICOM image by what it contains, not by its file: two servers may save the same image with different bytes."""
import hashlib
from pathlib import Path

import pydicom
from pydicom.dataelem import RawDataElement


def _feed(h, dataset) -> None:
    for tag in sorted(dataset.keys()):
        if tag.element == 0 or tag == 0xFFFCFFFC:
            continue  # group lengths and file padding describe the file, not the image
        raw = dataset.get_item(tag)
        # Reading dataset[tag] decodes the element, so the stored bytes are taken first.
        stored = raw.value if isinstance(raw, RawDataElement) else None
        element = dataset[tag]
        h.update(f"{int(tag):08x}{element.VR}".encode())
        if element.VR == "SQ":
            for item in element.value:
                h.update(b"<item>")
                _feed(h, item)
                h.update(b"</item>")
            continue
        value = stored if isinstance(stored, bytes) else element.value if isinstance(element.value, bytes) else str(element.value).encode()
        value = value.rstrip(b" \0") if element.VR not in ("OB", "OW", "UN") else value
        h.update(f"{len(value)}:".encode() + value)


def fingerprint(path: Path) -> str:
    dataset = pydicom.dcmread(path)
    h = hashlib.sha256(str(dataset.file_meta.TransferSyntaxUID).encode())
    _feed(h, dataset)
    return h.hexdigest()


def sop_uid(path: Path) -> str:
    return str(pydicom.dcmread(path, specific_tags=["SOPInstanceUID"], stop_before_pixels=True).SOPInstanceUID)
