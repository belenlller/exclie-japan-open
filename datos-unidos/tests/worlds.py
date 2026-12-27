"""Builds a whole invented world in memory, without network: same code, same headers, no pixels sent."""
import json
import subprocess
from pathlib import Path

from pydicom.dataset import FileMetaDataset

from analysis.people import by_number, link, table
from analysis.read import registrations, registry_rows, Item, header
from demo import generate
from demo.score import score
from nodes.common import ct_slice
from nodes.worklist import publish

ROOT = Path(__file__).resolve().parent.parent


def translate(runs):
    subprocess.run(["node", "--disable-warning=ExperimentalWarning", "--experimental-strip-types", ROOT / "tests/batch.ts", *runs], check=True, cwd=ROOT)


def exams(run, regs):
    """The studies as the scanners would have written them."""
    out = []

    def add(station, exam):
        ds = ct_slice(exam, exam["study_uid"], 1, pixels=False)
        ds.file_meta = FileMetaDataset()
        ds.file_meta.SourceApplicationEntityTitle = station
        day = exam["date"]
        out.append(Item(exam["study_uid"], header(ds), [{"kind": "ct", "code": "CT", "stage": "", "date": f"{day[:4]}-{day[4:6]}-{day[6:]}"}],
                        typed=not exam["accession"]))

    for station in ("CT_A1", "CT_B1"):
        for exam in json.loads((run / f"source/typed-{station}.json").read_text()):
            add(station, exam)
    orders = json.loads((run / "source/orders.json").read_text())
    entries, held = publish(orders, {r.who for r in regs})
    dates = {o["accession"]: o["date"] for o in orders}
    for ds in entries:
        add(ds.ScheduledProcedureStepSequence[0].ScheduledStationAETitle,
            {"name": str(ds.PatientName), "number": ds.PatientID, "birth": ds.PatientBirthDate, "sex": ds.PatientSex, "accession": ds.AccessionNumber,
             "study_uid": ds.StudyInstanceUID, "date": dates[ds.AccessionNumber]})
    return sorted(out, key=lambda i: i.source), held


class World:
    def __init__(self, run):
        self.run = run
        self.truth = json.loads((run / "source/truth.json").read_text())
        self.regs, self.rows = registrations(run), registry_rows(run)
        self.exams, self.held = exams(run, self.regs)
        self.people, self.events, self.placed = link(self.regs, self.rows, self.exams)
        self.table, self.at_least = table(self.people, self.events, self.placed)
        self.numbers = by_number(self.regs, self.rows, self.exams)
        self.score = score(self.truth, self.regs, self.people, self.placed, self.table, self.numbers)


def make(folder, seeds):
    runs = [Path(folder) / str(s) for s in seeds]
    for run, seed in zip(runs, seeds):
        generate.main(run, seed)
    translate(runs)
    return [World(run) for run in runs]
