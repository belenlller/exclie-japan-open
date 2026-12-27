# Everyone connected

[日本語](README.ja.md) · [Español](README.es.md)

> **Simulation only.** Companies, patients, charges and alerts are invented. Not for clinical use.

A reception desk speaks HL7. Billing exports CSV in Shift_JIS with era dates. The monitors speak JSON. Usually, joining them means that
one system sits in the middle and everybody depends on it. Here each company keeps its system and adds **one file** that says where each
value is. There is no central server: each one runs a small program next to its system, and talks straight to its partners.

```
./run.sh          # the whole day, for real: companies on, off, frozen, killed at random
./run.sh page     # the page: http://127.0.0.1:31860
./run.sh check examples/company-e.json examples/company-e-sample.json
```

It needs Node.js 22.6 or newer, and PHP 8.4 or newer for the page. Nothing is installed.

| What was measured (recorded run, one computer) | |
|---|---|
| A day with 5 companies: deliveries, lost, repeated | 33, 0, 0 |
| The same day, switching off each of the five in turn | 0 lost, 0 repeated in all five |
| With billing off, deliveries among the others | 8 |
| Programs killed at random (`kill -9`) while sending | 240 times in 60 rounds |
| Deliveries due in those rounds, lost, repeated | 11,460, 0, 0 |
| Messages sent again after a cut and recognised | 56 |

A message for three companies counts as three deliveries. The figures come from `recorded/recording.json`.

## How it works

- **One file per company** (`companies/*.json`, `link/company.ts`): the same file reads and writes. What is written is read back and compared.
- **A small contract** (`contract/`, [CONTRACT.md](CONTRACT.md)): patients, charges and alerts. 1.0 and 1.1 live together; 2.0 is set aside with an explanation.
- **The link** (`link/link.ts`): one queue per partner. One that is off, or does not answer, only delays itself.
- **Nothing lost, nothing twice**: each message is on disk before it is sent, is sent until the other side answers, and is recognised if it arrives again.
- **A bad message** is set aside with its reason. The ones after it go on.
- **The check** (`link/check.ts`, [ADDING_A_COMPANY.md](ADDING_A_COMPANY.md)): each company runs it alone, with invented data.

## Tests

```
./run.sh test          # 22 tests of the link, and every state of the page in three languages
./run.sh protections   # removes 35 protections from the code, one by one, and demands that a test notices
```

## What it does not do

- **No encryption**, neither on the way nor in the files. Messages are signed; answers are not. It only listens on `127.0.0.1`.
- It was not tried with a real network, a power cut or a damaged disk. Each company was a program on the same computer.
- It assumes that all companies use the same patient number. Joining patients with different numbers is another problem.
- It does not cancel or correct charges. Alerts show that a message arrives; they do not replace the alarm of the monitor.
- The journal grows without limit and keeps the data it carried. A new partner also receives the earlier messages of the kinds agreed.
- A CSV value that begins with `=` is delivered as it is: a spreadsheet could take it for a formula.
- The format belongs to this project. It is not a national standard. Japan’s government is developing a public service to share clinical documents and
  data; this could complement it where that service does not reach, and nobody has checked that they work together.

With real data it would also need the consent the law asks for, contracts between the parties and a security review.
There is no licence cost. Putting it to work does take hours of each company's staff.

Apache 2.0. The name and logo «Exclie» are not included.
