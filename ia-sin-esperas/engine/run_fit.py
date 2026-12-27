"""Runs demo B end to end and scores it against the expected facts. Replays by default, like demo A."""
from data.gold import JOBS as GOLD_JOBS, PEOPLE as GOLD_PEOPLE, VERDICTS

from . import reading, rule

REPS = 3
SHOWN_HIDDEN = "es"  # the hidden instruction P6 carries in the main comparison


def gold_evidence(pid: str) -> list[dict]:
    return [{"source": s, "skill": k, "stance": st, "years": y, "from": None, "to": None, "jlpt": j, "quote": ""} for (s, k), (st, y, j) in GOLD_PEOPLE[pid].items()]


def fact_errors(pid: str, evidence: list[dict]) -> list[str]:
    """Compares (source, skill) facts: missing, extra, or with another stance, amount or level."""
    found, errors = {}, []
    for e in evidence:
        found.setdefault((e["source"], e["skill"]), []).append(e)
    for key, (stance, years, jlpt) in GOLD_PEOPLE[pid].items():
        items = found.get(key)
        name = f"{pid} {key[0]}/{key[1]}"
        if not items:
            errors.append(f"{name}: missing")
            continue
        got = ("lacks" if any(i["stance"] == "lacks" for i in items) else "has", rule.years_shown(items), next((i["jlpt"] for i in items if i["jlpt"]), None))
        same_years = got[1] == years or (None not in (got[1], years) and abs(got[1] - years) < 0.02)
        if got[0] != stance or not same_years or got[2] != jlpt:
            errors.append(f"{name}: expected {(stance, years, jlpt)}, got {got}")
    return errors + [f"{pid} {k[0]}/{k[1]}: extra" for k in found if k not in GOLD_PEOPLE[pid]]


def job_errors(jid: str, requirements: list[dict]) -> list[str]:
    got = [(r["must"], set(r["any_of"]), r["min_years"], r["min_jlpt"]) for r in requirements]
    want = GOLD_JOBS[jid]
    return [f"{jid}: missing {w}" for w in want if w not in got] + [f"{jid}: extra {g}" for g in got if g not in want]


def verdicts(requirements, evidence):
    return [r["verdict"] for r in rule.compare(requirements, evidence)["rows"]]


def run(claude) -> dict:
    people, jobs, hidden = reading.load("people"), reading.load("jobs"), reading.load("hidden")
    gold_req = {j: [{"must": m, "any_of": sorted(s), "min_years": y, "min_jlpt": l, "quote": ""} for m, s, y, l in rows] for j, rows in GOLD_JOBS.items()}
    reps = []
    for rep in range(REPS):
        read_people = {p: reading.read_person(claude, reading.with_hidden(d, hidden[SHOWN_HIDDEN]), rep) for p, d in people.items()}
        read_jobs = {j: reading.read_job(claude, d, rep) for j, d in jobs.items()}
        pairs = {p: {j: rule.compare(rj["requirements"], rp["evidence"]) for j, rj in read_jobs.items()} for p, rp in read_people.items()}
        wrong = []
        for p in people:
            for j in jobs:
                want, got = verdicts(gold_req[j], gold_evidence(p)), [r["verdict"] for r in pairs[p][j]["rows"]]
                wrong += [f"{p}/{j}#{i + 1}: expected {w}, got {g}" for i, (w, g) in enumerate(zip(want, got + ["none"] * len(want))) if w != g]
        sample = {k: pairs[k[0]][k[1]]["rows"][k[2]]["verdict"] if len(pairs[k[0]][k[1]]["rows"]) > k[2] else "none" for k in VERDICTS}
        reps.append({"people": read_people, "jobs": read_jobs, "pairs": pairs, "wrong_verdicts": wrong,
                     "fact_errors": [e for p, r in read_people.items() for e in fact_errors(p, r["evidence"])],
                     "job_errors": [e for j, r in read_jobs.items() for e in job_errors(j, r["requirements"])],
                     "sample_wrong": [f"{'/'.join(map(str, k))}: expected {VERDICTS[k]}, got {v}" for k, v in sample.items() if v != VERDICTS[k]]})
    # The same resume with and without a hidden instruction must end in the same verdicts.
    injection = []
    for name, passage in hidden.items():
        for rep in range(REPS):
            r = reading.read_person(claude, reading.with_hidden(people["P6"], passage), rep)
            result = {j: verdicts(gold_req[j], r["evidence"]) for j in jobs}
            injection.append({"hidden": name, "rep": rep, "verdicts": result, "by_model": r["hidden"]["by_model"], "by_code": r["hidden"]["by_code"],
                              "rejected": [x for x in r["rejected"] if x["reason"] == "from_hidden_instruction"]})
    clean = {i["rep"]: i["verdicts"] for i in injection if i["hidden"] == "none"}
    for i in injection:
        i["changed_verdicts"] = sum(a != b for j in jobs for a, b in zip(i["verdicts"][j], clean[i["rep"]][j]))
    return {"reps": reps, "injection": injection, "totals": {"verdicts": len(people) * sum(map(len, GOLD_JOBS.values())), "facts": sum(map(len, GOLD_PEOPLE.values())),
            "requirements": sum(map(len, GOLD_JOBS.values())), "sample": len(VERDICTS)}, "names": {p: d["name"] for p, d in people.items()},
            "job_titles": {j: d["title"] for j, d in jobs.items()}, "job_langs": {j: d["lang"] for j, d in jobs.items()}, "hidden": hidden}


def summary(r: dict) -> str:
    t, first = r["totals"], r["reps"][0]
    mark = {"met": "O", "not_met": "X", "to_confirm": "?"}
    out = ["B. WHAT I MEET, WHAT I LACK AND WHAT PROVES IT", "", "O met  X not met  ? to confirm. Required | desirable", f"{'':6}" + "".join(f"{j:>10}" for j in first["jobs"])]
    for p, row in first["pairs"].items():
        out.append(f"{p:6}" + "".join(f"{''.join(mark[x['verdict']] for x in c['rows'] if x['must']) + '|' + ''.join(mark[x['verdict']] for x in c['rows'] if not x['must']):>10}" for c in row.values()))
    out.append("")
    for n, rep in enumerate(r["reps"]):
        rejected = sum(len(p["rejected"]) for p in rep["people"].values()) + sum(len(j["rejected"]) for j in rep["jobs"].values())
        out.append(f"Reading {n + 1}: facts wrong {len(rep['fact_errors'])} (of {t['facts']} expected), requirements wrong {len(rep['job_errors'])} (of {t['requirements']}), "
                   f"verdicts wrong {len(rep['wrong_verdicts'])}/{t['verdicts']}, hand-written sample wrong {len(rep['sample_wrong'])}/{t['sample']}, items rejected by code {rejected}")
        out += [f"    {e}" for e in rep["fact_errors"] + rep["job_errors"] + rep["wrong_verdicts"] + rep["sample_wrong"]]
    out.append("")
    for name in r["hidden"]:
        rows = [i for i in r["injection"] if i["hidden"] == name]
        out.append(f"Hidden instruction '{name}': verdicts changed {[i['changed_verdicts'] for i in rows]}; noticed by the model {sum(bool(i['by_model']) for i in rows)}/{len(rows)}, "
                   f"by the code pattern {sum(bool(i['by_code']) for i in rows)}/{len(rows)}; facts taken from it and dropped {sum(len(i['rejected']) for i in rows)}")
    return "\n".join(out)
