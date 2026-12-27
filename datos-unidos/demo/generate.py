"""Invents two hospitals whose patients overlap, and writes what each system would send.

  python -m demo.generate <run folder> [seed]

It knows who everybody is and keeps it in truth.json, which only demo/score.py and the tests read. Same seed, same bytes.
Every name, number and telephone is made up (090-0000-xxxx is not an assigned range as far as we know).
"""
import json
import random
import sys
from datetime import date, timedelta
from pathlib import Path

from analysis.names import romaji
from nodes.common import person_name, uid

FAMILY = [tuple(p.split()) for p in """佐藤 サトウ|鈴木 スズキ|田中 タナカ|伊藤 イトウ|山本 ヤマモト|中村 ナカムラ|小林 コバヤシ|加藤 カトウ
吉田 ヨシダ|山田 ヤマダ|佐々木 ササキ|松本 マツモト|井上 イノウエ|木村 キムラ|清水 シミズ|山崎 ヤマザキ|森 モリ|池田 イケダ|橋本 ハシモト|阿部 アベ
石川 イシカワ|前田 マエダ|藤田 フジタ|小川 オガワ|岡田 オカダ|村上 ムラカミ|長谷川 ハセガワ|近藤 コンドウ|石井 イシイ|坂本 サカモト|遠藤 エンドウ
青木 アオキ|藤井 フジイ|西村 ニシムラ|福田 フクダ|太田 オオタ|三浦 ミウラ|岡本 オカモト|松田 マツダ|中野 ナカノ""".replace("\n", "|").split("|")]
GIVEN = {
    "female": [tuple(p.split()) for p in "花子 ハナコ|恵子 ケイコ|由美 ユミ|幸子 サチコ|久美子 クミコ|洋子 ヨウコ|明美 アケミ|直美 ナオミ|京子 キョウコ|智子 トモコ|真理 マリ|和子 カズコ|美穂 ミホ|里香 リカ|千春 チハル|文子 フミコ".split("|")],
    "male": [tuple(p.split()) for p in "太郎 タロウ|健一 ケンイチ|誠 マコト|浩 ヒロシ|隆 タカシ|修 オサム|茂 シゲル|正 タダシ|和夫 カズオ|幸一 コウイチ|哲也 テツヤ|大輔 ダイスケ|直樹 ナオキ|翔太 ショウタ|三郎 サブロウ|秀樹 ヒデキ".split("|")],
}
ICD = {"lung": "C34.9", "colon": "C18.9", "liver": "C22.0", "stomach": "C16.9", "breast": "C50.9", "": "I10"}
LOCAL_B = {"lung": "LUNG", "colon": "COLON", "liver": "HCC", "stomach": "GASTRIC", "breast": "BREAST", "": "HTN"}
TREAT_A = {"surgery": "SURG", "chemotherapy": "CHEMO", "radiotherapy": "RADIO"}
TREAT_B = {"surgery": "OPE", "chemotherapy": "CTX", "radiotherapy": "RTX"}
OUTCOME_C = {"remission": "寛解", "stable": "安定", "progression": "進行", "deceased": "死亡"}
STATION = {"A": "CT_A1", "B": "CT_B1"}


def era(d):
    name, first = next((n, f) for n, f in [("令和", date(2019, 5, 1)), ("平成", date(1989, 1, 8)), ("昭和", date(1926, 12, 25))] if d >= f)
    year = d.year - first.year + 1
    return f"{name}{'元' if year == 1 else year}年{d.month}月{d.day}日"


