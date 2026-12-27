"""The move from end to end: real processes, real DICOM on 127.0.0.1, and a real kill -9."""
import os
import shutil
import sqlite3
import tempfile
import threading
import tomllib
import unittest
from pathlib import Path

import pydicom

from mudanza import images, switch, tasks
from mudanza.content import fingerprint
from mudanza.convert import RULES, Equivalences
from mudanza.make_old_server import image, make
from mudanza.nodes import Node
from mudanza.postgres import Postgres, available
from mudanza.random_cuts import random_cuts
from mudanza.records import from_new, from_old
from mudanza.site import Site
from mudanza.source import Source
from mudanza.tamper import KINDS, tampered_check
from mudanza.tasks import cancel_transfer, decide

PORTS = (31541, 31542)
EQ = Equivalences()


def setUpModule():
    global TMP, OLD, PLANTED, PG
    TMP = Path(tempfile.mkdtemp(prefix="mudanza-"))
    unittest.addModuleCleanup(shutil.rmtree, TMP)
    OLD = TMP / "old"
    PLANTED = make(OLD, 14)
    PG = Postgres(TMP / "pg", 31542 + 1).__enter__() if available() else None
    if PG:
        unittest.addModuleCleanup(PG.__exit__)


def statuses(site) -> dict:
    return site.run(lambda target, **_: {(o, line["key"]): (line["status"], line["reason"]) for (o, _), line in target.ledger().items()})


class Loaded(unittest.TestCase):
    """One finished load, shared by the tests that only look at it or put back what they change."""

    @classmethod
    def setUpClass(cls):
        cls.site = Site(TMP / "loaded", OLD, PG, "loaded", PORTS).__enter__()
        cls.addClassCleanup(cls.site.__exit__)
        done = cls.site.load()
        assert done.returncode == 0, done.stderr
        cls.report = cls.site.check()

    def test_it_matches_and_every_damage_has_its_reason(self):
        self.assertTrue(self.report["ok"], self.report["results"])
        s = statuses(self.site)
        for key, reason in {("PAT", "P0008"): "key_conflict:PID", ("PAT", "P0902"): "no_equivalence:sex", ("PAT", "P0903"): "impossible_date:BIRTH", ("PAT", "P0904"): "no_equivalence:station",
                            ("PAT", "P0905"): "unreadable_text:NAMEK", ("EXM", "E09001"): "no_parent:PID", ("EXM", "E09002"): "no_equivalence:modality", ("DOC", "D09001"): "unknown_format:VER",
                            ("IMG", PLANTED["damaged"]): "not_delivered:SOPUID", ("IMG", PLANTED["missing"]): "not_delivered:SOPUID"}.items():
            self.assertEqual(s[key], ("set_aside", reason), key)
        self.assertEqual(s[("IMG", PLANTED["forgotten"])], ("loaded", None))
        self.assertEqual(self.report["images_without_exam"] > 0, True)

    def test_loading_again_changes_nothing(self):
        self.assertEqual(self.site.load().returncode, 0)
        self.assertEqual(self.site.check()["fingerprint"], self.report["fingerprint"])

    def test_the_check_notices_each_kind_of_damage(self):
        for kind in KINDS:
            with self.subTest(kind):
                bad = tampered_check(self.site, kind)
                self.assertFalse(bad["ok"])
                failed = {x["what"] for x in bad["results"] if not x["ok"]}
                self.assertEqual("count" in failed, kind == "missing_row", failed)
                self.assertNotIn("sum", failed)  # neither the count nor the total notices two swapped fees
                self.assertIn("rows", failed)
        self.assertTrue(self.site.check()["ok"])

    def test_the_exam_reads_the_same_in_both_systems_in_every_format(self):
        def compare(source, target, **_):
            seen = set()
            for exam in target.all("studies"):
                new = from_new(target, exam)
                self.assertEqual(new, from_old(source, exam, EQ))
                seen |= {r["format"] for r in new["reports"]}
            return seen
        self.assertEqual(self.site.run(compare), {1, 2, 3})

    def test_the_old_servers_cannot_be_written(self):
        with self.assertRaises(sqlite3.OperationalError):
            Source(OLD / "old.sqlite").db.execute("DELETE FROM PAT")
        extra = TMP / "extra.dcm"
        image(extra, "2.25.99.1", "2.25.99", "CT", "P1", "A^B", 8, 1)
        for tool in (images.Pynetdicom(), *([images.Dcmtk()] if shutil.which("storescu") else [])):
            tool.send(images.Address("old", PORTS[0]), [extra])
            self.assertNotIn("2.25.99.1", images.listing(images.Address("old", PORTS[0])))

    def test_a_different_image_with_the_same_number_is_refused(self):
        new = images.Address("new", PORTS[1])
        uid = next(iter(images.listing(new)))
        path = self.site.folder / "new_images" / f"{uid}.dcm"
        before = path.read_bytes()
        ds = pydicom.dcmread(path)
        ds.PatientID = "SOMEBODY ELSE"
        ds.save_as(TMP / "other.dcm")
        images.Pynetdicom().send(new, [TMP / "other.dcm"])
        self.assertEqual(path.read_bytes(), before)

    def test_only_this_machine_can_reach_the_servers(self):
        for node in (self.site.old_node, self.site.new_node):
            self.assertEqual(node.server.server_address[0], "127.0.0.1")


