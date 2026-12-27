"""The question: how many patients had this tumour, a CT before and after treatment, and a known outcome?

Takes the rows of people.table() and returns the funnel, with the reason for every loss. The web page has the same rules in
PHP (web/Cohort.php) so that it can recalculate; tests compare both on every combination of criteria.
"""
from collections import Counter
from itertools import product

from .people import FIELDS

OPTIONS = {
    "tumour": ("any", "lung", "colon", "liver", "stomach", "breast"),
    "before": (30, 60, 90),          # a CT at most this many days before the first treatment
    "after": (90, 180, 365),         # and at most this many days after it. A CT on the day itself counts for neither
    "outcome": ("known", "any"),
}
DEFAULTS = {"tumour": "lung", "before": 60, "after": 180, "outcome": "known"}
SAMPLE_FROM = 10  # cases are shown only when at least this many people are confirmed: in a small group, somebody is easier to recognise
STEPS = ("tumour", "treatment", "ct_before", "ct_after", "outcome")


def loss(step, f, c):
    """Why these facts do not pass this step, or None if they do."""
    if step == "tumour":
        if not f["tumours"]:
            return "no_tumour"
        return None if c["tumour"] == "any" or c["tumour"] in f["tumours"] else "other_tumour"
    if step == "treatment":
        return "no_treatment" if not f["treatment"] else None if f["dated"] else "treatment_undated"
    if step == "ct_before":
        days = [-d for d in f["ct"] if d < 0]
        return None if any(d <= c["before"] for d in days) else "ct_out_of_window" if days else "no_ct"
    if step == "ct_after":
        days = [d for d in f["ct"] if d > 0]
        return None if any(d <= c["after"] for d in days) else "ct_out_of_window" if days else "no_ct"
    return None if c["outcome"] == "any" or f["outcome"] else "no_outcome"


def passes(f, c):
    return all(loss(step, f, c) is None for step in STEPS)


def funnel(rows, c):
    left, steps = rows, []
    for step in STEPS:
        kept, lost = [], Counter()
        for r in left:
            why = loss(step, r["now"], c)
            if why is None:
                kept.append(r)
            else:
                lost["waiting_review" if r["later"] and loss(step, r["later"], c) is None else why] += 1
        steps.append({"step": step, "left": len(kept), "lost": dict(sorted(lost.items()))})
        left = kept
        if step == "tumour":
            missing = {f: sum(f in r["now"]["missing"] for r in kept) for f in FIELDS}
            asked = len(kept)
    # A person whose identity is still in doubt may be counted twice, so nobody in doubt is confirmed.
    confirmed = [r for r in left if not r["open"]]
    steps.append({"step": "identity", "left": len(confirmed), "lost": {"waiting_review": len(left) - len(confirmed)} if len(left) > len(confirmed) else {}})
    sure = {id(r) for r in confirmed}
    return {
        "start": len(rows), "steps": steps, "confirmed": len(confirmed),
        # A review can end either way: «they are two people» leaves the facts of now, «they are one» gives the later ones.
        "waiting": len({r["case"] for r in rows if id(r) not in sure and any(f and passes(f, c) for f in (r["now"], r["later"]))}),
        "missing": {"of": asked, "fields": missing},
        # Five cases, or none if the group is small.
        "sample": [{k: v for k, v in r["now"].items() if k != "missing"} for r in confirmed[:5]] if len(confirmed) >= SAMPLE_FROM else [],
    }


def every_criteria():
    return [dict(zip(OPTIONS, values)) for values in product(*OPTIONS.values())]
