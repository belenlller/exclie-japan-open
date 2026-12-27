"""The matching rule of demo B. No AI here: this page is the whole decision, and it can be argued with.

For one requirement, each source (resume, interview note) says one of:
  supports  it shows the skill, and enough of it when the job asks for an amount
  fails     it says the person lacks it, or shows less than the job asks
  unknown   it mentions the skill but not how much
and then:
  supports + fails      -> to confirm (the sources contradict each other; a person decides which one to believe)
  supports              -> met
  fails                 -> not met
  unknown, or nothing   -> to confirm. Silence is never a "no".
The PHP tab repeats this rule; tests compare both on every pair.
"""
AS_OF = (2026, 12)  # fixed, so "to present" gives the same number every day
JLPT = ["N5", "N4", "N3", "N2", "N1"]
MET, NOT_MET, TO_CONFIRM = "met", "not_met", "to_confirm"


def month(text: str) -> int:
    year, m = AS_OF if text == "present" else map(int, text.split("-")[:2])
    return year * 12 + m


def years_shown(items: list[dict]) -> float | None:
    """Months covered by the dated jobs (overlaps count once), or the number the text states, whichever is larger."""
    months = {m for i in items if i["from"] and i["to"] for m in range(month(i["from"]), month(i["to"]) + 1)}
    amounts = [i["years"] for i in items if i["years"] is not None] + ([len(months) / 12] if months else [])
    return round(max(amounts), 2) if amounts else None


def source_says(req: dict, items: list[dict]) -> set[str]:
    says = {"fails"} if any(i["stance"] == "lacks" for i in items) else set()
    has = [i for i in items if i["stance"] == "has"]
    if not has:
        return says
    if req["min_years"] is not None:
        years = years_shown(has)
        says.add("unknown" if years is None else "supports" if years >= req["min_years"] else "fails")
    elif req["min_jlpt"] is not None:
        levels = [JLPT.index(i["jlpt"]) for i in has if i["jlpt"]]
        says.add("unknown" if not levels else "supports" if max(levels) >= JLPT.index(req["min_jlpt"]) else "fails")
    else:
        says.add("supports")
    return says


def judge_skill(req: dict, skill: str, evidence: list[dict]) -> dict:
    items = [e for e in evidence if e["skill"] == skill]
    says = set().union(*(source_says(req, [i for i in items if i["source"] == s]) for s in ("cv", "note")))
    if "supports" in says and "fails" in says:
        verdict, why = TO_CONFIRM, "contradiction"
    elif "supports" in says:
        verdict, why = MET, "shown"
    elif "fails" in says:
        verdict, why = NOT_MET, "stated_lack" if any(i["stance"] == "lacks" for i in items) else "less_than_asked"
    else:
        verdict, why = TO_CONFIRM, "amount_missing" if items else "not_mentioned"
    return {"verdict": verdict, "why": why, "skill": skill, "proof": [{"source": i["source"], "quote": i["quote"]} for i in items]}


def judge(req: dict, evidence: list[dict]) -> dict:
    """A requirement like "React or Vue" is as good as its best option."""
    if req["any_of"] == ["other"]:
        return {"verdict": TO_CONFIRM, "why": "not_comparable", "skill": "other", "proof": []}
    order = {MET: 0, TO_CONFIRM: 1, NOT_MET: 2}
    return min((judge_skill(req, s, evidence) for s in req["any_of"]), key=lambda r: (order[r["verdict"]], not r["proof"]))


def group(rows: list[dict]) -> str:
    """Only the required ones decide the group; the desirable ones are listed apart and never make up for them."""
    musts = [r["verdict"] for r in rows if r["must"]]
    return "missing" if NOT_MET in musts else "ask_first" if TO_CONFIRM in musts else "all_required"


def compare(requirements: list[dict], evidence: list[dict]) -> dict:
    rows = [{"must": r["must"], "asked": r["quote"], **judge(r, evidence)} for r in requirements]
    return {"group": group(rows), "rows": rows}