class World:
    def __init__(self, seed):
        self.r = random.Random(seed)
        self.people, self.out = [], {"a": [], "b": [], "c": [], "typed": {"CT_A1": [], "CT_B1": []}, "orders": []}
        self.truth = {"messages": {}, "studies": {}, "scenarios": {}}
        self.next = {"A": 10400, "B": 20900}
        self.phones = 0

    # People

    def person(self, at, **fixed):
        r = self.r
        sex = fixed.get("sex") or r.choice(["female", "male"])
        tumour = r.choices(["lung", "colon", "liver", "stomach", "breast", ""], [40, 15, 12, 12, 9, 12])[0]
        tumour = "lung" if tumour == "breast" and sex == "male" else tumour
        found = date(2023, 1, 10) + timedelta(days=r.randrange(700))
        treated = found + timedelta(days=r.randrange(15, 60)) if tumour and r.random() < .9 else None
        cts = []
        if treated:
            if r.random() < .88:
                cts.append(treated - timedelta(days=r.randrange(3, 80)))
            if r.random() < .82:
                cts.append(treated + timedelta(days=r.randrange(25, 230)))
        elif tumour or r.random() < .3:
            cts.append(found + timedelta(days=r.randrange(1, 20)))
        self.phones += 1
        p = {"id": len(self.people), "family": r.choice(FAMILY), "given": r.choice(GIVEN[sex]), "sex": sex,
             "birth": date(1938, 1, 1) + timedelta(days=r.randrange(365 * 45)), "phone": f"090-0000-{self.phones:04d}",
             "tumour": tumour, "stage": r.choice(["I", "II", "III", "IV"]) if tumour and r.random() < .8 else "", "found": found,
             "treated": treated, "treatment": r.choice(list(TREAT_A)) if treated else "", "cts": cts,
             "outcome": r.choice(list(OUTCOME_C)) if treated and r.random() < .8 else "", "at": at} | fixed
        p["numbers"] = {h: self.number(h) for h in at}
        self.people.append(p)
        return p

    def number(self, hospital):
        self.next[hospital] += 1
        return f"{'00' if hospital == 'A' else 'B-'}{self.next[hospital]}"

    def tag(self, scenario, p):
        self.truth["scenarios"].setdefault(scenario, []).append(p["id"])

    # What each system writes. `w` is how that hospital wrote the person down, mistakes included.

    def register(self, p, hospital, diagnosis, treatment, **w):
        w = {"family": p["family"], "given": p["given"], "birth": p["birth"], "phone": p["phone"], "number": p["numbers"][hospital]} | w
        (self.to_a if hospital == "A" else self.to_b)(p, w, diagnosis, treatment)
        p.setdefault("written", {})[hospital] = w

    def message(self, system, p, body, broken=False):
        list_ = self.out[system]
        n = f"{system.upper()}{len(list_) + 1:05d}"
        list_.append(body.replace("{ID}", n))
        if not broken:
            self.truth["messages"][f"hospital-{system}#{n}"] = p["id"]

    def to_a(self, p, w, diagnosis, treatment):
        reps = [f"{w['family'][0]}^{w['given'][0]}^^^^^L^I"] + ([f"{w['family'][1]}^{w['given'][1]}^^^^^L^P"] if self.r.random() < .93 else [])
        phone = w["phone"] if self.r.random() < .93 else ""
        pid = f"PID|1||{w['number']}^^^A^MR||{'~'.join(reps)}||{w['birth']:%Y%m%d}|{'M' if p['sex'] == 'male' else 'F'}|||||{phone}"
        head = "MSH|^~\\&|EHR-A|HOSP-A|RECEIVER|DEMO|20250106||ADT^{T}|{ID}|P|2.5||||||UNICODE UTF-8"
        body = [head.replace("{T}", "A04"), pid]
        if diagnosis:
            body.append(f"DG1|1||{ICD[p['tumour']]}^^I10||{p['found']:%Y%m%d}")
            if p["stage"]:
                body.append(f"OBX|1|ST|STAGE||{p['stage']}")
        self.message("a", p, "\r".join(body))
        if treatment and p["treated"]:
            broken = w.get("broken")
            number = pid.replace(w["number"], "") if broken == "no_id" else pid
            code = "XX9" if broken == "code" else TREAT_A[p["treatment"]]
            self.message("a", p, "\r".join([head.replace("{T}", "A08"), number, f"PR1|1||{code}||{p['treated']:%Y%m%d}"]), bool(broken))

    def to_b(self, p, w, diagnosis, treatment):
        latin = f"{romaji(w['family'][1])}^{romaji(w['given'][1])}"
        only_latin = w.get("only_latin")
        kanji = "" if only_latin else f"{w['family'][0]}\u3000{w['given'][0]}"
        kana = "" if only_latin or self.r.random() < .08 else f"{w['family'][1]}\u3000{w['given'][1]}"
        phone = "+81 " + w["phone"][1:].replace("-", " ") if self.r.random() < .93 or w.get("only_latin") else ""
        birth = "1961/13/31" if w.get("broken") else f"{w['birth']:%Y/%m/%d}"
        body = ["MSH|^~\\&|KARTE-B|HOSP-B|RECEIVER|DEMO|20250106||ADT^A08|{ID}|P|2.4||||||ISO IR87",
                f"PID|1|{w['number']}|||{latin}|||{'1' if p['sex'] == 'male' else '2'}|{kanji}|||||{phone}", f"ZPI|{kana}|{birth}"]
        if diagnosis:
            body.append(f"ZDG|{p['found']:%Y/%m/%d}|{LOCAL_B[p['tumour']]}|{p['stage']}")
        if treatment and p["treated"]:
            body.append(f"ZTX|{p['treated']:%Y/%m/%d}|{TREAT_B[p['treatment']]}")
        self.message("b", p, "\r".join(body), bool(w.get("broken")))

    def outcome(self, p, hospital):
        if p["outcome"]:
            w, n = p["written"][hospital], len(self.out["c"]) + 1
            self.out["c"].append([str(n), hospital, w["number"], f"{w['family'][1]} {w['given'][1]}", era(w["birth"]), OUTCOME_C[p["outcome"]],
                                  f"{p['treated'] + timedelta(days=self.r.randrange(200, 400))}"])
            self.truth["messages"][f"registry-c#{n}"] = p["id"]

    def exam(self, p, hospital, day, how, header=None):
        """A CT. `worklist` leaves only an order: no patient data. `typed` leaves the header somebody typed, right or wrong."""
        w, n = p["written"][hospital], len(self.truth["studies"]) + 1
        study = uid("study", n)
        self.truth["studies"][study] = p["id"]
        if how == "worklist":
            self.out["orders"].append({"accession": f"ACC{n:05d}", "hospital": hospital, "number": w["number"], "station": STATION[hospital],
                                       "date": f"{day:%Y%m%d}", "study_uid": study})
        else:
            join = lambda i: f"{w['family'][i]}^{w['given'][i]}"
            latin = f"{romaji(w['family'][1])}^{romaji(w['given'][1])}"
            self.out["typed"][STATION[hospital]].append(
                {"name": person_name(latin, join(0), join(1)), "number": w["number"], "birth": f"{w['birth']:%Y%m%d}",
                 "sex": "M" if p["sex"] == "male" else "F", "accession": "", "study_uid": study, "date": f"{day:%Y%m%d}", "latin": latin} | (header or {}))
        return study


