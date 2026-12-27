"""What the DICOM nodes share. Everything listens on 127.0.0.1 only.

Ported from an earlier DICOM simulation by the same author that needed DCMTK and Orthanc. Here the engine is pynetdicom
and pydicom, pure Python, so it runs on a clean machine.
"""
import hashlib
import json
import signal
import sys

from pydicom.dataset import Dataset
from pydicom.uid import UID, CTImageStorage

HOST = "127.0.0.1"
PORTS = {"mllp": 31710, "http": 31711, "worklist": 31712, "archive": 31713, "page": 31714}
WORKLIST, ARCHIVE = "WORKLIST", "ARCHIVE"
MODALITIES = {"CT_A1": "A", "CT_B1": "B"}      # who may call, and which hospital each one belongs to
SLICES, SIDE = 3, 64


def uid(*parts):
    """A UID under 2.25 that depends only on its parts: two runs from zero produce the same bytes."""
    return UID(f"2.25.{int.from_bytes(hashlib.sha256(json.dumps(parts).encode()).digest()[:15])}")


def charset(text):
    """ISO 2022 IR 87 is what Japanese equipment expects. Some characters (髙, 﨑) do not exist there: then UTF-8."""
    try:
        text.encode("iso2022_jp")
        return ["", "ISO 2022 IR 87"]
    except UnicodeEncodeError:
        return "ISO_IR 192"


def person_name(latin="", kanji="", kana=""):
    """DICOM keeps the three writings in one value: YAMADA^HANAKO=山田^花子=ヤマダ^ハナコ."""
    return "=".join((latin, kanji, kana)).rstrip("=")


def ct_slice(header, study_uid, index, pixels=True):
    """One synthetic CT slice: an ellipse with two dark ovals. Not a real image, and no attempt to look like one."""
    ds = Dataset()
    ds.SpecificCharacterSet = charset(header["name"])
    ds.PatientName, ds.PatientID = header["name"], header["number"]
    ds.PatientBirthDate, ds.PatientSex = header["birth"], header["sex"]
    ds.AccessionNumber, ds.StudyDate, ds.StudyTime = header["accession"], header["date"], "090000"
    ds.SOPClassUID, ds.SOPInstanceUID = CTImageStorage, uid(study_uid, index)
    ds.StudyInstanceUID, ds.SeriesInstanceUID, ds.FrameOfReferenceUID = study_uid, uid(study_uid, "series"), uid(study_uid, "frame")
    ds.Modality, ds.StudyDescription, ds.StudyID = "CT", "CHEST-ABDOMEN CT (SYNTHETIC)", "1"
    ds.ImageType, ds.InstanceNumber, ds.SeriesNumber = ["DERIVED", "SECONDARY", "AXIAL"], index, 1
    ds.ImagePositionPatient, ds.ImageOrientationPatient = [0, 0, index * 5], [1, 0, 0, 0, 1, 0]
    ds.PixelSpacing, ds.SliceThickness, ds.PositionReferenceIndicator = [6, 6], 5, ""
    ds.Rows = ds.Columns = SIDE
    ds.SamplesPerPixel, ds.PhotometricInterpretation, ds.PixelRepresentation = 1, "MONOCHROME2", 0
    ds.BitsAllocated, ds.BitsStored, ds.HighBit = 16, 12, 11
    ds.RescaleIntercept, ds.RescaleSlope = -1024, 1
    ds.ReferringPhysicianName = ""

    def density(x, y):
        inside = lambda cx, cy, rx, ry: ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
        if not inside(32, 32, 28, 20):
            return 24
        return 250 if inside(20, 31, 8, 11 - index) or inside(44, 31, 8, 11 - index) else 1064

    if pixels:
        ds.PixelData = b"".join(density(x, y).to_bytes(2, "little") for y in range(SIDE) for x in range(SIDE))
    return ds


def serve(ae, port, handlers):
    """Run a node until it is told to stop."""
    server = ae.start_server((HOST, port), block=False, evt_handlers=handlers)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        signal.pause()
    finally:
        server.shutdown()
