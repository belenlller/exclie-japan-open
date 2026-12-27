"""Worklist node (Modality Worklist SCP). Answers the equipment: «who is next, and what are their data?»

  python -m nodes.worklist <run folder> <port>

The patient data are not typed here either: they come from the registration the hospital system sent (journal.jsonl).
An order whose patient number belongs to more than one person is not published: somebody has to fix the number first.
"""
import json
import sys
from pathlib import Path

from pydicom.dataset import Dataset
from pynetdicom import AE, evt
from pynetdicom.sop_class import ModalityWorklistInformationFind, Verification

from analysis.names import romaji
from analysis.read import registrations

from .common import MODALITIES, WORKLIST, charset, person_name, serve


def entry(order, who):
    parts = who.parts()
    write = lambda script: "^".join(parts[p][script] for p in ("family", "given")).strip("^")
    latin = write("latin") or "^".join(romaji(parts[p]["kana"]) for p in ("family", "given")).strip("^")
    ds = Dataset()
    name = person_name(latin, write("kanji"), write("kana"))
    ds.SpecificCharacterSet = charset(name)
    ds.PatientName, ds.PatientID = name, who.number
    ds.PatientBirthDate = who.birth.replace("-", "")
    ds.PatientSex = {"male": "M", "female": "F"}.get(who.sex, "")
    ds.AccessionNumber, ds.StudyInstanceUID = order["accession"], order["study_uid"]
    ds.RequestedProcedureID, ds.RequestedProcedureDescription = order["accession"], "CHEST-ABDOMEN CT"
    step = Dataset()
    step.Modality, step.ScheduledStationAETitle = "CT", order["station"]
    step.ScheduledProcedureStepStartDate, step.ScheduledProcedureStepStartTime = order["date"], "090000"
    step.ScheduledProcedureStepID = order["accession"]
    ds.ScheduledProcedureStepSequence = [step]
    return ds


def publish(orders, identities):
    """→ (entries, accession numbers held back)"""
    entries, held = [], []
    for order in orders:
        owners = [i for i in identities if (i.hospital, i.number) == (order["hospital"], order["number"])]
        if len(owners) == 1:
            entries.append(entry(order, owners[0]))
        else:
            held.append(order["accession"])
    return entries, held


def answer(event, entries):
    """C-FIND: only what is scheduled for the station that asks, whatever the query says."""
    for ds in entries:
        if event.is_cancelled:
            yield 0xFE00, None
            return
        if ds.ScheduledProcedureStepSequence[0].ScheduledStationAETitle == event.assoc.requestor.ae_title.strip():
            yield 0xFF00, ds


def node():
    ae = AE(ae_title=WORKLIST)
    ae.require_called_aet, ae.require_calling_aet = True, list(MODALITIES)   # a stranger is rejected before it can ask
    ae.add_supported_context(ModalityWorklistInformationFind)
    ae.add_supported_context(Verification)
    return ae


if __name__ == "__main__":
    run, port = Path(sys.argv[1]), int(sys.argv[2])
    entries, held = publish(json.loads((run / "source/orders.json").read_text()), {r.who for r in registrations(run)})
    (run / "worklist.json").write_text(json.dumps({"published": len(entries), "held": held}))
    serve(node(), port, [(evt.EVT_C_FIND, answer, [entries])])