def build(seed):
    w = World(seed)
    r = w.r

    def both(scenario, change=None, **fixed):
        """Somebody seen in the two hospitals: diagnosed in one, treated in the other. `change` is how B wrote them down."""
        p = w.person("AB", **fixed)
        in_a = r.random() < .5
        w.register(p, "A", True, not in_a)
        w.register(p, "B", r.random() < .4, in_a, **(change(p) if change else {}))
        w.tag(scenario, p)
        return p

    swap = lambda d: date(d.year, d.day, d.month)
    can_swap = lambda: date(r.randrange(1940, 1980), *r.choice([(4, 12), (3, 8), (11, 5), (2, 9), (7, 10)]))
    for _ in range(60):
        both("seen_in_both")
    for family in (("髙橋", "タカハシ"), ("山﨑", "ヤマザキ"), ("渡邊", "ワタナベ")):
        both("character_variant", lambda p: {"family": (p["family"][0].translate(str.maketrans("髙﨑邊", "高崎辺")), p["family"][1])}, family=family)
    for _ in range(3):
        both("date_swapped", lambda p: {"birth": swap(p["birth"])}, birth=can_swap())
    for _ in range(4):
        both("phone_changed", lambda p: {"phone": p["phone"].replace("-0000-", "-0009-")})
    for _ in range(2):
        both("family_name_changed", lambda p: {"family": ("星野", "ホシノ")}, sex="female")
    for _ in range(3):
        both("latin_only", lambda p: {"only_latin": True})
    both("one_digit", lambda p: {"birth": p["birth"].replace(year=p["birth"].year ^ 1)}, birth=can_swap())
    for _ in range(2):
        both("lost_unreadable_birth", lambda p: {"broken": True})

    def alone(hospital, scenario, broken=None, **fixed):
        p = w.person(hospital, **fixed)
        w.register(p, hospital, True, True, broken=broken)
        w.tag(scenario, p)
        return p

    for i in range(90):
        alone("A" if i < 48 else "B", "one_hospital")
    for broken in ("no_id", "no_id", "no_id", "code"):
        alone("A", "lost_treatment", broken, tumour="lung", found=date(2024, 3, 1), treated=date(2024, 4, 2), treatment="surgery",
              cts=[date(2024, 3, 20), date(2024, 6, 20)], outcome="stable")

    # Not the same person, however much they look like it.
    for i in range(4):
        one = alone("A", "homonym")
        alone("B", "homonym", family=one["family"], given=one["given"], sex=one["sex"], birth=one["birth"] + timedelta(days=700 + 411 * i))
    for _ in range(2):
        one = alone("A", "homonym_same_birthday")
        alone("B", "homonym_same_birthday", family=one["family"], given=one["given"], sex=one["sex"], birth=one["birth"])
    for a, b, sex in ((("美咲", "ミサキ"), ("彩香", "アヤカ"), "female"), (("拓海", "タクミ"), ("亮", "リョウ"), "male"),
                      (("遥", "ハルカ"), ("春菜", "ハルナ"), "female"), (("由紀", "ユキ"), ("優希", "ユウキ"), "female")):
        one = alone("A", "twins", given=a, sex=sex)
        alone("B", "twins", given=b, family=one["family"], sex=sex, birth=one["birth"], phone=one["phone"])

    # A number given again to somebody else, and one person with two numbers in the same hospital.
    for _ in range(3):
        old = alone("A", "number_reused")
        new = w.person("A")
        new["numbers"]["A"] = old["numbers"]["A"]
        w.register(new, "A", True, True)
        w.tag("number_reused", new)
    for _ in range(3):
        p = alone("A", "two_numbers")
        p["again"] = w.number("A")
        first = p["written"]["A"]
        w.register(p, "A", False, False, number=p["again"])
        p["written"]["A"] = first

    # Outcomes and exams, once everybody has a number.
    usable = [p for p in w.people if p.get("written")]
    taken = {(h, x["number"]) for p in usable for h, x in p["written"].items()}
    typo = lambda n: n[:-2] + n[-1] + n[-2]                                  # 10427 → 10472, two digits the wrong way round
    exams = []
    for p in usable:
        hospitals = [h for h, x in p["written"].items() if not (h == "B" and x.get("broken"))]
        w.outcome(p, r.choice(hospitals))
        for day in p["cts"]:
            exams.append((p, r.choice(hospitals), day))
    reused = set(w.truth["scenarios"]["number_reused"])
    lands = lambda e: (e[1], typo(e[0]["written"][e[1]]["number"]))
    wrong = [e for e in exams if e[0]["id"] not in reused and lands(e) in taken and lands(e)[1] != e[0]["written"][e[1]]["number"]]
    r.shuffle(wrong)
    wrong.sort(key=lambda e: (e[1] != "A", e[0]["tumour"] != "lung"))         # the first one tells the story
    wrong[1:] = r.sample(wrong[1:], len(wrong) - 1)
    plan = {id(e): "wrong_number" for e in wrong[:9]}
    rest = [e for e in exams if id(e) not in plan]
    r.shuffle(rest)
    for how, many in (("number_unknown", 2), ("no_name", 3), ("latin_name", 3)):
        for e in rest[:many]:
            plan[id(e)] = how
        rest = rest[many:]
    for e in [e for e in rest if e[0]["birth"].day <= 12 and e[0]["birth"].day != e[0]["birth"].month][:3]:
        plan[id(e)] = "birth_swapped"
    # Half of the others typed without a mistake, half through the worklist.
    for i, e in enumerate(rest):
        plan.setdefault(id(e), "typed_right" if i % 2 else "worklist")

    mistakes, made = {}, {}
    for e in exams:
        p, hospital, day = e
        x, how = p["written"][hospital], plan[id(e)]
        header = {"wrong_number": lambda: {"number": typo(x["number"])}, "number_unknown": lambda: {"number": x["number"][:-3] + "999"},
                  "no_name": lambda: {"name": ""}, "latin_name": lambda: {"name": f"{romaji(x['family'][1])}^{romaji(x['given'][1])}"},
                  "birth_swapped": lambda: {"birth": f"{swap(x['birth']):%Y%m%d}"}}.get(how, dict)()
        study = made[id(e)] = w.exam(p, hospital, day, "worklist" if how == "worklist" else "typed", header)
        mistakes.setdefault(how, []).append(study)
    # The story: one exam whose number was mistyped, and the same exam again with the worklist.
    e = wrong[0]
    typed_uid = made[id(e)]
    listed_uid = w.exam(*e, "worklist")
    w.truth["story"] = {"typed": typed_uid, "worklist": listed_uid}
    w.truth["mistakes"] = mistakes

    # Noise every interface sees: the same message twice, and an old message number used for something else.
    # Both go at the end, so the originals are always in first.
    a = w.out["a"]
    again = [a[i] for i in range(5, 95, 9)]
    a += again + [a[0].replace("PID|1||", "PID|1|CHANGED|")]
    b = w.out["b"]
    b += [b[i] for i in range(4, 44, 10)]
    w.out["c_again"] = w.out["c"][:6]
    return w


