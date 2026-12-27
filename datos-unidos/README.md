# How many patients do I really have?

[日本語](README.ja.md) · [Español](README.es.md)

A technician types a patient number with two digits swapped, and the exam lands in somebody else's record. This demonstration
shows the way out: with a worklist the scanner *receives* the patient's data and nobody types it; what was already typed wrong is
found and shown to a person, and nothing in doubt is joined by itself. Only then is it worth counting patients.

Everything here is invented: two hospitals, their patients, their systems.

    ./run.sh          # from zero to run/result.json
    ./run.sh live     # the same, slowly, with the pages open at http://127.0.0.1:31714
    ./run.sh test     # all the tests

Needs Node 22.6+, Python 3.12+ and PHP 8.4+. The first run creates `.venv/` here with two Python packages. Nothing listens
outside `127.0.0.1` (ports 31710 to 31714).

## What happens

| | Where | What it does |
|---|---|---|
| 1 | `demo/generate.py` | Invents the hospitals. Keeps the truth apart, in `truth.json` |
| 2 | `receiver/` (Node.js, TypeScript, no dependencies) | HL7 v2 over MLLP and CSV files in; one common format, based on FHIR R4 resources, out. Live feed of what arrives |
| 3 | `nodes/` (Python) | Worklist, image archive and two CT scanners, separate processes that talk DICOM |
| 4 | `analysis/` (Python) | Reads the headers, decides who is who, builds each timeline, answers the cohort question |
| 5 | `web/` (PHP) | Two views: the wrong number, and the funnel, which recalculates when the criteria change |
| 6 | `demo/score.py` | Compares the result with the truth. Nothing in `analysis/` reads the truth |

## Who is who: three answers

**Same** only if the name (kanji or kana), the birth date and an anchor (same telephone, or same number in the same hospital)
agree and nothing contradicts them. **Different** if they clearly are. **For review** in every other case: day and month swapped,
a name only in Latin letters, 優子 and 裕子, a changed surname, homonyms born the same day. Each decision carries its rule;
they are all in one function, `decide` in `analysis/linking.py`.

The patient number alone never decides. It only says which registration to compare with.

## Measured

Recorded run (seed 20261226), 495 messages stored, 20 repeated, 7 set aside with their reason, 843 images in 281 studies:

- 277 patient numbers are between 197 and 227 people; there are 201.
- 53 unions made, 0 wrong; 26 more wait for a person.
- 260 exams filed, 0 in the wrong record; 21 wait. Typed by hand, 11 of 152 carried another patient's number; through the worklist, 0 of 129.
- Main question (lung, CT within 60 days before and 180 after, known outcome): 10 confirmed, all right, and 7 that a review could
  recover. The truth is 23: the other 6 depend on messages set aside (5) or on an exam whose order was held back (1).

Over 30 other invented worlds: 1,692 unions made, 0 wrong; 670 left for review and 8 missed (called «different» when they were the
same person). The proportion of errors was chosen for the demonstration. It does not describe any real hospital.

Two runs from zero give the same bytes. `python -m tests.mutations` removes each protection, one by one, and checks that a test fails.

## Add your own system without programming

Write one file and test it with a sample of your messages: [ADDING_A_SYSTEM.md](ADDING_A_SYSTEM.md).

    ./run.sh check my-system.json my-sample.hl7

## What it does NOT do

- It is not for clinical use, and it has not been tested with real patients or with real equipment.
- It does not claim conformance with HL7, FHIR, DICOM or any national standard. The FHIR resources were not run through an official validator.
- If a technician picks another patient *whole* (number, name and birth date), on the worklist or elsewhere, no rule notices. The worklist reduces typing mistakes; it does not prevent a wrong choice, and it does not check that the person in the room is the person on the list. Identity must be confirmed before the exam.
- Two people with the same name, birth date and telephone would be joined.
- There is no screen to resolve what waits for review, only the list and its reasons.
- Rows without names can still be recognised in small groups. The page shows no sample when fewer than ten patients are confirmed; a real release needs a proper privacy review.
- All pairs are compared: fine for hundreds of patients, not for millions.
- Not simulated: MPPS and storage commitment. The images are synthetic shapes. The AE titles are checked, but there is no TLS or user login.

Apache License 2.0. See `NOTICE`.
