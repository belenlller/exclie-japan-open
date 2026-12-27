import tempfile
import unittest
from pathlib import Path

from mudanza import capacity, documents
from mudanza.convert import Equivalences, SetAside, convert, fingerprint, from_json, rebuild, to_json

EQ = Equivalences()
PATIENT = {"PID": "P1", "NAMEK": "見本　花子".encode("cp932"), "NAMEN": "ﾐﾎﾝ".encode("cp932"), "SEX": "2", "BIRTH": "S45.3.12", "STN": "W01"}


class Dates(unittest.TestCase):
    def test_era_dates_and_their_edges(self):
        for old, new in {"S45.3.12": "1970-03-12", "S64.01.07": "1989-01-07", "H01.01.08": "1989-01-08", "H1.1.8": "1989-01-08", "平成元年1月8日": "1989-01-08",
                         "H31.04.30": "2019-04-30", "R01.05.01": "2019-05-01", "令和元年5月1日": "2019-05-01", "T15.12.24": "1926-12-24", "S1.12.25": "1926-12-25",
                         "M45.07.29": "1912-07-29", "T1.7.30": "1912-07-30", "H31.06.10": "2019-06-10", "19700312": "1970-03-12", "1970/03/12": "1970-03-12",
                         "R06.02.29": "2024-02-29"}.items():
            self.assertEqual(EQ.date(old, "BIRTH"), new, old)

    def test_days_that_never_existed_are_set_aside_not_corrected(self):
        for old in ("S64.02.30", "S64.01.08", "H01.01.07", "R01.04.30", "H32.01.01", "R05.02.29", "S45.13.01", "X10.01.01", "S0.1.1", "S00.12.31", "", None, "S45", "1970-3", "S45.3.12 ?", "４５.3.12"):
            with self.assertRaises(SetAside, msg=str(old)) as e:
                EQ.date(old, "BIRTH")
            self.assertEqual(e.exception.reason, "impossible_date")


class Rows(unittest.TestCase):
    def test_a_row_can_be_written_back_byte_by_byte(self):
        for changes in ({}, {"NAMEK": "架空　春子".encode("euc_jp"), "NAMEN": "ｶｸｳ".encode("euc_jp"), "STN": "U01"}, {"NAMEK": b"\xfb\xfc\x97\xe1"}, {"NAMEK": b"\xee\xe0\x97\xe1"}):
            old = PATIENT | changes
            new = convert("PAT", old, EQ)
            self.assertEqual(fingerprint(rebuild("PAT", new, EQ)), fingerprint(old))
        self.assertEqual(new["name"], "髙例")

    def test_the_same_bytes_say_different_things_and_the_station_decides(self):
        raw = "架空　春子".encode("euc_jp")
        self.assertNotEqual(raw.decode("cp932"), raw.decode("euc_jp"))
        self.assertEqual(convert("PAT", PATIENT | {"NAMEK": raw, "NAMEN": raw, "STN": "U01"}, EQ)["name"], "架空　春子")

    def test_what_has_no_equivalence_is_set_aside_with_its_reason(self):
        for changes, reason in (({"SEX": "X"}, "no_equivalence"), ({"SEX": None}, "no_equivalence"), ({"STN": "U09"}, "no_equivalence"), ({"NAMEK": PATIENT["NAMEK"][:-1]}, "unreadable_text"),
                                ({"NAMEK": None}, "unreadable_text"), ({"NAMEK": b"a\0b"}, "unreadable_text"), ({"PID": None}, "empty_field")):
            with self.assertRaises(SetAside) as e:
                convert("PAT", PATIENT | changes, EQ)
            self.assertEqual(e.exception.reason, reason)
        exam = {"EXNO": "E1", "PID": "P1", "SUID": "1.2", "MOD": "CT", "EXDATE": "H30.1.1", "FEE": 1}
        for changes, reason in (({"FEE": None}, "impossible_amount"), ({"FEE": 1.5}, "impossible_amount"), ({"MOD": "ZZ"}, "no_equivalence")):
            with self.assertRaises(SetAside) as e:
                convert("EXM", exam | changes, EQ)
            self.assertEqual(e.exception.reason, reason)

    def test_json_keeps_bytes(self):
        self.assertEqual(from_json(to_json(PATIENT)), PATIENT)


class Documents(unittest.TestCase):
    def test_every_old_format_is_still_read(self):
        want = {"finding": "明らかな異常所見なし。", "impression": "異常なし"}
        xml = '<?xml version="1.0" encoding="Shift_JIS"?><report><shoken>明らかな異常所見なし。</shoken><shindan>異常なし</shindan></report>'
        for encoding in ("cp932", "euc_jp"):
            self.assertEqual(documents.read(1, "所見:明らかな異常所見なし。\r\n診断:異常なし\r\n".encode(encoding), encoding), want)
        self.assertEqual(documents.read(2, xml.encode("cp932"), "euc_jp"), want)  # it declares its own encoding
        self.assertEqual(documents.read(3, to_json(want).encode(), "cp932"), want)

    def test_unreadable_documents_say_so(self):
        for version, body in ((9, b""), (1, b"nothing"), (1, b"\x81"), (2, b"<report/>"), (2, b'<?xml version="1.0" encoding="nope"?><a/>'),
                              (2, b'<?xml version="1.0" encoding="utf-8"?><!DOCTYPE a [<!ENTITY x "y">]><report/>'), (3, b"[]"), (3, b"{")):
            with self.assertRaises(documents.Unreadable):
                documents.read(version, body, "cp932")


class Capacity(unittest.TestCase):
    def test_the_sheet_is_plain_arithmetic(self):
        a = {"years": 1, "years_of_history": 10, "yearly_growth": 0, "copies": 2, "free_share": .5, "hours_per_night": 5}
        s = capacity.sheet(3600, 10, 4000, {"seconds_per_image": 1, "seconds_per_mb": 1}, a)
        self.assertEqual(s, {"today_gb": 40, "after_years_gb": 44, "disk_to_buy_gb": 176, "copy_hours": 11, "nights": 3})