class OwnSite(unittest.TestCase):
    def site(self, old=None, name=None) -> Site:
        name = name or self.id().rsplit(".", 1)[1]
        site = Site(TMP / name, old or OLD, PG, name, PORTS).__enter__()
        self.addCleanup(site.__exit__)
        return site

    def own_origin(self) -> Path:
        old = TMP / f"origin_{self.id().rsplit('.', 1)[1]}"
        shutil.copytree(OLD, old)
        return old

    def test_switch_cancel_and_way_back(self):
        site = self.site()
        self.assertRaisesRegex(switch.Refused, "does not match", site.switch)  # nothing loaded yet
        self.assertEqual(site.load().returncode, 0)
        self.assertRaisesRegex(switch.Refused, "accept", site.switch)
        self.assertRaisesRegex(switch.Refused, "accept", site.switch, "wrong")
        cancel = lambda t: site.run(lambda target, **_: cancel_transfer(target, t, site.folder))
        self.assertRaisesRegex(tasks.Refused, "still in charge", cancel, "T0001")
        self.assertRaisesRegex(switch.Refused, "not in charge", site.back)
        origin = Source(OLD / "old.sqlite").fingerprint()
        site.switch(site.check()["set_aside_code"])
        self.assertEqual(switch.active(site.folder), "new")

        after = {t["kind"]: (t["state"], t["ward"], t["review"]) for t in cancel("T0001")}
        self.assertEqual(after, {"bed_ready": ("cancelled", "5W", None), "handover_note": ("started", "3E", "transfer_cancelled"), "blood_test": ("requested", "3E", None),
                                 "ct_scan": ("started", "5W", "transfer_cancelled"), "xray": ("done", "3E", None)})
        self.assertEqual({t["kind"]: (t["state"], t["ward"], t["review"]) for t in cancel("T0001")}, after)  # twice is the same as once
        self.assertRaisesRegex(tasks.Refused, "already arrived", cancel, "T0002")
        self.assertRaisesRegex(tasks.Refused, "no such", cancel, "T0999")

        # Work born in the new system is saved before going back, also a row that was deleted.
        site.run(lambda target, **_: (target.insert("patients", {"id": "N1", "name": "新規", "kana": "", "sex": "female", "birth": "2000-01-01", "written": "{}"}),
                                      target.execute("DELETE FROM documents WHERE id = 'D00001'"), target.commit()))
        saved = site.back()
        self.assertEqual({t: len(rows) for t, rows in saved.items()}, {"patients": 1, "documents": 1, "transfers": 1, "tasks": 4})
        self.assertEqual((switch.active(site.folder), Source(OLD / "old.sqlite").fingerprint()), ("old", origin))
        self.assertEqual(os.stat(site.folder / "after_switch_1.json").st_mode & 0o777, 0o600)
        self.assertRaisesRegex(switch.Refused, "does not match", site.switch)  # not again until somebody deals with those rows

    def test_a_cancellation_with_no_rule_changes_nothing(self):
        site = self.site()
        self.assertEqual(site.load().returncode, 0)
        site.switch(site.check()["set_aside_code"])
        rules = TMP / "short.toml"
        rules.write_text('[transfer]\nrequested = "cancel"\nstarted = "ask_person"\n[before]\nrequested = "send_back"\n')
        tasks_now = lambda: site.run(lambda target, **_: target.all("tasks"))
        before = tasks_now()
        self.assertRaisesRegex(tasks.Refused, "no rule", site.run, lambda target, **_: cancel_transfer(target, "T0001", site.folder, rules))
        self.assertEqual(tasks_now(), before)

    def test_an_origin_that_changed_stops_the_load(self):
        old = self.own_origin()
        site = self.site(old)
        self.assertEqual(site.load(cut_at=60).returncode, -9)
        db = sqlite3.connect(old / "old.sqlite")
        db.execute("UPDATE TRF SET ST = '9' WHERE TRNO = 'T0001'")  # the transfer is cancelled in the old system, halfway through the move
        db.commit()
        db.close()
        stopped = site.load()
        self.assertEqual(stopped.returncode, 1)
        self.assertIn("changed since this load began", stopped.stderr)
        again = Site(TMP / "again", old, PG, "again", (31544, 31545))
        with again:
            self.assertEqual(again.load().returncode, 0)
            self.assertTrue(again.check()["ok"])
            self.assertEqual(again.run(lambda target, **_: target.all("transfers"))["T0001"]["state"], "cancelled")

    def test_a_server_that_goes_away_is_not_a_missing_image(self):
        whole = self.site(name="whole")
        steps = int(whole.load().stdout)
        want = whole.check()["fingerprint"]
        for role in ("old", "new"):
            with Site(TMP / f"gone_{role}", OLD, PG, f"gone_{role}", (31546, 31547)) as site:
                site.load(cut_at=steps - 60)  # some images are already there
                node = getattr(site, f"{role}_node")
                threading.Timer(1.2, node.stop).start()
                stopped = site.load()
                self.assertEqual(stopped.returncode, 1, stopped.stderr)
                self.assertRegex(stopped.stderr, "stopped")
                bad = [k for k, v in statuses_without_nodes(site).items() if v == "not_delivered:SOPUID"]
                self.assertLessEqual(set(bad), {PLANTED["damaged"], PLANTED["missing"]})
                setattr(site, f"{role}_node", Node(role, node.folder, node.port).start())
                self.assertEqual(site.load().returncode, 0)
                self.assertEqual(site.check()["fingerprint"], want)

    def test_two_loads_at_once(self):
        site = self.site()
        results = []
        both = [threading.Thread(target=lambda: results.append(site.load())) for _ in range(2)]
        site.where()  # the database exists before the race
        [t.start() for t in both]
        [t.join() for t in both]
        self.assertEqual(sorted(r.returncode for r in results), [0, 1])
        self.assertIn("another load is running", "".join(r.stderr for r in results))
        self.assertTrue(site.check()["ok"])


