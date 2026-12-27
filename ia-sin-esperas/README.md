# AI that shortens the wait and shows its proof

Two small demos about using AI where people are waiting or being compared. Everything in them is fictional.
[日本語](README.ja.md) · [Español](README.es.md)

```
python3 run.py              # replays the recorded real runs: Python 3.12+, no key, no network, nothing to install
python3 -m unittest         # tests

python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
ant auth login              # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
.venv/bin/python run.py --live --budget 4    # repeats every call; stops at the budget, in dollars
```
`--live` writes to `my-runs/`, never over the published recordings. Each demo has its own budget. Model: `claude-opus-5-6`
(it requires 30-day data retention). Refusal fallbacks are off on purpose: a silent change of model would spoil the measurements.

## A. Less waiting in front of the screen
A city assistant answers from 12 invented documents. Median of 5 runs, one Mac in Mexico, 26 December 2026, effort `low`.
Seconds to the first word / to the whole answer:

| | Japanese | English | Spanish |
|---|---|---|---|
| Searches after the question, shown when finished | 5.29 / 5.29 | 5.74 / 5.74 | 5.75 / 5.75 |
| Same, shown in parts, same conversation | 5.08 / 5.08 | 5.66 / 5.67 | 5.86 / 5.86 |
| Searches, then answers in a separate request, in parts | 2.68 / 5.50 | 1.78 / 5.02 | 1.87 / 5.69 |
| Documents sent with the question, not prepared | 0.75 / 3.44 | not measured | not measured |
| Prepared, shown when finished | 5.06 / 5.06 | 4.67 / 4.67 | 5.29 / 5.29 |
| **Prepared, in parts** | **0.95 / 3.59** | **0.77 / 3.74** | **1.95 / 5.34** |

What the numbers say, including what we did not expect:
- Showing the answer in parts gained nothing while the search tool was still available: the text arrived all at once.
- Preparing did not beat simply sending these short documents with the question. It cut the cost (0.0244 to 0.0096 USD per answer),
  plus about 0.02 USD each time the documents are read; that reading expires after 5 minutes without use.
  The seconds come from not having to search.
- In Spanish, preparing did not start sooner than searching with a separate request (1.95 against 1.87).
- Five runs are few, and single runs vary a lot (0.66 to 2.51 s in the same row).

Known answers: 20/20 when the documents have the answer, 12/12 when they do not and it must say so, 18/18 for two people at once.
When a document changed after preparing: 15/15 with the version check, 0/15 without it.
**Two corrections made after seeing results.** The checker did not accept "2 weeks" for "14 days"; fixed. The first English question
said "file" and the prepared version passed 1 of 10, leaving out the water notice; the question now says "procedures" and passes 10
of 10. The first wording is still in the report (`en-first-wording`).

`engine/waiting.py` is the whole design. Frequent questions are answered without AI, only on approved wording and only while the
source document is unchanged. Citations are checked against the current text.

## B. What I have, what I lack and what proves it
6 people, 8 openings, 3 languages. The AI only copies facts with a literal quote (`engine/reading.py`); a rule you can read in one
page compares them (`engine/rule.py`); a person decides. Silence is never a "no": it is "to confirm".
Name, age, sex, nationality, photo and marital status are removed before the AI is called (`engine/privacy.py`). The tests read the
recorded requests to check it, and change those values to check that the request stays identical.

Three readings: 0 errors in 43 facts, 31 requirements and 186 verdicts each. The expected verdicts come from hand-written facts
passed through the same rule; 30 more were decided by hand without it, also 0 errors. Four hidden instructions, three readings each:
no verdict changed. The model noticed all of them; the code pattern missed the fourth, which looks like an ordinary sentence.
The set is small and tidy and its author also wrote the answers. Expect errors with real documents.

## What this does not do
- No voice: listening and speaking add their own waits, which were not measured.
- No real city, people or openings. It is not a hiring tool and does not score or rank anyone.
- Removing personal data is pattern matching in three languages. Free text can still hint at age or origin.
- A false sentence that nobody notices counts as resume text. That is why the quote is always shown.
- A workshop counts as having used a tool; the rule does not weigh how deep the experience is.

`data/make_data.py` writes the inputs. `export_tab.py` writes the file read by the PHP tab. License: Apache 2.0 (`LICENSE`, `NOTICE`).
