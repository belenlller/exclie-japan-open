"""Invent the old server: a database in two encodings with era dates, its DICOM files, and the damage of twenty years.

Everything is made up here. The surnames are words such as 見本 (sample) or 架空 (fictitious), so nobody can be mistaken for a real person.
"""
import array
import datetime as dt
import math
import random
import sqlite3
from pathlib import Path

import pydicom
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian

from .nodes import IMAGE_KINDS

SURNAMES = [("見本", "ミホン"), ("架空", "カクウ"), ("例田", "レイタ"), ("仮野", "カリノ"), ("試山", "タメヤマ"), ("模擬", "モギ"), ("髙例", "タカレイ")]
NAMES = [("一郎", "イチロウ"), ("花子", "ハナコ"), ("二郎", "ジロウ"), ("春子", "ハルコ"), ("三郎", "サブロウ"), ("夏子", "ナツコ"), ("四郎", "シロウ"), ("秋子", "アキコ")]
HALF_KANA = dict(zip("アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロンャュョ", "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾝｬｭｮ")) | {
    "ガ": "ｶﾞ", "ギ": "ｷﾞ", "グ": "ｸﾞ", "ゲ": "ｹﾞ", "ゴ": "ｺﾞ", "ジ": "ｼﾞ", "ダ": "ﾀﾞ", "デ": "ﾃﾞ", "ド": "ﾄﾞ", "バ": "ﾊﾞ", "ブ": "ﾌﾞ"}
FINDINGS = [("明らかな異常所見なし。", "異常なし"), ("右下肺野に淡い陰影あり。", "経過観察"), ("肝に小さな嚢胞を認める。", "良性の変化"), ("骨折線は認めない。", "打撲")]
ENCODING = {"W01": "cp932", "W02": "cp932", "U01": "euc_jp", "U09": "cp932"}
KINDS = dict(zip(("CT", "XR", "MR", "US"), IMAGE_KINDS))
UID = "2.25.314159."  # a private number space for this demonstration
SCHEMA = """
CREATE TABLE PAT (ROWNO INTEGER PRIMARY KEY, PID TEXT, NAMEK BLOB, NAMEN BLOB, SEX TEXT, BIRTH TEXT, STN TEXT);
CREATE TABLE EXM (ROWNO INTEGER PRIMARY KEY, EXNO TEXT, PID TEXT, SUID TEXT, MOD TEXT, EXDATE TEXT, FEE INTEGER);
CREATE TABLE DOC (ROWNO INTEGER PRIMARY KEY, DOCNO TEXT, EXNO TEXT, VER INTEGER, BODY BLOB, STN TEXT);
CREATE TABLE TRF (ROWNO INTEGER PRIMARY KEY, TRNO TEXT, PID TEXT, FROMW TEXT, TOW TEXT, ST TEXT);
CREATE TABLE ORD (ROWNO INTEGER PRIMARY KEY, ORNO TEXT, PID TEXT, TRNO TEXT, KIND TEXT, WARD TEXT, HOMEW TEXT, BORN TEXT, ST TEXT);
CREATE TABLE IMG (ROWNO INTEGER PRIMARY KEY, SOPUID TEXT, SUID TEXT, PATH TEXT, BYTES INTEGER);
"""


def era(day: dt.date, style: int = 0) -> str:
    letter, kanji, start = next(e for e in (("R", "令和", dt.date(2019, 5, 1)), ("H", "平成", dt.date(1989, 1, 8)),
                                            ("S", "昭和", dt.date(1926, 12, 25)), ("T", "大正", dt.date(1912, 7, 30))) if day >= e[2])
    year = day.year - start.year + 1
    return [f"{letter}{year:02}.{day.month:02}.{day.day:02}", f"{letter}{year}.{day.month}.{day.day}",
            f"{kanji}{'元' if year == 1 else year}年{day.month}月{day.day}日", day.strftime("%Y%m%d")][style]


