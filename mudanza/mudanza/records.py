"""One exam as a person sees it, read from either system. If both say the same, the move did not change the record."""
from . import documents
from .convert import Equivalences, convert
from .source import Source
from .target import Target


def _view(patient: dict, study: dict, docs: list[dict]) -> dict:
    reports = [{"format": d["format"], **documents.read(d["format"], d["body"], d["encoding"])} for d in sorted(docs, key=lambda d: d["id"])]
    return {"exam": study["id"], "patient": patient["id"], "name": patient["name"], "birth": patient["birth"], "sex": patient["sex"],
            "modality": study["modality"], "date": study["study_date"], "fee": study["fee"], "reports": reports}


def from_old(source: Source, exam: str, eq: Equivalences) -> dict:
    study = next(o for _, o in source.rows("EXM") if o["EXNO"] == exam)
    patient = next(o for _, o in source.rows("PAT") if o["PID"] == study["PID"])
    docs = [convert("DOC", o, eq) for _, o in source.rows("DOC") if o["EXNO"] == exam and o["VER"] in documents.READERS]
    return _view(convert("PAT", patient, eq), convert("EXM", study, eq), docs)


def from_new(target: Target, exam: str) -> dict:
    study = target.all("studies")[exam]
    return _view(target.all("patients")[study["patient_id"]], study, [d for d in target.all("documents").values() if d["study_id"] == exam])
