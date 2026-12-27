# A move that prevents duplicates and gaps

[日本語](README.ja.md) ・ [Español](README.es.md)

A worked example of moving an old medical imaging server, database and DICOM images, to a new one. It comes from a real move the author worked on at a health institution: the platform was studied first, the images were moved with DICOM Toolkit, and the data was read with SQL and imported into PostgreSQL. This repository is a new, small version of that idea, with invented data only.

What protects the data is not the copy. It is to **study, match, rehearse and check**.

## Run it

```sh
./run.sh            # the whole story from zero, including 60 loads killed at random (about 10 minutes)
./run.sh demo 5     # the same with 5 random loads
./run.sh test       # the tests, including 50 random loads (CUTS=5 for a short run)
./run.sh help       # the steps one by one
```

It needs Python 3.12 or newer. The first run installs three libraries inside `.venv`. If PostgreSQL is installed it starts a private one in `run/`; if not, it uses SQLite. If DICOM Toolkit is installed it moves the images; if not, pynetdicom does. Everything listens on `127.0.0.1` only, ports 31511 to 31560.

## The steps

| | Step | File | What it guarantees |
|---|---|---|---|
| 1 | Survey | `survey.py`, `capacity.py` | Damaged, repeated and orphan rows, Shift_JIS and EUC-JP, era dates. Disk and time from measured speed |
| 2 | Equivalences | `rules/equivalences.toml` | A value that is not listed is set aside with its reason, never guessed |
| 3 | Rehearsal | `rehearse.py` | The whole move against a copy, with a report |
| 4 | Load | `load.py`, `images.py` | It can die at any point and continue, with nothing doubled or lost |
| 5 | Check | `check.py`, `switch.py` | Counts, sums, a fingerprint per row and per image. One difference blocks the switch. The way back is tested |
| 6 | Work in progress | `rules/transfer_cancelled.toml`, `tasks.py` | What happens to each task if a transfer is cancelled halfway. All of it or none |
| 7 | Old formats | `documents.py` | A report is never rewritten; each version keeps its reader |

### Why the load can be cut anywhere

Each row and its line in a ledger are saved in the same transaction, so a row is done if and only if it is in the ledger. A DICOM server cannot join that transaction. For images, sending is safe to repeat, and the ledger line is written only after the image has been read back from the new server and compared by content. A server that stops answering stops the load; it is never recorded as a missing image.

### Things that are easy to miss

- The same bytes can be valid Shift_JIS and valid EUC-JP with different text. The workstation decides, not a guess.
- `H31.06.10` is a real date printed by software that had not learned the new era. `S64.02.30` never existed.
- Two swapped amounts keep the count and the total right. Only a fingerprint per row finds them.
- If the old system changes halfway through, the load refuses to continue.

## What it does not do

- It does not copy changes made during the load. The old system must be read-only for the final one.
- It does not merge patients that look alike. It points them out.
- It cannot find an equivalence that a person wrote wrong. The rehearsal and its review are for that.
- Images are uncompressed. One that the old server cannot deliver, for any reason, is set aside.
- Both DICOM servers are small simulations. It has not been tried with a commercial one.
- The capacity sheet uses the speed of one machine with no network in between. Measure yours.
- It is a demonstration. It is not for clinical use.

## Licence

Apache 2.0. See `LICENSE` and `NOTICE`. The name and logo Exclie are not included in the permission.
