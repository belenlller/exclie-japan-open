"""Puts the analysis together and writes result.json: what the web page shows, and nothing that identifies anybody
except the made-up names in the two examples."""
import json
from collections import Counter

from analysis.cohort import DEFAULTS, every_criteria, funnel
from analysis.linking import decide, digits
from analysis.people import by_number, link, table
from analysis.read import journal, registrations, registry_rows, studies

from .score import score


def report(run):
    entries, regs, rows, exams = journal(run), registrations(run), registry_rows(run), studies(run / "archive")
    people, events, placed = link(regs, rows, exams)
    persons, at_least = table(people, events, placed)
    numbers = by_number(regs, rows, exams)
    public, public_numbers = shuffled(persons), shuffled(numbers)
    truth = json.loads((run / "source/truth.json").read_text())

    study = [(i, g, rule) for i, g, rule, _ in placed if i in exams]
    held = json.loads((run / "worklist.json").read_text())["held"]
    result = {
        "messages": {"stored": sum(e["status"] == "stored" for e in entries), "duplicate": sum(e["status"] == "duplicate" for e in entries),
                     "set_aside": count(e["reason"] for e in entries if e["status"] == "set_aside")},
        "images": len(list((run / "archive").glob("*.dcm"))),
        "identity": {"numbers": len(numbers), "people": len(people.groups), "at_least": at_least,
                     "joined": sum(len({(i.hospital, i.number) for i in g}) - 1 for g in people.groups),
                     "doubts": count(rule for _, _, rule in people.doubts)},
        "studies": {"total": len(study), "held": len(held)} | {
            name: {"total": len(chosen), "placed": sum(g is not None for _, g, _ in chosen), "review": count(r for _, g, r in chosen if g is None)}
            for name, chosen in (("typed", [s for s in study if s[0].typed]), ("worklist", [s for s in study if not s[0].typed]))},
        "story": story(truth["story"], exams, regs, people, placed),
        "examples": examples(regs, people),
        "options": DEFAULTS,
        "default": {"people": funnel(public, DEFAULTS), "by_number": funnel(public_numbers, DEFAULTS)},
        "people": public, "by_number": public_numbers,
        "score": score(truth, regs, people, placed, persons, numbers),
    }
    write(run / "result.json", result)
    write(run / "checks.json", [{"criteria": c, "people": brief(funnel(result["people"], c)), "by_number": brief(funnel(result["by_number"], c))} for c in every_criteria()])
    return result


def write(file, data):
    file.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def count(values):
    return dict(sorted(Counter(values).items()))


def brief(f):
    return {k: v for k, v in f.items() if k != "sample"}


def shuffled(rows):
    """Sorted by content, not by patient, so that the position of a row says nothing about whose it is."""
    key = lambda r: json.dumps([r["now"], r["later"], r["open"]], sort_keys=True)
    out, cases = sorted(rows, key=key), {}
    return [r | {"case": cases.setdefault(r["case"], len(cases))} for r in out]


def shown(who):
    p = who.parts()
    name = " ".join(p[x]["kanji"] or p[x]["kana"] or p[x]["latin"] for x in ("family", "given"))
    return {"hospital": who.hospital, "number": who.number, "name": name,
            "kana": " ".join(p[x]["kana"] for x in ("family", "given")).strip(), "birth": who.birth, "phone": who.phone}


def story(uids, exams, regs, people, placed):
    """The same exam, typed and through the worklist: what the header said, whose number it was, and where it ended."""
    out = {}
    for how in ("typed", "worklist"):
        item, group, rule, suspects = next(p for p in placed if p[0].source == uids[how])
        holder = next(r.who for r in regs if (r.who.hospital, r.who.number) == (item.who.hospital, item.who.number))
        out[how] = {"header": shown(item.who), "holder": shown(holder), "placed": group is not None, "rule": rule,
                    "suspects": [shown(people.groups[s][0]) for s in suspects]}
    return out


def examples(regs, people):
    """One pair for each of the three answers, taken from this run."""
    out, ids = {}, sorted({r.who for r in regs}, key=lambda i: (i.hospital, i.number))
    wanted = {"same": "name_birth_anchor", "different": "another_person", "review": "day_month_swapped"}
    for a in ids:
        for b in ids:
            if a.hospital < b.hospital and len(out) < 3:
                decision, rule = decide(a, b)
                if decision not in out and wanted[decision] == rule and (decision != "different" or a.phone and digits(a.phone) == digits(b.phone)):
                    out[decision] = {"rule": rule, "a": shown(a), "b": shown(b)}
    return out
