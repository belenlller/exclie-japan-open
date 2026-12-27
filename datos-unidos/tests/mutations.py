"""Removes each protection, one at a time and in a copy, and demands that its test fails. A test that still passes proves nothing.

  python -m tests.mutations
"""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LINK, COHORT, NODES, WORLDS = (f"tests.test_{n}" for n in ("linking", "cohort", "nodes", "worlds"))
NODE = "node"

# what is removed · file · text · replacement · the test that must notice
MUTATIONS = [
    ("the anchor (telephone or number)", "analysis/linking.py", 'if anchor else (REVIEW, "no_anchor")', 'if True else (REVIEW, "no_anchor")', f"{LINK}.Rules.test_homonyms_with_the_same_birthday_wait"),
    ("the birth date of homonyms", "analysis/linking.py", 'if birth == "different":', "if False:", f"{LINK}.Rules.test_homonyms"),
    ("day and month swapped", "analysis/linking.py", 'if birth == "swapped":', "if False:", f"{LINK}.Rules.test_day_and_month_swapped"),
    ("one wrong digit in the birth date", "analysis/linking.py", 'if birth == "one_digit":', "if False:", f"{LINK}.Rules.test_doubts_about_the_birth_date"),
    ("the sex", "analysis/linking.py", "if sex_differs:", "if False:", f"{LINK}.Rules.test_other_doubts"),
    ("Latin letters are weak proof", "analysis/linking.py", 'if "latin_only" in (family, given):', "if False:", f"{LINK}.Rules.test_twins_that_look_the_same_in_latin_letters"),
    ("the given name of twins", "analysis/linking.py", "if family in SAME_NAME and given in SAME_NAME:", "if family in SAME_NAME:", f"{LINK}.Rules.test_twins"),
    ("a number can have two owners", "analysis/linking.py", '        return DIFFERENT, "number_reused"', '        return SAME, "number_reused"', f"{LINK}.Rules.test_number_given_to_somebody_else"),
    ("chains with a contradiction", "analysis/linking.py", "if any(contradict(a, b) for a, b in combinations(chain, 2)):", "if False:", f"{LINK}.Rules.test_a_chain_with_a_contradiction_joins_nobody"),
    ("the header is compared with the owner of the number", "analysis/linking.py", "verdicts = [(*decide(item, h), people.of[h]) for h in holders]", 'verdicts = [(SAME, "", people.of[h]) for h in holders]', f"{LINK}.Attaching.test_wrong_number_never_lands_on_the_other_patient"),
    ("the same, over whole worlds", "analysis/linking.py", "verdicts = [(*decide(item, h), people.of[h]) for h in holders]", 'verdicts = [(SAME, "", people.of[h]) for h in holders]', f"{WORLDS}.Worlds.test_nothing_wrong_is_ever_joined"),
    ("nobody in doubt is confirmed", "analysis/cohort.py", 'if not r["open"]]', "]", f"{COHORT}.Cohort.test_somebody_whose_identity_is_open_is_not_confirmed"),
    ("a review can end either way", "analysis/cohort.py", "for f in (r[\"now\"], r[\"later\"])", "for f in (r[\"later\"] or r[\"now\"],)", f"{COHORT}.Cohort.test_two_people_who_may_be_one_are_recoverable_even_if_joining_them_would_not_pass"),
    ("a small group is not shown", "analysis/cohort.py", "if len(confirmed) >= SAMPLE_FROM else []", "", f"{COHORT}.Cohort.test_a_small_group_is_not_shown"),
    ("day zero counts for neither side", "analysis/cohort.py", "if d < 0]", "if d <= 0]", f"{COHORT}.Cohort.test_windows_include_their_last_day_and_not_day_zero"),
    ("the worklist knows its scanners", "nodes/worklist.py", "True, list(MODALITIES)", "True, []", f"{NODES}.Nodes.test_strangers_are_rejected"),
    ("the archive knows its scanners", "nodes/archive.py", "True, list(MODALITIES)", "True, []", f"{NODES}.Nodes.test_strangers_are_rejected"),
    ("each scanner sees only its own list", "nodes/worklist.py", "ScheduledStationAETitle == event.assoc.requestor.ae_title.strip()", "ScheduledStationAETitle", f"{NODES}.Nodes.test_each_scanner_sees_only_its_own_list"),
    ("an order with two owners is held", "nodes/worklist.py", "if len(owners) == 1:", "if owners:", f"{NODES}.Orders"),
    ("an image already stored is not replaced", "nodes/archive.py", "if target.exists():", "if False:", f"{NODES}.Nodes.test_sending_twice_keeps_the_first"),
    ("the shape of a UID", "nodes/archive.py", "not UID_SHAPE.fullmatch(str(ds.get(\"SOPInstanceUID\", \"\"))) or", "", f"{NODES}.Nodes.test_a_uid_cannot_name_another_folder"),
    ("UTF-8 for characters the usual charset lacks", "nodes/common.py", '        text.encode("iso2022_jp")\n', "", f"{NODES}.Nodes.test_the_three_writings_arrive_whole"),
    ("mixed headers in one study", "analysis/read.py", '"mixed_headers" if len(people) > 1 else ""', '""', f"{NODES}.Nodes.test_a_study_with_two_patients_inside_waits"),
    ("a repeated message", "receiver/journal.ts", "if (known === hash)", "if (false)", NODE),
    ("a message number used again", "receiver/journal.ts", "else if (known !== undefined)", "else if (false)", NODE),
    ("half a line after a power cut", "receiver/journal.ts", "if (whole < bytes.length) truncateSync(file, whole);", "", NODE),
    ("the patient number is mandatory", "receiver/mapping.ts", "if (!patientId) throw", "if (false) throw", NODE),
    ("a name is mandatory", "receiver/mapping.ts", "if (name.length === 0) throw", "if (false) throw", NODE),
    ("an unknown code is not guessed", "receiver/mapping.ts", "if (c === undefined) throw", "if (false) throw", NODE),
    ("a date that does not exist", "receiver/mapping.ts", "if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== iso) throw", "if (false) throw", NODE),
    ("the last day of an era", "receiver/mapping.ts", "if (era && (iso < era[0] || iso > era[1])) throw", "if (false) throw", NODE),
    ("the live feed only answers to this machine's name", "receiver/server.ts", "].includes(req.headers.host ?? '')", "].includes(req.headers.host ?? '') && false", NODE),
    ("the live feed carries no patient", "receiver/server.ts", "resources: (entry.resources ?? []).map((r) => r.resourceType)", "resources: entry.resources", NODE),
]


