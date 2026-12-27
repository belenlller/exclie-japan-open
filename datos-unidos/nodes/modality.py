"""A CT scanner, in its own process.

  python -m nodes.modality <AE title> <worklist port> <archive port> <typed.json> <log.jsonl>

It does its exams in the two ways the story is about: with the header somebody typed (typed.json), and with the header it
receives from the worklist. The pixels are the same; what changes is where the patient data come from.
"""
import json
import sys
from pathlib import Path

from pydicom.dataset import Dataset
from pydicom.uid import CTImageStorage, ExplicitVRLittleEndian
from pynetdicom import AE
from pynetdicom.sop_class import ModalityWorklistInformationFind

from .common import ARCHIVE, HOST, SLICES, WORKLIST, ct_slice


class Refused(Exception):
    pass


def call(ae_title, port, called, context, *syntax):
    ae = AE(ae_title=ae_title)
    ae.add_requested_context(context, *syntax)
    association = ae.associate(HOST, port, ae_title=called)
    if not association.is_established:
        raise Refused(f"{called} did not accept {ae_title}")
    return association


def ask_worklist(ae_title, port):
    """C-FIND → the headers for today's exams. This is the whole trick: the equipment is told, nobody types."""
    query = Dataset()
    for tag in ("PatientName", "PatientID", "PatientBirthDate", "PatientSex", "AccessionNumber", "StudyInstanceUID"):
        setattr(query, tag, "")
    step = Dataset()
    step.ScheduledStationAETitle, step.Modality, step.ScheduledProcedureStepStartDate = ae_title, "CT", ""
    query.ScheduledProcedureStepSequence = [step]
    association = call(ae_title, port, WORKLIST, ModalityWorklistInformationFind)
    exams, final = [], None
    try:
        for status, ds in association.send_c_find(query, ModalityWorklistInformationFind):
            final = status.get("Status")
            if ds is not None:
                exams.append({"name": str(ds.PatientName), "number": ds.PatientID, "birth": ds.PatientBirthDate, "sex": ds.PatientSex,
                              "accession": ds.AccessionNumber, "study_uid": ds.StudyInstanceUID,
                              "date": ds.ScheduledProcedureStepSequence[0].ScheduledProcedureStepStartDate})
    finally:
        association.release()
    if final != 0x0000:
        raise Refused(f"the worklist did not finish: {final}")
    return exams


def send(ae_title, port, exams):
    """C-STORE of every slice. → how many images the archive accepted"""
    association = call(ae_title, port, ARCHIVE, CTImageStorage, ExplicitVRLittleEndian)
    accepted = 0
    try:
        for exam in exams:
            for i in range(1, SLICES + 1):
                ds = ct_slice(exam, exam["study_uid"], i)
                ds.file_meta = Dataset()
                ds.file_meta.TransferSyntaxUID = ExplicitVRLittleEndian
                accepted += association.send_c_store(ds).get("Status") == 0x0000
    finally:
        association.release()
    return accepted


if __name__ == "__main__":
    ae_title, worklist, archive, typed, log = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), Path(sys.argv[4]), Path(sys.argv[5])
    by_hand = json.loads(typed.read_text())
    from_list = ask_worklist(ae_title, worklist)
    images = send(ae_title, archive, by_hand + from_list)
    log.write_text(json.dumps({"typed": len(by_hand), "worklist": len(from_list), "images": images}))
    sys.exit(0 if images == SLICES * len(by_hand + from_list) else 1)
