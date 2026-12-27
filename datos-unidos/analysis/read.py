"""Reads what the other processes left: the receiver's journal and the headers in the image archive."""
import json
from collections import defaultdict
from dataclasses import dataclass, field

from pydicom import dcmread

from nodes.common import MODALITIES

from .linking import Identity

SCRIPT = {"IDE": "kanji", "SYL": "kana", "ABC": "latin"}


@dataclass
class Item:
    """One message, one registry row or one imaging study: who it says it is about, and what it tells."""
    source: str                                        # hospital-a#A-00012, or a Study Instance UID
    who: Identity
    events: list = field(default_factory=list)         # {"kind", "code", "date", "stage"}
    typed: bool = False
    role: str = "registers"                            # or "reports": adds facts, but creates nobody
    rule: str = ""                                     # a problem already known before linking


def journal(run):
    with open(run / "journal.jsonl", encoding="utf-8") as lines:
        return [json.loads(line) for line in lines]


def identity(patient):
    written = {SCRIPT[n["extension"][0]["valueCode"]]: n for n in patient["name"]}
    get = lambda part, script: (written.get(script, {}).get(part) or "") if part == "family" else "".join(written.get(script, {}).get("given") or [])
    number = patient["identifier"][0]
    return Identity(number["system"].rsplit(":", 1)[1], number["value"],
                    tuple(tuple(get(part, s) for s in ("kanji", "kana", "latin")) for part in ("family", "given")),
                    patient.get("birthDate") or "", patient.get("gender") or "", (patient.get("telecom") or [{"value": ""}])[0]["value"])


def event(resource):
    kind = resource["resourceType"]
    code = resource["valueCodeableConcept" if kind == "Observation" else "code"]["coding"][0]["code"]
    date = resource.get({"Condition": "recordedDate", "Procedure": "performedDateTime", "Observation": "effectiveDateTime"}[kind]) or ""
    return {"kind": {"Condition": "tumour", "Procedure": "treatment", "Observation": "outcome"}[kind], "code": code, "date": date,
            "stage": (resource.get("stage") or [{"summary": {"text": ""}}])[0]["summary"]["text"]}


def messages(run):
    """Stored messages in a fixed order: arrival order depends on the network and must not change the result."""
    out = [Item(f"{e['system']}#{e['messageId']}", identity(e["resources"][0]), [event(r) for r in e["resources"][1:]], role=e["role"])
           for e in journal(run) if e["status"] == "stored"]
    return sorted(out, key=lambda i: i.source)


def registrations(run):
    """Messages from the hospital systems. A registry row creates nobody: it has to find its owner."""
    return [m for m in messages(run) if m.role == "registers"]


def registry_rows(run):
    return [m for m in messages(run) if m.role == "reports"]


def header(ds):
    scripts = [(g + "^").split("^")[:2] for g in (str(ds.get("PatientName", "")).split("=") + ["", "", ""])[:3]]
    latin, kanji, kana = scripts
    raw = str(ds.get("PatientBirthDate", "") or "")
    birth = f"{raw[:4]}-{raw[4:6]}-{raw[6:8]}" if len(raw) == 8 and raw.isdigit() else ""
    return Identity(MODALITIES.get(ds.file_meta.get("SourceApplicationEntityTitle", ""), "?"), str(ds.get("PatientID", "")),
                    tuple((kanji[p], kana[p], latin[p]) for p in (0, 1)), birth,
                    {"M": "male", "F": "female"}.get(ds.get("PatientSex", ""), ""))


def studies(folder):
    """Images grouped into studies, from the headers alone (the pixels are never read)."""
    found = defaultdict(list)
    for f in sorted(folder.glob("*.dcm")):
        ds = dcmread(f, stop_before_pixels=True)
        found[str(ds.StudyInstanceUID)].append(ds)
    out = []
    for uid, images in sorted(found.items()):
        people, first = {header(ds) for ds in images}, images[0]
        day = str(first.get("StudyDate", "") or "")
        out.append(Item(uid, header(first), [{"kind": "ct", "code": "CT", "stage": "",
                                              "date": f"{day[:4]}-{day[4:6]}-{day[6:8]}" if len(day) == 8 else ""}],
                        typed=not first.get("AccessionNumber"), rule="mixed_headers" if len(people) > 1 else ""))
    return out
