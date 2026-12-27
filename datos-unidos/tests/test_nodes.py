"""The DICOM nodes over the network: who gets in, what they are told, and what is kept."""
import json
import tempfile
import unittest
from pathlib import Path

from pydicom import dcmread
from pydicom.dataset import Dataset
from pydicom.uid import CTImageStorage, ExplicitVRLittleEndian
from pynetdicom import evt

from analysis.linking import Identity
from analysis.read import header, studies
from nodes import archive, modality, worklist
from nodes.common import HOST, ct_slice, uid

PORT_LIST, PORT_ARCHIVE = 31722, 31723
TAKAHASHI = Identity("A", "10427", (("髙橋", "タカハシ", ""), ("花子", "ハナコ", "")), "1961-04-12", "female", "")
TANAKA = Identity("B", "900", (("田中", "タナカ", ""), ("誠", "マコト", "")), "1950-01-02", "male", "")


def order(n, who, station):
    return {"accession": f"ACC{n}", "hospital": who.hospital, "number": who.number, "station": station, "date": "20240501", "study_uid": uid("t", n)}


class Nodes(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.path = Path(self.folder.name) / "archive"
        self.path.mkdir()
        entries, _ = worklist.publish([order(1, TAKAHASHI, "CT_A1"), order(2, TANAKA, "CT_B1")], {TAKAHASHI, TANAKA})
        self.servers = [worklist.node().start_server((HOST, PORT_LIST), block=False, evt_handlers=[(evt.EVT_C_FIND, worklist.answer, [entries])]),
                        archive.node().start_server((HOST, PORT_ARCHIVE), block=False, evt_handlers=[(evt.EVT_C_STORE, archive.store, [self.path])])]

    def tearDown(self):
        for s in self.servers:
            s.shutdown()
        self.folder.cleanup()

    def test_each_scanner_sees_only_its_own_list(self):
        self.assertEqual([e["accession"] for e in modality.ask_worklist("CT_A1", PORT_LIST)], ["ACC1"])
        self.assertEqual([e["accession"] for e in modality.ask_worklist("CT_B1", PORT_LIST)], ["ACC2"])

    def test_the_three_writings_arrive_whole(self):
        """From the registration to the header of the image without a keyboard, even 髙, which the usual Japanese charset lacks."""
        exams = modality.ask_worklist("CT_A1", PORT_LIST)
        self.assertEqual(exams[0]["name"], "TAKAHASHI^HANAKO=髙橋^花子=タカハシ^ハナコ")
        self.assertEqual(modality.send("CT_A1", PORT_ARCHIVE, exams), 3)
        found = studies(self.path)
        self.assertEqual(len(found), 1)
        who = found[0].who
        self.assertEqual((who.hospital, who.number, who.birth, who.sex), ("A", "10427", "1961-04-12", "female"))
        self.assertEqual(who.parts()["family"], {"kanji": "髙橋", "kana": "タカハシ", "latin": "TAKAHASHI"})

    def test_strangers_are_rejected(self):
        with self.assertRaises(modality.Refused):
            modality.ask_worklist("INTRUDER", PORT_LIST)
        with self.assertRaises(modality.Refused):
            modality.send("INTRUDER", PORT_ARCHIVE, [])

    def test_sending_twice_keeps_the_first(self):
        exam = modality.ask_worklist("CT_A1", PORT_LIST)
        modality.send("CT_A1", PORT_ARCHIVE, exam)
        self.assertEqual(modality.send("CT_A1", PORT_ARCHIVE, [exam[0] | {"number": "99999"}]), 3)
        self.assertEqual(len(list(self.path.glob("*"))), 3)
        self.assertEqual(studies(self.path)[0].who.number, "10427")

    def test_a_uid_cannot_name_another_folder(self):
        ds = ct_slice(modality.ask_worklist("CT_A1", PORT_LIST)[0], uid("x"), 1)
        ds.file_meta = Dataset()
        ds.file_meta.TransferSyntaxUID = ExplicitVRLittleEndian

        class Event:
            dataset, file_meta = ds, ds.file_meta
            request = type("R", (), {"AffectedSOPInstanceUID": "../outside"})
            assoc = type("S", (), {"requestor": type("Q", (), {"ae_title": "CT_A1"})})
        ds.SOPInstanceUID = "../outside"
        self.assertEqual(archive.store(Event, self.path), 0xA900)
        self.assertFalse((self.path.parent / "outside.dcm").exists())

    def test_the_hospital_comes_from_the_network_and_not_from_the_header(self):
        exam = modality.ask_worklist("CT_A1", PORT_LIST)
        modality.send("CT_B1", PORT_ARCHIVE, exam)
        self.assertEqual(studies(self.path)[0].who.hospital, "B")

    def test_a_study_with_two_patients_inside_waits(self):
        exam = modality.ask_worklist("CT_A1", PORT_LIST)[0]
        modality.send("CT_A1", PORT_ARCHIVE, [exam])
        file = sorted(self.path.glob("*.dcm"))[0]
        ds = dcmread(file)
        ds.PatientID = "555"
        ds.save_as(file)
        self.assertEqual(studies(self.path)[0].rule, "mixed_headers")


class Orders(unittest.TestCase):
    def test_an_order_for_a_number_with_two_owners_is_held(self):
        second = Identity("A", "10427", TANAKA.name, "1950-01-02", "male", "")
        entries, held = worklist.publish([order(1, TAKAHASHI, "CT_A1"), order(2, TANAKA, "CT_B1")], {TAKAHASHI, second, TANAKA})
        self.assertEqual(([e.AccessionNumber for e in entries], held), (["ACC2"], ["ACC1"]))
