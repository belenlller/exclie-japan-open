"""Runs demo A end to end and scores it. The same code replays the recordings or repeats everything with your key."""
import re
from concurrent.futures import ThreadPoolExecutor
from statistics import median

from data.questions import CHANGED, MAIN, MAIN_EXPECTED, MAIN_FIRST_WORDING, SET, TWO
from . import waiting as w

REPS = 5
ARMS = ["cold_whole", "cold_parts", "split_parts", "uncached_parts", "prepared_whole", "prepared_parts"]
ARMS_OTHER_LANGUAGES = ["cold_whole", "cold_parts", "split_parts", "prepared_whole", "prepared_parts"]


def seen(result: dict) -> dict:
    """What the person lives: an answer shown whole has its first word when it ends."""
    return {**result, "first_s": result["first_s"] if result["first_s"] is not None else result["total_s"]}


def matches(expected: dict, result: dict) -> list[str]:
    """Empty when the answer is right; otherwise, what is wrong with it."""
    wrong = [f"missing: {p}" for p in expected.get("must", []) if not re.search(p, result["text"])]
    wrong += [f"should not say: {p}" for p in expected.get("must_not", []) if re.search(p, result["text"])]
    cited = {c["source"].split("@")[0] for c in result["citations"]}
    if expected["docs"]:
        wrong += [f"does not cite {d}" for d in expected["docs"] if d not in cited]
        wrong += [f"status {result['status']}"] if result["status"] != "cited" else []
    elif result["status"] != "not_found":
        wrong.append(f"should say it is not in the documents (status {result['status']})")
    return wrong


def spread(values: list[float]) -> dict:
    return {"median": round(median(values), 2), "min": round(min(values), 2), "max": round(max(values), 2), "n": len(values)}


def race(claude, city) -> dict:
    out = {}
    questions = {**MAIN, **MAIN_FIRST_WORDING}
    for lang, question in questions.items():
        arms = ARMS if lang == "ja" else ARMS_OTHER_LANGUAGES
        runs = {a: [] for a in arms}
        ready = w.Prepared(claude, city)
        preparation = []
        for rep in range(REPS):  # arms take turns, so a slow minute does not fall on one of them
            preparation.append(ready.prepare(rep=rep + 100 * list(questions).index(lang))["total_s"])
            for arm in arms:
                kind, whole = arm.split("_")[0], arm.endswith("whole")
                if kind == "prepared":
                    r = ready.ask(question, city, whole=whole, rep=rep)
                elif kind == "uncached":
                    r = w.ask_uncached(claude, question, city, whole=whole, rep=rep)
                else:
                    r = w.ask_cold(claude, question, city, whole=whole, rep=rep, split=kind == "split")
                runs[arm].append({**seen(r), "wrong": matches(MAIN_EXPECTED, r)})
        out[lang] = {"question": question, "preparation_s": preparation, "arms": {
            a: {"first": spread([r["first_s"] for r in rs]), "total": spread([r["total_s"] for r in rs]),
                "usd": round(sum(r["usd"] for r in rs) / len(rs), 4), "right": sum(not r["wrong"] for r in rs), "runs": rs} for a, rs in runs.items()}}
    return out


def question_set(claude, city, reps=2) -> list[dict]:
    ready, out = w.Prepared(claude, city), []
    ready.prepare(rep=900)
    for rep in range(reps):
        for item in SET:
            r = seen(ready.ask(item["q"], city, rep=rep))
            out.append({"id": item["id"], "rep": rep, "q": item["q"], "expected": "answer" if item["docs"] else "not_found", "wrong": matches(item, r), **r})
    return out


def changed(claude, city) -> list[dict]:
    """The context was prepared with version 1; two documents changed since. With and without comparing fingerprints."""
    now, ready, out = w.changed_city(), w.Prepared(claude, city), []
    ready.prepare(rep=901)
    for rep in range(REPS):
        for item in CHANGED:
            for check in (True, False):
                r = seen(ready.ask(item["q"], now, check=check, rep=rep))
                wrong = matches({"must": item["must"], "must_not": [item["old"]], "docs": [item["doc"]]}, r)
                out.append({"id": item["id"], "rep": rep, "q": item["q"], "check": check, "wrong": wrong, **r})
    return out


