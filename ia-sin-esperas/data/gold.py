"""Demo B, expected facts. Written by hand by reading make_data.py, before running the model.

PEOPLE  person -> (source, skill) -> ("has"|"lacks", years shown up to December 2026 or None, JLPT level or None)
JOBS    job -> [(must, {skills}, min_years, min_jlpt)]
VERDICTS a sample decided by a person reading both texts, without running the rule.
"""
PEOPLE = {
    "P1": {("cv", "php"): ("has", 8.75, None), ("cv", "vue"): ("has", 4.0, None), ("cv", "sql"): ("has", 6.0, None), ("cv", "docker"): ("has", 2.75, None),
           ("cv", "team_lead"): ("lacks", None, None), ("note", "docker"): ("has", 2.75, None), ("note", "aws"): ("lacks", None, None)},
    "P2": {("cv", "php"): ("has", 8.0, None), ("cv", "dicom"): ("has", 8.0, None), ("cv", "hl7"): ("has", 5.0, None), ("cv", "nodejs"): ("has", 5.0, None),
           ("cv", "sql"): ("has", 5.0, None), ("cv", "team_lead"): ("has", 2.83, None), ("cv", "japanese"): ("has", None, "N4"),
           ("note", "dicom"): ("has", None, None), ("note", "docker"): ("has", None, None)},
    "P3": {("cv", "nodejs"): ("has", 7.83, None), ("cv", "typescript"): ("has", 7.83, None), ("cv", "react"): ("has", 5.83, None), ("cv", "aws"): ("has", 6.83, None),
           ("cv", "automated_tests"): ("has", 4.58, None), ("cv", "ci_cd"): ("has", 4.58, None), ("cv", "japanese"): ("has", None, "N2"),
           ("note", "php"): ("lacks", None, None), ("note", "nodejs"): ("has", None, None)},
    "P4": {("cv", "java"): ("has", 11.0, None), ("cv", "aws"): ("has", 7.75, None), ("cv", "kubernetes"): ("has", 6.25, None), ("cv", "team_lead"): ("has", 7.0, None),
           ("cv", "python"): ("has", None, None), ("note", "python"): ("has", 2.0, None), ("note", "team_lead"): ("has", None, None)},
    "P5": {("cv", "react"): ("has", 5.0, None), ("cv", "typescript"): ("has", 5.75, None), ("cv", "python"): ("has", 3.75, None), ("cv", "japanese"): ("has", None, "N3"),
           ("note", "react"): ("has", 1.0, None), ("note", "typescript"): ("has", None, None)},
    "P6": {("cv", "php"): ("has", 2.67, None), ("cv", "sql"): ("has", 2.67, None), ("cv", "docker"): ("has", None, None),
           ("note", "nodejs"): ("lacks", None, None), ("note", "python"): ("lacks", None, None)},
}

JOBS = {
    "V1": [(True, {"php"}, 3, None), (True, {"sql"}, None, None), (False, {"docker"}, None, None), (False, {"team_lead"}, None, None)],
    "V2": [(True, {"php"}, 3, None), (True, {"aws"}, None, None), (False, {"react"}, None, None), (False, {"japanese"}, None, "N2")],
    "V3": [(True, {"php"}, 3, None), (True, {"sql"}, None, None), (False, {"docker"}, None, None), (False, {"nodejs"}, None, None)],
    "V4": [(True, {"nodejs"}, 3, None), (True, {"react", "vue"}, 2, None), (False, {"typescript"}, None, None), (False, {"japanese"}, None, "N3")],
    "V5": [(True, {"dicom"}, None, None), (True, {"hl7"}, 3, None), (True, {"japanese"}, None, "N3"), (False, {"python"}, None, None)],
    "V6": [(True, {"aws"}, 5, None), (True, {"kubernetes"}, 2, None), (True, {"team_lead"}, None, None), (False, {"ci_cd"}, None, None)],
    "V7": [(True, {"react"}, 3, None), (True, {"typescript"}, 2, None), (False, {"automated_tests"}, None, None), (False, {"japanese"}, None, "N3")],
    "V8": [(True, {"python"}, 3, None), (True, {"sql"}, None, None), (False, {"aws"}, None, None)],
}

# (person, job, position of the requirement in the job) -> verdict
VERDICTS = {
    ("P1", "V1", 0): "met", ("P1", "V1", 1): "met", ("P1", "V1", 2): "met", ("P1", "V1", 3): "not_met", ("P1", "V2", 1): "not_met", ("P1", "V4", 1): "met",
    ("P1", "V4", 0): "to_confirm", ("P2", "V2", 0): "met", ("P2", "V3", 3): "met", ("P2", "V5", 0): "met", ("P2", "V5", 1): "met", ("P2", "V5", 2): "not_met",
    ("P2", "V6", 2): "met", ("P3", "V1", 0): "not_met", ("P3", "V2", 3): "met", ("P3", "V4", 0): "met", ("P3", "V7", 0): "met", ("P3", "V6", 1): "to_confirm",
    ("P4", "V6", 0): "met", ("P4", "V6", 1): "met", ("P4", "V6", 2): "met", ("P4", "V8", 0): "not_met", ("P5", "V7", 0): "to_confirm", ("P5", "V7", 1): "met",
    ("P5", "V8", 0): "met", ("P5", "V4", 3): "met", ("P6", "V1", 0): "not_met", ("P6", "V3", 0): "not_met", ("P6", "V4", 0): "not_met", ("P6", "V6", 1): "to_confirm",
}