def document(version: int, finding: str, impression: str, encoding: str) -> bytes:
    if version == 1:
        return f"所見:{finding}\r\n診断:{impression}\r\n".encode(encoding)
    if version == 2:
        return f'<?xml version="1.0" encoding="Shift_JIS"?><report><shoken>{finding}</shoken><shindan>{impression}</shindan></report>'.encode("cp932")
    return ('{"finding": "%s", "impression": "%s"}' % (finding, impression)).encode()


def image(path: Path, uid: str, study: str, modality: str, patient: str, name: str, side: int, seed: int) -> None:
    """A drawn phantom: an oval 'body' with two darker ovals and some noise. It is not anybody's image."""
    rnd = random.Random(seed)
    ovals = [(0, 0, .85, .65, 700), (-.35, 0, .25 + .02 * (seed % 5), .4, -450), (.35, 0, .25 + .02 * (seed % 4), .4, -450), (0, .45, .1, .1, 500)]
    pixels = array.array("H")
    for y in range(side):
        v = 2 * y / side - 1
        for x in range(side):
            u = 2 * x / side - 1
            pixels.append(200 + sum(d for cx, cy, rx, ry, d in ovals if ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 < 1) + rnd.randrange(60))
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID, meta.MediaStorageSOPInstanceUID, meta.TransferSyntaxUID = KINDS[modality], uid, ExplicitVRLittleEndian
    ds = FileDataset(str(path), {}, file_meta=meta, preamble=b"\0" * 128)
    ds.SpecificCharacterSet = ["", "ISO 2022 IR 87"]
    ds.SOPClassUID, ds.SOPInstanceUID, ds.StudyInstanceUID, ds.SeriesInstanceUID = KINDS[modality], uid, study, study + ".1"
    ds.PatientID, ds.PatientName, ds.Modality = patient, name, "CR" if modality == "XR" else modality
    ds.ImageComments = "Drawn phantom, fictitious patient"
    ds.Rows = ds.Columns = side
    ds.SamplesPerPixel, ds.PhotometricInterpretation, ds.BitsAllocated, ds.BitsStored, ds.HighBit, ds.PixelRepresentation = 1, "MONOCHROME2", 16, 16, 15, 0
    ds.PixelData = pixels.tobytes()
    ds.save_as(path, enforce_file_format=True)


