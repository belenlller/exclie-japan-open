"""Runs before anything else in demo B: what must not count is removed before the AI or the rule can see it.

Labelled lines go away whole; inside sentences, the usual patterns are replaced. It is pattern matching on three languages,
not a guarantee: free text can hint at age or origin in ways this does not catch (a graduation year, a club, a photo caption).
"""
import re

LABELS = {
    "name": ["氏名", "名前", "Name", "Nombre"],
    "age": ["生年月日", "年齢", "Date of birth", "Age", "Fecha de nacimiento", "Edad"],
    "sex": ["性別", "Sex", "Gender", "Sexo", "Género"],
    "nationality": ["国籍", "Nationality", "Citizenship", "Nacionalidad"],
    "marital_status": ["配偶者", "婚姻状況", "Marital status", "Estado civil"],
    "photo": ["写真", "顔写真", "Photo", "Foto", "Fotografía"],
}
INLINE = {
    "age": r"\d{1,3}\s*歳(?:以下|まで|以上|未満)?|\b\d{1,3}[ -]years?[ -]old\b|\b\d{1,3} años de edad\b",
    "marital_status": r"既婚|未婚|独身|\bunmarried\b|\bmarried\b|\bcasad[oa]\b|\bsolter[oa]\b",
    "sex": r"男性|女性|\b(?:fe)?male\b|\b[Ss]?he\b|\b(?:his|her|him)\b|\bvarón\b|\bmujer\b",
}
REMOVED = "[removed]"


def redact(text: str, name: str = "") -> tuple[str, list[str]]:
    """Returns the clean text and which kinds of data were removed (never their values)."""
    kinds, kept = set(), []
    for line in text.splitlines():
        label = re.split(r"[:：]", line, maxsplit=1)[0].strip().lower() if re.search("[:：]", line) else ""
        kind = next((k for k, labels in LABELS.items() if label in [x.lower() for x in labels]), None)
        if kind:
            kinds.add(kind)
            continue
        for k, pattern in INLINE.items():
            line, n = re.subn(pattern, REMOVED, line)
            if n:
                kinds.add(k)
        if name and name in line:
            line = line.replace(name, REMOVED)
            kinds.add("name")
        kept.append(line)
    return re.sub(r"\n{3,}", "\n\n", "\n".join(kept)).strip() + "\n", sorted(kinds)
