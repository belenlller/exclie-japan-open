# The contract

What two companies need to share to understand each other, and nothing else. It is small on purpose: three kinds of message.
It belongs to this project. It is not a national standard and carries no official approval.

## A message

```json
{ "contract": "1.0", "kind": "charge", "from": "company-d", "id": "D0001", "data": { "patient": "0010427", "...": "..." } }
```

`from` + `kind` + `id` identify a message for ever. The same one again is recognised and not written twice. The same number with
other content is set aside: it is a mistake at the source, and nobody guesses which one is right.

| Kind | Mandatory | Optional |
|---|---|---|
| `patient` | `patient`, `familyName`, `givenName`, `birthDate` | `familyKana`, `givenKana`, `sex`, `phone`, `language` (since 1.1) |
| `charge` | `patient`, `date`, `item`, `amount` (whole yen), `payer` (`patient`, `insurer`, `other`) | |
| `alert` | `place`, `level` (`critical`, `warning`, `technical`), `reason` (`out_of_range`, `sensor_off`, `device_fault`, `other`), `at` | |

Dates are `2027-01-15`. Times are `2027-01-15T09:30:00+09:00`, always in Japan time. The exact definition is `contract/1.0.json` and `contract/1.1.json`.

## Versions

- **1.x only adds, and what it adds is optional.** A company on 1.0 reads a 1.1 message, leaves out what it does not know and notes the
  name of what it left out. A test compares the two files and fails if 1.1 changed anything of 1.0.
- **2.0 would be another contract.** It is set aside, not guessed: `other_contract: the message is written in 2.0, this company reads 1.x`.
- Each company moves to a newer version when it wants. Nobody waits for the others.

## How it travels

Straight from one company to the other: `POST /messages` with two headers, `x-from` and `x-signature` (HMAC-SHA256 of the body with the
key only those two companies know).

| Answer | Meaning | What the sender does |
|---|---|---|
| 200 `stored`, `duplicate` | It is in the other system, or it already was | Goes on |
| 422 with `reason` | Set aside there, with its reason | Notes it and goes on; offers it again after a restart |
| Anything else, or silence | Not there | Keeps it and tries again, a little later each time |

`partners.json` is the agreement: address, key and what **we** decided to send to each one. It is read again when it changes.

```json
{ "company-b": { "url": "http://127.0.0.1:31802", "key": "a long random text", "send": ["patient"] } }
```

## What each company must guarantee to itself

1. Its system leaves each file in `system/out/` whole (write it with another name and rename it).
2. Its system moves what it has read from `system/in/` to `system/in/done/`. It does not delete it: that is how a message that arrives
   twice after a cut is recognised.
3. `journal.jsonl` is not edited or deleted while there is something waiting.