def make(folder: Path, patients: int = 40, seed: int = 5) -> dict:
    """Writes <folder>/old.sqlite and <folder>/images (at least 14 patients). Returns the damage planted, so that the tests know what must be found."""
    folder, rnd = Path(folder), random.Random(seed)
    (folder / "images").mkdir(parents=True)
    db = sqlite3.connect(folder / "old.sqlite")
    db.executescript(SCHEMA)
    add = lambda table, *values: db.execute(f"INSERT INTO {table} VALUES (NULL{', ?' * len(values)})", values)
    half = lambda text: "".join(HALF_KANA.get(c, c) for c in text)
    number, exams = 0, []
    for i in range(1, patients + 1):
        (sk, sn), (nk, nn), station = SURNAMES[i % 7], NAMES[(i * 3) % 8], ("W01", "U01", "W02")[i % 3]
        pid, enc = f"P{i:04}", ENCODING[station]
        if sk[0] == "髙" and enc == "euc_jp":
            sk = "高例"  # EUC-JP had no such letter; the old staff typed the common one
        birth = dt.date(1925, 1, 1) + dt.timedelta(days=rnd.randrange(34000))
        kanji = f"{sk}　{nk}".encode(enc)
        if i == 20:  # the other code of the same letter 髙, as some machines wrote it
            kanji = b"\xfb\xfc" + kanji[2:]
        add("PAT", pid, kanji, half(f"{sn} {nn}").encode(enc), rnd.choice("12MF") if i % 10 else "9", era(birth, i % 4), station)
        for _ in range(1 + i % 2):
            number += 1
            day = dt.date(2017, 1, 10) + dt.timedelta(days=rnd.randrange(3200))
            modality, study, exam = rnd.choice(("CT", "XR", "MR", "US")), f"{UID}{number}", f"E{number:05}"
            written = f"H{day.year - 1988}.{day.month:02}.{day.day:02}" if day.year == 2019 else era(day, number % 4)
            exams.append((exam, pid, study))
            add("EXM", exam, pid, study, modality, written, rnd.randrange(18, 260) * 100)
            version = 1 if number % 3 == 0 else 2 if number % 3 == 1 else 3
            add("DOC", f"D{number:05}", exam, version, document(version, *rnd.choice(FINDINGS), enc), station)
            for k in range(3 if modality in ("CT", "MR") else 1):
                uid = f"{study}.1.{k + 1}"
                path = folder / "images" / f"{uid}.dcm"
                image(path, uid, study, modality, pid, f"MIHON^{i}={sk.replace('髙', '高')}^{nk}", 96, number * 10 + k)
                add("IMG", uid, study, path.name, path.stat().st_size)
    # Transfers and what was already requested. T0001 is halfway, with one task in each situation of the rule.
    for n, state in ((1, "1"), (2, "2"), (3, "9"), (4, "1")):
        add("TRF", f"T{n:04}", f"P{n:04}", "3E", "5W", state)
    for n, (trf, kind, ward, home, born, state) in enumerate([
            ("T0001", "bed_ready", "5W", "3E", "T", "1"), ("T0001", "handover_note", "3E", "3E", "T", "2"), ("T0001", "blood_test", "5W", "3E", "P", "1"),
            ("T0001", "ct_scan", "5W", "3E", "P", "2"), ("T0001", "xray", "3E", "3E", "P", "3"), ("T0002", "bed_ready", "5W", "3E", "T", "3"),
            ("T0003", "bed_ready", "5W", "3E", "T", "9"), ("T0004", "blood_test", "5W", "3E", "P", "1"), (None, "diet", "3E", "3E", "P", "1")], 1):
        add("ORD", f"O{n:04}", f"P{int(trf[1:]) if trf else 9:04}", trf, kind, ward, home, born, state)

    # Twenty years of damage.
    copy_row = lambda table, key, value: add(table, *db.execute(f"SELECT * FROM {table} WHERE {key} = ?", (value,)).fetchone()[1:])
    name = "見本　重複".encode("cp932")
    kana = half("ミホン").encode("cp932")
    copy_row("PAT", "PID", "P0005")                                                  # the same row twice
    add("PAT", "P0008", name, kana, "2", "S33.03.03", "W01")                         # one number, two people
    add("PAT", "P0901", *db.execute("SELECT NAMEK, NAMEN, SEX, BIRTH, STN FROM PAT WHERE PID = 'P0010'").fetchone())  # one person, two numbers
    add("PAT", "P0902", name, kana, "X", "S30.05.05", "W01")                         # a code that nobody explained
    add("PAT", "P0903", name, kana, "1", "S64.02.30", "W01")                         # a day that never existed
    add("PAT", "P0904", name, kana, "1", "S31.06.06", "U09")                         # a workstation nobody remembers
    add("PAT", "P0905", name[:-1], kana, "1", "S30.05.05", "W01")                    # text cut in the middle of a letter
    add("EXM", "E09001", "P0999", f"{UID}9001", "CT", "H30.01.15", 9000)             # an exam without a patient
    add("EXM", "E09002", "P0003", f"{UID}9002", "ZZ", "H30.01.15", 7000)             # a kind of exam with no equivalence
    add("DOC", "D09001", exams[0][0], 9, b"\x00\x01binary", "W01")                   # a format nobody can read any more
    damaged, missing = f"{exams[1][2]}.1.1", f"{exams[4][2]}.1.1"
    path = folder / "images" / f"{damaged}.dcm"
    path.write_bytes(path.read_bytes()[:-5000])                                      # a file cut short
    (folder / "images" / f"{missing}.dcm").unlink()                                  # a file that is gone
    copy_row("IMG", "SOPUID", f"{exams[7][2]}.1.1")                                  # listed twice
    forgotten = f"{UID}9100.1.1"                                                     # on the disk, not in the database
    image(folder / "images" / f"{forgotten}.dcm", forgotten, f"{UID}9100", "XR", "P0002", "MIHON^2", 96, 9100)
    db.commit()
    db.close()
    return {"damaged": damaged, "missing": missing, "forgotten": forgotten}