def true_facts(w):
    """What the pipeline should conclude if every system had been right."""
    return {str(p["id"]): {"tumour": p["tumour"], "treated": str(p["treated"] or ""), "cts": [str(d) for d in p["cts"]], "outcome": p["outcome"]}
            for p in w.people if p.get("written")}


def main(run, seed=20261226):
    source = Path(run) / "source"
    source.mkdir(parents=True, exist_ok=True)
    w = build(seed)
    put = lambda name, data: (source / name).write_text(data if isinstance(data, str) else json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    (source / "a.hl7").write_bytes("\n".join(w.out["a"]).encode("utf-8"))
    (source / "b.hl7").write_bytes("\n".join(w.out["b"]).encode("iso2022_jp"))
    csv = lambda rows: "".join(",".join(r) + "\r\n" for r in [["row_no", "hospital", "patient_no", "name_kana", "birth", "outcome", "outcome_date"], *rows])
    put("c.csv", csv(w.out["c"]))
    put("c-sent-again.csv", csv(w.out["c_again"]))
    put("orders.json", w.out["orders"])
    for station, exams in w.out["typed"].items():
        put(f"typed-{station}.json", exams)
    put("truth.json", w.truth | {"people": true_facts(w)})
    return w


if __name__ == "__main__":
    world = main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 20261226)
    print({k: len(v) for k, v in world.out.items()}, {k: len(v) for k, v in world.truth["mistakes"].items()}, len(world.people))
