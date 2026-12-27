"""Edges of the cohort question."""
import unittest

from analysis.cohort import DEFAULTS, funnel, loss
from analysis.linking import Identity
from analysis.people import facts

WHO = Identity("A", "1", (("山田", "ヤマダ", ""), ("花子", "ハナコ", "")), "1961-04-12", "female", "090")


def told(kind, code, date="", stage=""):
    return {"kind": kind, "code": code, "date": date, "stage": stage}


FULL = [told("tumour", "lung", "2024-01-10", "II"), told("treatment", "surgery", "2024-03-01"), told("ct", "CT", "2024-02-01"),
        told("ct", "CT", "2024-05-01"), told("outcome", "remission", "2025-01-01")]


class Cohort(unittest.TestCase):
    def test_a_complete_case(self):
        f = facts([WHO], FULL)
        self.assertEqual((f["ct"], f["age"], f["missing"]), ([-29, 61], "60-69", []))
        self.assertTrue(all(loss(s, f, DEFAULTS) is None for s in ("tumour", "treatment", "ct_before", "ct_after", "outcome")))

    def test_windows_include_their_last_day_and_not_day_zero(self):
        f = {"ct": [-60, 180]}
        self.assertIsNone(loss("ct_before", f, DEFAULTS))
        self.assertIsNone(loss("ct_after", f, DEFAULTS))
        f = {"ct": [-61, 0, 181]}
        self.assertEqual((loss("ct_before", f, DEFAULTS), loss("ct_after", f, DEFAULTS)), ("ct_out_of_window",) * 2)
        self.assertEqual((loss("ct_before", {"ct": [0]}, DEFAULTS), loss("ct_after", {"ct": [0]}, DEFAULTS)), ("no_ct",) * 2)

    def test_each_loss_has_its_reason(self):
        cases = {"no_tumour": ("tumour", FULL[1:]), "other_tumour": ("tumour", [told("tumour", "colon")]), "no_treatment": ("treatment", FULL[:1]),
                 "treatment_undated": ("treatment", [told("treatment", "surgery")]), "no_outcome": ("outcome", FULL[:-1])}
        for why, (step, events) in cases.items():
            self.assertEqual(loss(step, facts([WHO], events), DEFAULTS), why)

    def test_what_a_review_could_recover_is_said(self):
        now, later = facts([WHO], [e for e in FULL if e["date"] != "2024-05-01"]), facts([WHO], FULL)
        f = funnel([{"now": now, "later": later, "open": False, "case": 0}], DEFAULTS)
        self.assertEqual((f["steps"][3]["lost"], f["confirmed"], f["waiting"]), ({"waiting_review": 1}, 0, 1))

    def test_somebody_whose_identity_is_open_is_not_confirmed(self):
        f = funnel([{"now": facts([WHO], FULL), "later": None, "open": True, "case": 0}] * 2, DEFAULTS)
        self.assertEqual((f["confirmed"], f["waiting"]), (0, 1))

    def test_two_people_who_may_be_one_are_recoverable_even_if_joining_them_would_not_pass(self):
        """The treatment of her twin, earlier, moves day zero. If the review says «two people», she still counts."""
        twin = facts([WHO], FULL + [told("treatment", "surgery", "2023-06-01")])
        f = funnel([{"now": facts([WHO], FULL), "later": twin, "open": True, "case": 0}], DEFAULTS)
        self.assertIsNotNone(loss("ct_before", twin, DEFAULTS))
        self.assertEqual((f["confirmed"], f["waiting"]), (0, 1))

    def test_a_small_group_is_not_shown(self):
        row = {"now": facts([WHO], FULL), "later": None, "open": False, "case": 0}
        self.assertEqual([len(funnel([row] * n, DEFAULTS)["sample"]) for n in (1, 2, 9, 10, 11)], [0, 0, 0, 5, 5])

    def test_facts_carry_no_identity(self):
        text = str(facts([WHO], FULL))
        for secret in ("山田", "ヤマダ", "1961", "2024", "090"):
            self.assertNotIn(secret, text)
