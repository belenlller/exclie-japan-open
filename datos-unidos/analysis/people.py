"""From registrations, registry rows and studies to one timeline per person, and from there to facts without identity."""
from collections import defaultdict
from datetime import date

from .linking import attach, unite, years_between

FIELDS = ("phone", "kana", "sex", "birth_date", "stage", "treatment_date", "outcome")


def link(registrations, rows, studies):
    """→ (people, events per group, [(item, group or None, rule, suspects)])"""
    people = unite(r.who for r in registrations)
    events = defaultdict(list)
    for r in registrations:
        events[people.of[r.who]] += r.events
    placed = []
    for item in rows + studies:
        group, rule, suspects = (None, item.rule, []) if item.rule else attach(item.who, people)
        if group is not None:
            events[group] += item.events
        placed.append((item, group, rule, suspects))
    return people, events, placed


def facts(identities, events):
    """One person reduced to what the cohort question needs: days counted from the first treatment, an age band, no dates."""
    events = {tuple(sorted(e.items())): e for e in events}.values()      # the same event told twice is one event
    of = lambda kind: sorted((e for e in events if e["kind"] == kind), key=lambda e: (e["date"] or "9999", e["code"]))
    tumours = [e for e in of("tumour") if e["code"] != "other"]
    treatments, outcomes = of("treatment"), of("outcome")
    start = treatments[0]["date"] if treatments else ""
    best = lambda attribute: next((v for v in (getattr(i, attribute) for i in identities) if v and v != "unknown"), "")
    birth, reference = best("birth"), start or next((t["date"] for t in tumours if t["date"]), "")
    age = years_between(birth, reference) // 10 * 10 if birth and reference else None
    out = {
        "tumours": sorted({t["code"] for t in tumours}),
        "stage": next((t["stage"] for t in tumours if t["stage"]), ""),
        "treatment": treatments[0]["code"] if treatments else "",
        "dated": bool(start),
        "ct": sorted({days(start, c["date"]) for c in of("ct") if c["date"]}) if start else [],
        "outcome": outcomes[-1]["code"] if outcomes else "",
        "sex": best("sex"), "age": f"{age}-{age + 9}" if age is not None else "",
    }
    present = {"phone": best("phone"), "kana": any(i.parts()["family"]["kana"] for i in identities), "sex": out["sex"],
               "birth_date": birth, "stage": out["stage"], "treatment_date": start, "outcome": out["outcome"]}
    return out | {"missing": [f for f in FIELDS if not present[f]]}


def days(start, day):
    return (date.fromisoformat(day) - date.fromisoformat(start)).days


def table(people, events, placed):
    """One row per person: the facts we are sure of (`now`), and what they would be if every open doubt about them were
    confirmed (`later`). The difference is what a reviewer can still recover."""
    parent = list(range(len(people.groups)))

    def root(i):
        while parent[i] != i:
            i = parent[i]
        return i

    open_doubt = set()
    for i, j, _ in people.doubts:
        open_doubt |= {i, j}
        parent[root(i)] = root(j)
    waiting = defaultdict(list)
    for item, group, _, suspects in placed:
        if group is None:
            for s in {root(s) for s in suspects}:
                waiting[s] += item.events
    joined = defaultdict(list)
    for g in range(len(people.groups)):
        joined[root(g)].append(g)

    rows = []
    for g, identities in enumerate(people.groups):
        now, r = facts(identities, events[g]), root(g)
        later = facts([i for m in joined[r] for i in people.groups[m]], [e for m in joined[r] for e in events[m]] + waiting[r])
        rows.append({"now": now, "later": later if later != now else None, "open": g in open_doubt, "case": r})
    return rows, len(joined)


def by_number(registrations, rows, studies):
    """The count everybody starts with: each patient number is a patient, and whatever carries that number is theirs."""
    who, events = {}, defaultdict(list)
    for r in registrations:
        who[r.who.hospital, r.who.number] = r.who
    for item in registrations + rows + studies:
        events[item.who.hospital, item.who.number] += item.events
    return [{"now": facts([i], events[k]), "later": None, "open": False, "case": n} for n, (k, i) in enumerate(sorted(who.items()))]
