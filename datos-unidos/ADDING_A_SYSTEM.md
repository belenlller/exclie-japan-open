# Adding a system without programming

A system is one JSON file in `mappings/`. It says where each value lives in *your* messages. `examples/clinic-d.json` is a
complete fourth system (CSV in Shift_JIS, Japanese column names and era dates).

1. Copy the example closest to yours and change the paths.
2. Take a few **invented** messages with the shape of the real ones.
3. Run `./run.sh check my-system.json my-sample.csv`. It says what is wrong and what was never found.
4. Copy the file to `mappings/` and start the receiver again.

| Key | Meaning |
|---|---|
| `system` | Short name, also the folder it reads: `inbox/<system>/` |
| `role` | `registers` creates patients. `reports` only adds facts, and each row must find its owner |
| `format`, `charset` | `hl7v2` or `csv`; `utf-8`, `iso-2022-jp`, `shift_jis`, `euc-jp`... |
| `sender` | HL7 only: the value of MSH-3 that identifies you |
| `messageId` | What makes a message unique. The same one twice is stored once |
| `hospital` | `=A` is a constant; anything else is read from the message |
| `patient` | `id` is mandatory, and at least one name (`kanji`, `kana`, `latin`) |
| `records` | `Condition` (tumour), `Procedure` (treatment) or `Outcome`; `each` repeats over an HL7 segment |

A value is a path, or a path with instructions: `{ "at": "PID-7", "date": "YYYYMMDD", "required": true }`.

- CSV: the name of the column.
- HL7: `PID-3.1` (field 3, component 1), `PID-5[1].1` (second repetition), `PID-5[8=I].1` (the repetition whose component 8 is `I`),
  `OBX(3=STAGE)-5` (the segment whose field 3 is `STAGE`).
- `date`: `YYYYMMDD`, `YYYY/MM/DD`, `YYYY-MM-DD` or `JP-ERA` (昭和36年4月12日).
- `codes`: your code → ours. `*` is «any other». Without it, an unknown code sets the message aside.
- `word`: takes the first or second word, for «山田　花子» in a single field.
- `required`: without this value, the message is set aside.

What is set aside stays in `run/journal.jsonl` with its reason and the original. Once corrected it can be sent again with the same number.
An answer `AR` means the receiver did not keep the message: the sender still has it.
The check is about this project's common format. It says nothing about HL7, FHIR or any national standard.