def run(folder, test):
    command = ["node", "--disable-warning=ExperimentalWarning", "--experimental-strip-types", "--test", "--test-force-exit", "tests/receiver.test.ts"] if test == NODE \
        else [sys.executable, "-B", "-W", "ignore", "-m", "unittest", test]
    return subprocess.run(command, cwd=folder, capture_output=True, timeout=300).returncode


def main():
    survivors = 0
    with tempfile.TemporaryDirectory() as folder:
        copy = Path(folder) / "copy"
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns(".git", ".venv", "node_modules", "run", "__pycache__", "capturas"))
        for test in sorted({m[4] for m in MUTATIONS}):
            if run(copy, test) != 0:
                raise SystemExit(f"{test} fails before removing anything")
        for what, file, old, new, test in MUTATIONS:
            path = copy / file
            original = path.read_text()
            if original.count(old) != 1:
                raise SystemExit(f"{file}: expected exactly one «{old}»")
            path.write_text(original.replace(old, new))
            noticed = run(copy, test) != 0
            path.write_text(original)
            survivors += not noticed
            print(f"{'ok  ' if noticed else 'FAIL'} without: {what}", flush=True)
    print(f"\n{len(MUTATIONS) - survivors} of {len(MUTATIONS)} protections are watched by a test")
    return survivors


if __name__ == "__main__":
    sys.exit(main())