def two_at_once(claude, city) -> list[dict]:
    ready, out = w.Prepared(claude, city), []
    ready.prepare(rep=902)
    for lang, pair in TWO.items():
        for rep in range(REPS if lang == "ja" else 2):
            with ThreadPoolExecutor(2) as pool:  # two people, two separate conversations, same prepared documents
                jobs = {k: pool.submit(ready.ask, t["q"], city, rep=rep) for k, t in pair.items()}
                answers = {k: {"q": pair[k]["q"], **seen(j.result())} for k, j in jobs.items()}
            for k, r in answers.items():
                r["wrong"] = matches({"must": pair[k]["own"], "must_not": pair[k]["foreign"], "docs": pair[k]["docs"]}, r)
            out.append({"lang": lang, "rep": rep, "together_s": max(r["total_s"] for r in answers.values()),
                        "one_by_one_s": round(sum(r["total_s"] for r in answers.values()), 3), "answers": answers})
    return out


def frequent(city) -> dict:
    """No AI: exact wording that a person approved. It must stay silent on near misses and when the document changed."""
    faq = ["燃やすごみの日はいつですか？", "How much is a certificate of residence?", "¿Qué días pasa la basura quemable?"]
    near = ["燃やさないごみの日はいつですか", "How much is a certificate of tax payment?", "¿Qué días pasa la basura voluminosa?"]
    return {"answered": [{"q": q, **w.ask_faq(q, city, city)} for q in faq],
            "near_misses_answered": sum(w.ask_faq(q, city, city) is not None for q in near), "near_misses": len(near),
            "after_change_answered": w.ask_faq("How much is a certificate of residence?", w.changed_city(), city) is not None}


def run(claude) -> dict:
    city = w.load_city()
    return {"faq": frequent(city), "race": race(claude, city), "set": question_set(claude, city), "changed": changed(claude, city), "two": two_at_once(claude, city)}


def summary(r: dict) -> str:
    out = ["A. NOBODY WAITS STARING AT THE SCREEN", ""]
    for lang, d in r["race"].items():
        out.append(f"[{lang}] {d['question']}")
        out.append(f"  {'':16}{'first word':>22}{'whole answer':>22}{'USD':>9}  right")
        for arm, a in d["arms"].items():
            f, t = a["first"], a["total"]
            out.append(f"  {arm:16}{f['median']:>7.2f} s ({f['min']:.2f}-{f['max']:.2f}){t['median']:>7.2f} s ({t['min']:.2f}-{t['max']:.2f}){a['usd']:>9.4f}  {a['right']}/{f['n']}")
    f = r["faq"]
    out += ["", f"Frequent question without AI: {max(x['first_s'] for x in f['answered']) * 1000:.2f} ms at most; near misses answered by mistake {f['near_misses_answered']}/{f['near_misses']}; answered after its document changed: {f['after_change_answered']}"]
    for kind, label in (("answer", "answer is in the documents"), ("not_found", "answer is NOT in the documents")):
        rows = [x for x in r["set"] if x["expected"] == kind]
        out.append(f"Known answers, {label}: {sum(not x['wrong'] for x in rows)}/{len(rows)} right")
    for check in (True, False):
        rows = [x for x in r["changed"] if x["check"] == check]
        out.append(f"Document changed after preparing, {'comparing versions' if check else 'WITHOUT comparing'}: {sum(not x['wrong'] for x in rows)}/{len(rows)} give the new fact")
    answers = [a for t in r["two"] for a in t["answers"].values()]
    out.append(f"Two people at once: {sum(not a['wrong'] for a in answers)}/{len(answers)} right and unmixed; median {median(t['together_s'] for t in r['two']):.2f} s together, {median(t['one_by_one_s'] for t in r['two']):.2f} s if queued")
    wrong = [(x["id"], x["rep"], x["wrong"]) for x in r["set"] + [c for c in r["changed"] if c["check"]] if x["wrong"]]
    wrong += [(f"{lang}/{arm}", i, x["wrong"]) for lang, d in r["race"].items() for arm, a in d["arms"].items() for i, x in enumerate(a["runs"]) if x["wrong"]]
    wrong += [(f"two/{t['lang']}/{k}", t["rep"], a["wrong"]) for t in r["two"] for k, a in t["answers"].items() if a["wrong"]]
    out += ["", f"Misses ({len(wrong)}):"] + [f"  {i} rep {n}: {'; '.join(x)}" for i, n, x in wrong]
    return "\n".join(out)