def statuses_without_nodes(site) -> dict:
    return site.run(lambda target, **_: {line["key"]: line["reason"] for line in target.ledger().values()})


class Rule(unittest.TestCase):
    def test_every_combination_of_the_new_system_has_a_rule(self):
        rules = tomllib.loads((RULES / "transfer_cancelled.toml").read_text())
        for born in EQ.map["task_born"].values():
            for state in EQ.map["task_state"].values():
                after = decide({"born": born, "state": state, "ward": "5W", "home_ward": "3E", "review": None}, rules)
                if state in ("done", "started"):
                    self.assertEqual((after["state"], after["ward"]), (state, "5W"))  # work somebody did or is doing is never moved


class Images(unittest.TestCase):
    def test_the_fingerprint_is_of_the_content_not_of_the_file(self):
        a, b = TMP / "a.dcm", TMP / "b.dcm"
        image(a, "2.25.7.1", "2.25.7", "CT", "P1", "MIHON=見本", 16, 1)
        ds = pydicom.dcmread(a)
        ds.file_meta.ImplementationVersionName = "ANOTHER"
        ds.save_as(b)
        self.assertNotEqual(a.read_bytes(), b.read_bytes())
        self.assertEqual(fingerprint(a), fingerprint(b))
        for change in (lambda d: setattr(d, "PatientID", "P2"), lambda d: setattr(d, "PixelData", b"\1" + d.PixelData[1:]), lambda d: delattr(d, "ImageComments")):
            ds = pydicom.dcmread(a)
            change(ds)
            ds.save_as(b)
            self.assertNotEqual(fingerprint(a), fingerprint(b))


class RandomCuts(unittest.TestCase):
    def test_fifty_loads_killed_at_random_end_exactly_like_one_that_was_not(self):
        r = random_cuts(TMP / "cuts", OLD, PG, times=int(os.environ.get("CUTS", "50")), base_port=31550)
        self.assertGreaterEqual(r["cuts"], r["times"] * .8)
        self.assertEqual(r["same"], r["times"], [t for t in r["trials"] if not t["same"]])
