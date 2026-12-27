# Adding a company without programming

A company is one JSON file that says where each value lives in *its* messages. The same file is used to read and to write.
`examples/company-e.json` is a complete one (JSON with Japanese names); `companies/` has four more (HL7 v2, CSV in Shift_JIS, JSON, CSV).

1. Copy the example closest to yours and change the paths.
2. Take a few **invented** messages with the shape of the real ones.
3. Run `./run.sh check my-company.json my-sample.csv`. It runs alone on your computer and says what is wrong.
4. Agree with each partner what is sent and why, and exchange a key. Each side adds one entry to its own `partners.json`.
5. Put `company.json`, `partners.json` and `system/` in a folder and run `./run.sh link folder/ 31802`.

| Key | Meaning |
|---|---|
| `company` | Short name: lowercase letters, digits and hyphens |
| `contract` | Version it was written for: `1.0` or `1.1` |
| `format`, `charset` | `hl7v2`, `csv` or `json`; `utf-8`, `shift_jis` or `euc-jp` |
| `sends`, `receives` | Kinds of message: `patient`, `charge`, `alert` |
| `kinds.X.is` | How to recognise that kind: `{ "区分": "患者" }` |
| `kinds.X.fixed` | Values your system wants to find and nobody sends |
| `kinds.X.id` | Where the message number is |
| `kinds.X.fields` | Where each value of the contract is |

A value is a path, or a path with instructions: `{ "at": "生年月日", "format": "JP-ERA" }`.

- CSV: the name of the column. JSON: `person.name.family`. HL7: `PID-3.1` (field 3, component 1), `PID-5[8=I].1` (the repetition whose component 8 is `I`).
- `format`: `YYYYMMDD`, `YYYY/MM/DD`, `YYYY年MM月DD日`, `JP-ERA` (昭和36年4月12日); for times add `hh:mm:ss`.
- `codes`: your code → the contract's. `*` is «any other», only for reading.
- `word`: the first or second word, for «見本　太郎» in a single field.
- `=X`: a value that is always the same, only in what you send.

After writing a message in your format, the program reads it back and compares. If a value does not fit (a character Shift_JIS lacks, a
separator), the message is set aside with its reason. A value is never changed in silence.

What is set aside stays in `journal.jsonl` with its reason and the original.
