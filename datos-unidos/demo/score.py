"""Compares what the pipeline concluded with what the generator knows. The pipeline itself never opens truth.json."""
from datetime import date
from itertools import combinations

from analysis.cohort import DEFAULTS, funnel, passes


def pairs(groups):
    return {frozenset(p) for g in groups for p in combinations(g, 2)}


def of_person(registrations, truth):
    """Registration → the person it really is about."""
    return {r.who: truth["messages"][r.source] for r in registrations}


def score(truth, registrations, people, placed, rows, numbers):
    who = of_person(registrations, truth)
    joined = pairs(people.groups)
    real = {frozenset(p) for p in combinations(who, 2) if who[p[0]] == who[p[1]]}
    review = {frozenset((a, b)) for i, j, _ in people.doubts for a in people.groups[i] for b in people.groups[j]}
    owner = {g: {who[i] for i in ids} for g, ids in enumerate(people.groups)}
    belongs = {**truth["messages"], **truth["studies"]}
    out = {
        "real_people": len(set(who.values())),
        "unions": {"right": len(joined & real), "wrong": len(joined - real), "in_review": len((real - joined) & review),
                   "missed": len(real - joined - review)},
        "review_pairs_that_are_two_people": len(review - real),
    }
    for kind, chosen in (("studies", [p for p in placed if p[0].events[0]["kind"] == "ct"]), ("registry_rows", [p for p in placed if p[0].role == "reports"])):
        out[kind] = {"right": sum(g is not None and owner[g] == {belongs[i.source]} for i, g, _, _ in chosen),
                     "wrong": sum(g is not None and owner[g] != {belongs[i.source]} for i, g, _, _ in chosen),
                     "in_review": sum(g is None for _, g, _, _ in chosen)}

    # If the number alone decided, as in a plain archive: whose record would each study have ended in?
    holders = {}
    for r in registrations:
        holders.setdefault((r.who.hospital, r.who.number), set()).add(who[r.who])
    out["number_alone"] = {}
    for how, typed in (("typed", True), ("worklist", False)):
        chosen = [i for i, *_ in placed if i.events[0]["kind"] == "ct" and i.typed == typed]
        ends = [holders.get((i.who.hospital, i.who.number), set()) for i in chosen]
        out["number_alone"][how] = {"total": len(chosen), "someone_else": sum(bool(e) and belongs[i.source] not in e for i, e in zip(chosen, ends)),
                                    "nobody": sum(not e for e in ends)}

    # The cohort, asked with the default criteria, person by person.
    seen = set(who.values())
    really = {int(k) for k, f in truth["people"].items() if int(k) in seen and passes(ideal(f), DEFAULTS)}
    ours = {next(iter(owner[g])) for g, r in enumerate(rows) if not r["open"] and passes(r["now"], DEFAULTS)}
    out["cohort"] = {"real": len(really), "confirmed": len(ours), "confirmed_right": len(ours & really), "confirmed_wrong": len(ours - really)}
    # The same question to the naive count: each number that passes, against the person who holds it.
    holder = {}
    for r in registrations:
        holder[r.who.hospital, r.who.number] = who[r.who]
    counted = [holder[k] for k, row in zip(sorted(holder), numbers) if passes(row["now"], DEFAULTS)]
    out["cohort_by_number"] = {"counted": len(counted), "right": len(set(counted) & really), "wrong": len(counted) - len(set(counted) & really)}
    assert len(ours) == funnel(rows, DEFAULTS)["confirmed"]
    return out


def ideal(f):
    start = f["treated"]
    return {"tumours": [f["tumour"]] if f["tumour"] else [], "treatment": "x" if start else "", "dated": bool(start), "outcome": f["outcome"],
            "ct": [(date.fromisoformat(d) - date.fromisoformat(start)).days for d in f["cts"]] if start else []}
