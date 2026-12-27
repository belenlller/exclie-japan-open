"""Readers for every format a report was ever saved in. A report is never rewritten: it is read with the reader of its version."""
import json
import re
import xml.etree.ElementTree as ET


class Unreadable(Exception):
    pass


def _v1(body: bytes, encoding: str) -> dict:
    """Lines of 'label:value' in the encoding of the workstation; a line without a label continues the previous one."""
    labels, result, last = {"所見": "finding", "診断": "impression"}, {}, None
    for line in body.decode(encoding).splitlines():
        label, colon, value = line.partition(":")
        if colon and label in labels:
            last = labels[label]
            result[last] = value
        elif last:
            result[last] += "\n" + line
    return {"finding": result["finding"], "impression": result["impression"]}


def _v2(body: bytes, encoding: str) -> dict:
    """XML that declares its own encoding. Python's parser does not read Shift_JIS, so it is decoded first."""
    declared = re.match(rb'<\?xml[^>]*encoding="([\w-]+)"[^>]*\?>', body)
    if not declared:
        raise ValueError("it does not say its encoding")
    encoding = declared[1].decode().lower()
    text = body[declared.end():].decode({"shift_jis": "cp932"}.get(encoding, encoding))
    if "<!DOCTYPE" in text:
        raise ValueError("no DTD expected")
    report = ET.fromstring(text)
    parts = {"finding": report.findtext("shoken"), "impression": report.findtext("shindan")}
    if None in parts.values():
        raise ValueError("a part is missing")
    return parts


def _v3(body: bytes, encoding: str) -> dict:
    report = json.loads(body.decode("utf-8"))
    return {"finding": report["finding"], "impression": report["impression"]}


READERS = {1: _v1, 2: _v2, 3: _v3}


def read(version: int, body: bytes, encoding: str) -> dict:
    try:
        return READERS[version](body, encoding)
    except (KeyError, ValueError, TypeError, LookupError, ET.ParseError) as e:  # UnicodeDecodeError is a ValueError
        raise Unreadable(f"format {version}: {type(e).__name__}") from e
