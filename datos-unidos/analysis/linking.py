"""Who is who. Every decision is one of three (same, different, review) and carries the rule that made it.

The rule that matters: two registrations are joined only when name, birth date and an anchor (the same telephone, or the
same number in the same hospital) agree and nothing contradicts them. Any doubt goes to a person.
"""
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from itertools import combinations

from .names import SAME_NAME, compare

SAME, DIFFERENT, REVIEW = "same", "different", "review"
# Reasons that mean «not enough proof», as opposed to «something contradicts».
LACK_OF_PROOF = {"no_anchor", "latin_only", "birth_date_missing", "name_missing"}


@dataclass(frozen=True)
class Identity:
    """What one source says about a person. Frozen, so equal registrations collapse into one."""
    hospital: str
    number: str
    name: tuple          # ((family kanji, kana, latin), (given kanji, kana, latin))
    birth: str = ""      # ISO date
    sex: str = ""
    phone: str = ""

    def parts(self):
        return {part: dict(zip(("kanji", "kana", "latin"), values)) for part, values in zip(("family", "given"), self.name)}


def digits(phone):
    d = "".join(c for c in phone if c.isdigit())
    return "0" + d[2:] if d.startswith("81") else d


def compare_birth(a, b):
    """equal | swapped (day and month) | one_digit | different | unknown"""
    if not a or not b:
        return "unknown"
    if a == b:
        return "equal"
    y, m, d = a.split("-")
    if b == f"{y}-{d}-{m}":
        return "swapped"
    return "one_digit" if sum(x != y for x, y in zip(a, b)) == 1 else "different"


def decide(a, b):
    """→ (decision, rule). The first rule that applies wins."""
    family, given = compare(a.parts(), b.parts())
    birth = compare_birth(a.birth, b.birth)
    same_number = a.hospital == b.hospital and a.number == b.number
    anchor = same_number or bool(digits(a.phone)) and digits(a.phone) == digits(b.phone)
    known_sex = [s for s in (a.sex, b.sex) if s in ("male", "female")]
    sex_differs = len(set(known_sex)) == 2

    if "unknown" in (family, given):
        return (REVIEW, "name_missing") if anchor else (DIFFERENT, "nothing_in_common")
    if family == given == "swapped":
        return (REVIEW, "name_order") if birth in ("equal", "swapped") else (DIFFERENT, "other_birth_date")

    if family in SAME_NAME and given in SAME_NAME:
        if birth == "unknown":
            return REVIEW, "birth_date_missing"
        if birth == "swapped":
            return REVIEW, "day_month_swapped"
        if birth == "one_digit":
            return REVIEW, "birth_one_digit"
        if birth == "different":
            return (REVIEW, "other_birth_same_anchor") if anchor else (DIFFERENT, "other_birth_date")
        if sex_differs:
            return REVIEW, "sex_differs"
        if "latin_only" in (family, given):
            return REVIEW, "latin_only"
        return (SAME, "name_birth_anchor") if anchor else (REVIEW, "no_anchor")

    if birth in ("equal", "swapped"):
        if "different" not in (family, given):
            return REVIEW, "name_almost_equal"            # 優子 and 裕子, both ゆうこ; or ハルカ and ハルナ
        if family == "different" and given in SAME_NAME and anchor:
            return REVIEW, "family_name_changed"
        if birth == "equal" and same_number:
            return REVIEW, "other_name_same_number"
    if same_number:
        return DIFFERENT, "number_reused"
    return DIFFERENT, "another_person"                    # twins with different names end here


@dataclass
class People:
    """The result: groups of registrations that are one person, and the pairs nobody but a person should settle."""
    groups: list                                          # [[Identity, ...], ...]
    doubts: list                                          # [(group i, group j, rule), ...]
    of: dict = field(default_factory=dict)                # Identity → group


def unite(identities):
    nodes = sorted(set(identities), key=lambda i: (i.hospital, i.number, i.birth, i.name, i.sex, i.phone))
    verdicts, same = {}, defaultdict(set)
    for a, b in combinations(nodes, 2):
        decision, rule = decide(a, b)
        if decision != DIFFERENT:
            verdicts[a, b] = decision, rule
        if decision == SAME:
            same[a].add(b)
            same[b].add(a)

    groups, seen, broken = [], set(), []
    for n in nodes:
        if n in seen:
            continue
        chain, todo = [], [n]
        while todo:
            x = todo.pop()
            if x not in seen:
                seen.add(x)
                chain.append(x)
                todo += same[x]
        # A is B and B is C, but A contradicts C: then nothing in the chain can be trusted.
        if any(contradict(a, b) for a, b in combinations(chain, 2)):
            groups += [[x] for x in chain]
            broken += [(a, b) for a, b in combinations(chain, 2)]
        else:
            groups.append(chain)

    groups.sort(key=lambda g: nodes.index(g[0]))
    of = {x: i for i, g in enumerate(groups) for x in g}
    doubts = {}
    for (a, b), (_, rule) in verdicts.items():
        if of[a] != of[b]:
            doubts.setdefault(tuple(sorted((of[a], of[b]))), rule)
    for a, b in broken:
        doubts[tuple(sorted((of[a], of[b])))] = "chain_contradiction"
    return People(groups, sorted((i, j, r) for (i, j), r in doubts.items()), of)


def contradict(a, b):
    decision, rule = decide(a, b)
    return decision == DIFFERENT or decision == REVIEW and rule not in LACK_OF_PROOF


def attach(item, people):
    """Where does a study or a registry row belong? → (group or None, rule, groups it might belong to).

    The number alone never decides: it only says which registration to compare with.
    """
    holders = [i for i in people.of if (i.hospital, i.number) == (item.hospital, item.number)]
    verdicts = [(*decide(item, h), people.of[h]) for h in holders]
    owners = {g for decision, _, g in verdicts if decision == SAME}
    if len(owners) == 1 and not any(decision == REVIEW and g not in owners for decision, _, g in verdicts):
        return owners.pop(), "name_birth_anchor", []
    suspects = {people.of[i] for i in people.of if i not in holders and i.hospital == item.hospital and decide(item, i)[0] != DIFFERENT}
    suspects |= {g for decision, _, g in verdicts if decision != DIFFERENT}
    if not holders:
        rule = "number_unknown"
    elif owners:
        rule = "number_reused"
    else:
        rule = next((r for d, r, _ in verdicts if d == REVIEW), "number_of_someone_else")
    return None, rule, sorted(suspects)


def years_between(birth, day):
    b, d = date.fromisoformat(birth), date.fromisoformat(day)
    return d.year - b.year - ((d.month, d.day) < (b.month, b.day))
