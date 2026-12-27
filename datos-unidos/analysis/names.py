"""Comparing Japanese names written in kanji, kana or Latin letters. Pure functions, no dictionary, no AI."""
import re
import unicodedata
from functools import cache

# Shapes of the same character that systems mix up. Being equal here is never enough to join two patients (see linking.py).
VARIANTS = str.maketrans("髙﨑邊邉齋齊澤濱廣嶋", "高崎辺辺斎斉沢浜広島")

ROMAJI = {
    **dict(zip("アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン",
               "A I U E O KA KI KU KE KO SA SHI SU SE SO TA CHI TSU TE TO NA NI NU NE NO HA HI FU HE HO "
               "MA MI MU ME MO YA YU YO RA RI RU RE RO WA O N".split())),
    **dict(zip("ガギグゲゴザジズゼゾダヂヅデドバビブベボパピプペポ",
               "GA GI GU GE GO ZA JI ZU ZE ZO DA JI ZU DE DO BA BI BU BE BO PA PI PU PE PO".split())),
}
SMALL = {"ャ": "YA", "ュ": "YU", "ョ": "YO"}


@cache
def kana(text):
    """Half width, hiragana and spaces out of the way: everything becomes full-width katakana."""
    text = re.sub(r"[\s・]", "", unicodedata.normalize("NFKC", text or ""))
    return "".join(chr(ord(c) + 0x60) if "ぁ" <= c <= "ゖ" else c for c in text)


@cache
def kanji(text):
    # The variants go first: NFKC would not touch them, but it must not see half a pair either.
    return re.sub(r"\s", "", unicodedata.normalize("NFKC", (text or "").translate(VARIANTS)))


@cache
def romaji(text):
    """Katakana → Latin letters. ハナコ → HANAKO, ショウタ → SHOUTA."""
    out, double = "", False
    for c in kana(text):
        if c == "ッ":
            double = True
        elif c in SMALL and out.endswith("I"):
            out = out[:-1] + (SMALL[c][1:] if out.endswith(("SHI", "CHI", "JI")) else SMALL[c])
        elif c == "ー":
            continue
        else:
            syllable = ROMAJI.get(c, "")
            out += (syllable[:1] if double else "") + syllable
            double = False
    return out


@cache
def latin(text):
    """One spelling out of many: SI and SHI, OHNO, ONO and OONO. It loses vowel length, so it proves little on its own."""
    t = re.sub(r"[^A-Z]", "", unicodedata.normalize("NFKD", text or "").upper())
    for old, new in [("SY", "SH"), ("TY", "CH"), ("ZY", "J"), ("JY", "J"), ("SI", "SHI"), ("TI", "CHI"), ("ZI", "JI"), ("TU", "TSU")]:
        t = t.replace(old, new)
    t = re.sub(r"(?<![SC])HU", "FU", t)
    t = re.sub(r"M(?=[BPM])", "N", t)
    t = re.sub(r"OH(?![AIUEO])", "O", t)
    return re.sub(r"UU+", "U", re.sub(r"O[OU]+", "O", t))


@cache
def distance(a, b):
    """How many letters to change, add or remove to go from one to the other."""
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        previous, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            previous, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, previous + (x != y))
    return row[-1]


def compare_part(a, b):
    """One part of the name (family or given), each side {"kanji","kana","latin"}, any of them empty.

    equal | latin_only | scripts_disagree | similar | different | unknown
    """
    same_kanji = kanji(a["kanji"]) == kanji(b["kanji"]) if a["kanji"] and b["kanji"] else None
    same_kana = kana(a["kana"]) == kana(b["kana"]) if a["kana"] and b["kana"] else None
    la, lb = (latin(x["latin"] or romaji(x["kana"])) for x in (a, b))
    same_latin = la == lb if la and lb else None
    votes = [v for v in (same_kanji, same_kana, same_latin) if v is not None]
    if not votes:
        return "unknown"
    if True in votes and False in votes:
        return "scripts_disagree"
    if all(votes):
        return "equal" if same_kanji or same_kana else "latin_only"
    close = (same_kana is False and distance(kana(a["kana"]), kana(b["kana"])) <= 1) or (la and lb and distance(la, lb) <= 1)
    return "similar" if close else "different"


def compare(a, b):
    """Whole names, each {"family": part, "given": part} → (family, given), the verdict on each part."""
    family, given = compare_part(a["family"], b["family"]), compare_part(a["given"], b["given"])
    if "different" in (family, given) and compare_part(a["family"], b["given"]) in SAME_NAME \
            and compare_part(a["given"], b["family"]) in SAME_NAME:
        return "swapped", "swapped"
    return family, given


SAME_NAME = ("equal", "latin_only")
