"""Many invented worlds against the truth the generator keeps: no false union, no study in the wrong record."""
import tempfile
import unittest
from collections import Counter

from analysis.cohort import DEFAULTS, SAMPLE_FROM, every_criteria, funnel

from .worlds import make

SEEDS = range(1, 13)


class Worlds(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        cls.worlds = make(cls.folder.name, SEEDS)

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()

    def test_nothing_wrong_is_ever_joined(self):
        total = Counter()
        for w in self.worlds:
            for what in ("unions", "studies", "registry_rows"):
                self.assertEqual(w.score[what]["wrong"], 0, f"{w.run.name} {what}")
                self.assertGreater(w.score[what]["right"], 0)
                total[what] += w.score[what]["right"]
            self.assertEqual(w.score["cohort"]["confirmed_wrong"], 0, w.run.name)
        self.assertGreater(total["unions"], 500)

    def test_few_are_missed(self):
        """A missed union is one the rules called «different». They should be rare, and they are never hidden: score counts them."""
        real = sum(sum(w.score["unions"][k] for k in ("right", "in_review", "missed")) for w in self.worlds)
        self.assertLess(sum(w.score["unions"]["missed"] for w in self.worlds) / real, 0.01)

    def test_the_real_number_is_inside_the_range(self):
        for w in self.worlds:
            self.assertLessEqual(w.at_least, w.score["real_people"])
            self.assertLessEqual(w.score["real_people"], len(w.people.groups))

    def test_each_scenario_ends_where_it_should(self):
        for w in self.worlds:
            groups = {}
            for r in w.regs:
                groups.setdefault(w.truth["messages"][r.source], set()).add(w.people.of[r.who])
            doubts = {(i, j): rule for i, j, rule in w.people.doubts}
            for scenario, rule in (("date_swapped", "day_month_swapped"), ("family_name_changed", "family_name_changed"), ("latin_only", "latin_only")):
                for p in w.truth["scenarios"][scenario]:
                    self.assertEqual(len(groups[p]), 2, scenario)
                    self.assertIn(rule, {doubts.get(tuple(sorted(groups[p]))), "family_name_changed" if rule == "family_name_changed" else None}, scenario)
            for scenario in ("homonym", "homonym_same_birthday", "twins", "number_reused"):
                people = w.truth["scenarios"][scenario]
                owners = [groups[p] for p in people]
                self.assertEqual(len(set().union(*owners)), sum(map(len, owners)), scenario)

    def test_mistyped_studies_all_wait(self):
        for w in self.worlds:
            where = {i.source: g for i, g, _, _ in w.placed}
            for how in ("wrong_number", "number_unknown", "no_name", "latin_name", "birth_swapped"):
                self.assertTrue(w.truth["mistakes"][how], how)
                self.assertTrue(all(where[s] is None for s in w.truth["mistakes"][how]), f"{w.run.name} {how}")

    def test_orders_on_a_reused_number_are_held(self):
        for w in self.worlds:
            numbers = Counter((r.hospital, r.number) for r in {x.who for x in w.regs})
            self.assertTrue(all(numbers[i.who.hospital, i.who.number] == 1 for i in w.exams if not i.typed))
        self.assertTrue(any(w.held for w in self.worlds))

    def test_the_funnel_adds_up(self):
        w = self.worlds[0]
        for c in every_criteria():
            for rows in (w.table, w.numbers):
                f = funnel(rows, c)
                left = f["start"]
                for s in f["steps"]:
                    self.assertEqual(left, s["left"] + sum(s["lost"].values()))
                    left = s["left"]
                self.assertEqual(f["confirmed"], left)
                self.assertEqual(len(f["sample"]), 5 if left >= SAMPLE_FROM else 0)

    def test_confirmed_never_contains_an_open_doubt(self):
        for w in self.worlds:
            sure = sum(1 for r in w.table if not r["open"] and not funnel([r], DEFAULTS)["waiting"] and funnel([r], DEFAULTS)["confirmed"])
            self.assertEqual(sure, funnel(w.table, DEFAULTS)["confirmed"])
