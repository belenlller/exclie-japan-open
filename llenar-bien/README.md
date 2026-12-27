# Helping to get it right the first time

[日本語](README.ja.md) · [Español](README.es.md)

> **Demonstration only.** Invented patients and staff. Not for clinical use. It has not been tried with people in a study.

The same data entry on two screens: a blank form, and one that already shows what the system knows and helps with the rest. A technician records an exam; a doctor closes a note. You try both and see your own time, keystrokes, blanks and mistakes. Nothing is saved or sent.

```
npm run page      # then open http://127.0.0.1:31660
```

Node.js 22 or newer and PHP 8.4 or newer. Nothing to install.

## What the new screen does

1. What is known is already there, and it is **confirmed**. Known and confirmed look different.
2. Progress tells the truth. It does not start at zero if there is data already, and it does if there is none (there is a switch to try that).
3. Easy things first.
4. It says what is missing, and the list empties itself.
5. An unusual value is questioned at once. The person decides.
6. A short pause to read the birth date, right before entering what nobody else knows.
7. “Not known” and “not examined” are answers.
8. On closing, it says what is now ready for the next person.
9. You are compared only with your own mark, mistakes before time, and it can be switched off. No ranking, and no clock in sight.

The second view, *Everybody wins*, is an **untested proposal** for an incentive: four invented people, five rules, and what goes wrong when each rule is taken away.

## Measured with a script, not with people

`npm run measure` fills in both screens with four invented cases and writes `run/measure.json`.

| | Blank form | New screen |
|---|---|---|
| Planted mistakes that get through without a word | 11 of 14 | 4 of 14 |
| Characters to type (English; one exam and one note) | 158 | 64 |
| Items typed although the system already had them | 10 | 0 |
| Items left blank because there is no such answer | 2 | 0 |
| Choices and confirmations | 4 | 11 |

We chose the mistakes and we also made the blank form, so another list would give another result. Two of the four that get through the new screen **cannot happen** in the blank form: they come from confirming an outdated item without reading it. The identity pause only works if the person reads the wristband; the script always does.

## How it is made

| Where | What |
|---|---|
| `web/public/app/core.js` | The two screens without any page: what they ask, know, doubt and let through. No dependencies |
| `web/public/app/ui.js` | The page around it. Keyboard, screen reader, reduced motion, telephone |
| `web/Rewards.php` | The incentive example, as plain arithmetic |
| `web/body.php`, `web/lang/` | The page and its texts in three languages |
| `measure/run.js` | The script that measures |
| `ESTUDIO.md` | Draft protocol for a study with people (Spanish) |

```
npm test              # rules, measurement, texts and pages
npm run test:browser  # needs `npm install` and Chrome; also writes capturas/
```

## What it does NOT do

- It does not show that anybody works faster or better. That needs a study with people.
- It does not notice a wrong but believable amount, nor somebody who writes anything just to finish.
- The contrast range (20 to 150 mL) is an example, not a clinical limit.
- It is not connected to any system: what is “already known” comes from a file of invented cases.
- It was not tried with a real screen reader, only checked for names, roles and focus in a browser.

日本語はAI翻訳で、継続的に改善しています。

Apache 2.0. The name and logo “Exclie” are not included.
