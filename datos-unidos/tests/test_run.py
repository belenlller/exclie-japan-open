"""The whole thing, twice from zero, with its processes and its ports."""
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from demo.run import listening, once
from nodes.common import PORTS

ROOT = Path(__file__).resolve().parent.parent


class Run(unittest.TestCase):
    def test_two_runs_from_zero_are_identical(self):
        with tempfile.TemporaryDirectory() as folder:
            outputs, images = [], []
            for n in "12":
                run = Path(folder) / n
                once(run, 20261226)
                outputs.append([(run / f).read_bytes() for f in ("result.json", "checks.json")])
                images.append({f.name: f.read_bytes() for f in (run / "archive").glob("*.dcm")})
                self.assertEqual([p for p in PORTS.values() if listening(p)], [])
            self.assertEqual(outputs[0], outputs[1])
            self.assertEqual(images[0], images[1])
            self.check(Path(folder) / "1")

    def check(self, run):
        r = json.loads((run / "result.json").read_text())
        s = r["score"]
        self.assertEqual((s["unions"]["wrong"], s["studies"]["wrong"], s["registry_rows"]["wrong"], s["cohort"]["confirmed_wrong"]), (0, 0, 0, 0))
        self.assertEqual(r["images"], 3 * r["studies"]["total"])
        self.assertEqual(r["messages"]["duplicate"], 20)
        self.assertEqual(r["messages"]["set_aside"], {"message_id_reused": 1, "missing_patient_id": 3, "unknown_code_PR1-3.1": 1, "unreadable_date": 2})
        self.assertFalse(r["story"]["typed"]["placed"])
        self.assertTrue(r["story"]["worklist"]["placed"])
        self.assertNotEqual(r["story"]["typed"]["holder"]["name"], r["story"]["typed"]["header"]["name"])
        self.assertEqual(s["number_alone"]["worklist"]["someone_else"], 0)
        # The rows the page recalculates with carry no name, number, telephone or date.
        rows = json.dumps([r["people"], r["by_number"], r["default"]], ensure_ascii=False)
        self.assertIsNone(re.search(r"[ぁ-ヿ一-鿿]|\d{4}-\d{2}-\d{2}|090|B-2\d|0010\d", rows))
        self.assertEqual(oct((run / "journal.jsonl").stat().st_mode & 0o777), "0o600")

    def test_it_refuses_to_delete_a_folder_that_is_not_a_run(self):
        with tempfile.TemporaryDirectory() as folder:
            keep = Path(folder) / "keep.txt"
            keep.write_text("mine")
            with self.assertRaises(SystemExit):
                once(Path(folder), 1)
            self.assertTrue(keep.exists())
