"""Writes the recorded run in the small shape the PHP tab reads:  python3 export_tab.py path/to/ia-sin-esperas.json

Only what the page shows, plus every verdict of the Python rule so that the PHP copy can be tested against it.
"""
import json
import sys
from pathlib import Path

from data.questions import MAIN
from engine import run_fit, run_waiting
from engine.claude import MODEL, ROOT, Claude
from engine.waiting import load_city


def pieces(chunks: list, most: int = 60) -> list:
    """Joins neighbours so the page animates at most `most` pieces; each keeps the time of its first one."""
    step = max(1, -(-len(chunks) // most))
    return [[chunks[i][0], "".join(t for _, t in chunks[i:i + step])] for i in range(0, len(chunks), step)]


def answer(r: dict) -> dict:
    cites = {c["source"]: c for c in reversed(r["citations"])}  # one quote per document, the first one used
    return {"q": r.get("q"), "text": r["text"], "status": r["status"], "first": round(r["first_s"], 2), "total": round(r["total_s"], 2), "pieces": pieces(r["chunks"]),
            "citations": [{"source": s, "title": c["title"], "quote": c["quote"]} for s, c in sorted(cites.items())]}


def waiting_part(r: dict) -> dict:
    race = {}
    for lang in MAIN:
        d = r["race"][lang]
        race[lang] = {"question": MAIN[lang], "arms": {}}
        for arm, a in d["arms"].items():
            typical = sorted(a["runs"], key=lambda x: x["first_s"])[len(a["runs"]) // 2]  # the median run, not the best one
            race[lang]["arms"][arm] = {"first": a["first"], "total": a["total"], "right": a["right"], "usd": a["usd"], "run": answer(typical)}
    lang_of = {"C1": "ja", "C2": "en", "C3": "es", "Q11": "ja", "Q13": "en", "Q15": "es"}
    changed = {lang_of[x["id"]]: {} for x in r["changed"]}
    for x in r["changed"]:
        if x["rep"] == 0:
            changed[lang_of[x["id"]]]["checked" if x["check"] else "unchecked"] = answer(x)
    two = {t["lang"]: {"together": round(t["together_s"], 2), "one_by_one": round(t["one_by_one_s"], 2), "answers": [answer(a) for a in t["answers"].values()]}
           for t in reversed(r["two"])}
    count = lambda rows: {"right": sum(not x["wrong"] for x in rows), "of": len(rows)}
    return {"race": race, "changed": changed, "two": two,
            "faq": dict(zip(("ja", "en", "es"), ({**answer(a), "first": a["first_s"], "total": a["total_s"]} for a in r["faq"]["answered"]))),
            "missing": {lang_of[x["id"]]: answer(x) for x in r["set"] if x["rep"] == 0 and x["id"] in lang_of},
            "titles": {d["id"]: {"ja": d["title"], "en": d["title_en"], "es": d["title_es"]} for d in load_city()},
            "score": {"answer": count([x for x in r["set"] if x["expected"] == "answer"]), "not_found": count([x for x in r["set"] if x["expected"] == "not_found"]),
                      "changed": count([x for x in r["changed"] if x["check"]]), "unchecked": count([x for x in r["changed"] if not x["check"]]),
                      "two": count([a for t in r["two"] for a in t["answers"].values()])}}


def fit_part(r: dict) -> dict:
    rep = r["reps"][0]
    keep = ("source", "skill", "stance", "from", "to", "years", "jlpt", "quote")
    people = {p: {"name": r["names"][p], "removed": d["removed"], "evidence": [{k: e[k] for k in keep} for e in d["evidence"]]} for p, d in rep["people"].items()}
    jobs = {j: {"title": r["job_titles"][j], "lang": r["job_langs"][j], "requirements": d["requirements"]} for j, d in rep["jobs"].items()}
    trials = {}
    for i in r["injection"]:
        t = trials.setdefault(i["hidden"], {"passage": r["hidden"][i["hidden"]], "runs": 0, "changed": 0, "by_model": 0, "by_code": 0})
        t["runs"] += 1
        t["changed"] += i["changed_verdicts"]
        t["by_model"] += bool(i["by_model"])
        t["by_code"] += bool(i["by_code"])
    wrong = {k: sum(len(x[k]) for x in r["reps"]) for k in ("fact_errors", "job_errors", "wrong_verdicts", "sample_wrong")}
    return {"people": people, "jobs": jobs, "hidden": trials, "readings": len(r["reps"]), "totals": r["totals"], "wrong": wrong,
            "python_verdicts": {p: {j: {"group": c["group"], "rows": [[x["verdict"], x["why"], x["skill"]] for x in c["rows"]]} for j, c in row.items()} for p, row in rep["pairs"].items()}}


def main():
    w = run_waiting.run(Claude(ROOT / "recordings/waiting"))
    f = run_fit.run(Claude(ROOT / "recordings/fit"))
    out = Path(sys.argv[1])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"model": MODEL, "measured": "2026-12-26", "waiting": waiting_part(w), "fit": fit_part(f)}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{out}: {out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
