# Alerts filtered by rules

[日本語](README.ja.md) · [Español](README.es.md)

> **Simulation only.** Invented monitors, people and data. Example limits, not clinical ones. Not for clinical use.

If every event sends a message, staff stop paying attention. Here monitor data is checked as it arrives, fixed rules decide who is called, and a simulated writer stands in for the AI that would write the note.

```
npm run demo      # one simulated night, eight beds; writes out/shift.json
```

Node.js 22.6 or newer. No install, no key, no network. On a busy disk the replay takes a minute or two.

| One simulated night | |
|---|---|
| Monitor messages received | 11,520 |
| Would ring without a filter (each time a sign leaves its range or a sensor comes loose) | 44 |
| Alerts raised (14 phone messages; one alert was answered from the ward board while messaging was down) | 11 |
| Critical readings without an alert | 0 of 30 |

These numbers come from the script in `src/scenarios.ts`. Another night would give others.

## How it works

```
monitor ──HL7 v2 / MLLP──▶ rules.ts ──▶ journal ──▶ phone (simulated) ──no answer──▶ next person
                          (no AI here)      │
                                            ├──▶ ward board, at once
                                            └──▶ AI writes the note behind the link
```

- **Rules** (`rules.json`, `src/rules.ts`). One critical reading rings at once. A smaller change rings if it lasts two minutes or keeps coming back. A loose sensor calls the nurse after five minutes. Until someone answers, other changes in the same bed do not call again; after the answer only the same sign stays quiet, for a limited time, and a different one that goes out of range rings.
- **AI** (`src/writer.ts`). It never decides whether to ring, whom to call or how urgent it is. Critical alerts do not wait for it. If it fails, takes over 8 seconds or uses a number it was not given, the fixed text of the rule goes out.
- **Message**. A bed and a link that asks for a sign-in. No name, no values. The patient segment of the HL7 message is never read.
- **Journal** (`src/journal.ts`). One line per fact, including what did not ring and why. After a crash the service rebuilds itself from it.
- **Outside specialist**. A doctor shares one image. The link lasts 15 minutes, works only for that person, and every attempt is recorded.

## Other commands

```
npm run live      # real time; open http://127.0.0.1:31401/board
npm run latency   # end-to-end times on your machine; writes out/latency.json
npm test          # 203 tests, one or two minutes
npm install && npm run typecheck
```

Measured on an Apple M1 Max under other load, with simulated messaging (median / 95%): critical to the phone 4.4 / 5.2 ms; with the AI stuck 4.4 / 4.7 ms; to the ward board with messaging down 15.8 / 32.5 ms.

To let Claude write the note, with your own account:

```
npm install
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
AVISOS_WRITER=claude npm run live
```

Bed, values and times then go to Anthropic (`claude-opus-5-6`, which needs 30-day data retention). This path was checked against a local stand-in, not against the real service.

## What it does not do

- It does not detect emergencies and has no clinical validation.
- It does not warn when a monitor stops sending altogether, or when a message cannot be read (it answers with an error and logs it).
- Messaging is a file on this machine. A real service must accept a repeat key; otherwise a retry could send the same message twice.
- No encryption between monitor and service, one process, no log rotation. Sign-in uses PINs made for each run.

Apache 2.0. The name and logo "Exclie" are not included.
