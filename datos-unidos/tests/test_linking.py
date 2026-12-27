"""The rules, one by one: who may be joined, who may not, and who waits for a person."""
import unittest

from analysis.linking import DIFFERENT, REVIEW, SAME, Identity, attach, decide, unite
from analysis.names import compare_part, latin, romaji

A = {"hospital": "A", "number": "1", "kanji": ("山田", "花子"), "kana": ("ヤマダ", "ハナコ"), "latin": ("", ""), "birth": "1961-04-12",
     "sex": "female", "phone": "090-0000-0001"}


def who(**change):
    d = A | change
    return Identity(d["hospital"], d["number"], tuple(zip(d["kanji"], d["kana"], d["latin"])), d["birth"], d["sex"], d["phone"])


def other(**change):
    """The same person as the other hospital wrote her down, unless `change` says otherwise."""
    return who(**{"hospital": "B", "number": "900", "phone": "+81 90 0000 0001"} | change)


class Rules(unittest.TestCase):
    def check(self, a, b, decision, rule):
        self.assertEqual(decide(a, b), (decision, rule))
        self.assertEqual(decide(b, a), (decision, rule), "the order must not matter")

    def test_same_person(self):
        self.check(who(), other(), SAME, "name_birth_anchor")
        self.check(who(kanji=("髙橋", "花子"), kana=("タカハシ", "ハナコ")), other(kanji=("高橋", "花子"), kana=("たかはし", "はなこ")), SAME, "name_birth_anchor")
        self.check(who(), other(kanji=("", ""), kana=("ﾔﾏﾀﾞ", "ﾊﾅｺ")), SAME, "name_birth_anchor")

    def test_homonyms(self):
        self.check(who(), other(birth="1975-09-30", phone="090-0000-0002"), DIFFERENT, "other_birth_date")

    def test_homonyms_with_the_same_birthday_wait(self):
        self.check(who(), other(phone="090-0000-0002"), REVIEW, "no_anchor")
        self.check(who(phone=""), other(phone=""), REVIEW, "no_anchor")

    def test_twins(self):
        self.check(who(), other(kanji=("山田", "美咲"), kana=("ヤマダ", "ミサキ")), DIFFERENT, "another_person")
        self.check(who(kanji=("山田", "遥"), kana=("ヤマダ", "ハルカ")), other(kanji=("山田", "春菜"), kana=("ヤマダ", "ハルナ")), REVIEW, "name_almost_equal")

    def test_twins_that_look_the_same_in_latin_letters(self):
        yuki = who(kanji=("山田", "由紀"), kana=("ヤマダ", "ユキ"))
        self.check(yuki, other(kanji=("", ""), kana=("", ""), latin=("YAMADA", "YUKI")), REVIEW, "latin_only")     # it may be her sister ユウキ
        self.check(yuki, other(kanji=("山田", "優希"), kana=("ヤマダ", "ユウキ")), REVIEW, "name_almost_equal")

    def test_same_sound_other_characters(self):
        self.check(who(kanji=("山田", "優子"), kana=("ヤマダ", "ユウコ")), other(kanji=("山田", "裕子"), kana=("ヤマダ", "ユウコ")), REVIEW, "name_almost_equal")

    def test_day_and_month_swapped(self):
        self.check(who(), other(birth="1961-12-04"), REVIEW, "day_month_swapped")

    def test_doubts_about_the_birth_date(self):
        self.check(who(), other(birth="1961-04-13"), REVIEW, "birth_one_digit")
        self.check(who(), other(birth=""), REVIEW, "birth_date_missing")
        self.check(who(), other(birth="1980-01-01"), REVIEW, "other_birth_same_anchor")

    def test_other_doubts(self):
        self.check(who(), other(sex="male"), REVIEW, "sex_differs")
        self.check(who(), other(kanji=("星野", "花子"), kana=("ホシノ", "ハナコ")), REVIEW, "family_name_changed")
        self.check(who(), other(kanji=("花子", "山田"), kana=("ハナコ", "ヤマダ")), REVIEW, "name_order")

    def test_number_given_to_somebody_else(self):
        new = who(kanji=("鈴木", "一郎"), kana=("スズキ", "イチロウ"), birth="1950-02-03", sex="male", phone="090-0000-0077")
        self.check(who(), new, DIFFERENT, "number_reused")
        self.assertEqual(len(unite([who(), new]).groups), 2)

    def test_same_number_in_different_hospitals_proves_nothing(self):
        self.check(who(phone=""), other(number="1", phone=""), REVIEW, "no_anchor")

    def test_a_chain_with_a_contradiction_joins_nobody(self):
        # 1 = 2 by telephone and 2 = 3 by number, but 1 and 3 disagree on the sex.
        one, two, three = who(), other(sex=""), other(sex="male", phone="")
        self.assertEqual([decide(one, two)[0], decide(two, three)[0], decide(one, three)[0]], [SAME, SAME, REVIEW])
        people = unite([one, two, three])
        self.assertEqual(len(people.groups), 3)
        self.assertEqual({rule for _, _, rule in people.doubts}, {"chain_contradiction"})


class Attaching(unittest.TestCase):
    def setUp(self):
        self.hanako = who(number="10427")
        self.stranger = who(number="10472", kanji=("田中", "誠"), kana=("タナカ", "マコト"), birth="1950-01-02", sex="male", phone="090-0000-0002")
        self.people = unite([self.hanako, self.stranger])

    def test_right_number(self):
        self.assertEqual(attach(who(number="10427", phone=""), self.people), (self.people.of[self.hanako], "name_birth_anchor", []))

    def test_wrong_number_never_lands_on_the_other_patient(self):
        self.assertEqual(attach(who(number="10472", phone=""), self.people), (None, "number_of_someone_else", [self.people.of[self.hanako]]))

    def test_number_of_nobody_and_number_without_name(self):
        self.assertEqual(attach(who(number="99999", phone=""), self.people)[:2], (None, "number_unknown"))
        self.assertEqual(attach(who(number="10427", kanji=("", ""), kana=("", "")), self.people)[:2], (None, "name_missing"))

    def test_known_limit_a_header_that_is_entirely_somebody_else(self):
        """If the technician picks another patient whole, number, name and birth date, nothing here can tell. The README says so."""
        self.assertEqual(attach(self.stranger, self.people)[0], self.people.of[self.stranger])


class Names(unittest.TestCase):
    def test_spellings(self):
        for a, b in (("OHNO", "オオノ"), ("ITOH", "イトウ"), ("SYOTA", "ショウタ"), ("TUTUMI", "ツツミ"), ("HOMMA", "ホンマ"), ("IPPEI", "イッペイ")):
            self.assertEqual(latin(a), latin(romaji(b)), a)

    def test_nothing_to_compare(self):
        self.assertEqual(compare_part({"kanji": "花", "kana": "", "latin": ""}, {"kanji": "", "kana": "ハナ", "latin": ""}), "unknown")
