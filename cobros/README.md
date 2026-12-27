# Typed once, month end rehearsed

[日本語](README.ja.md) · [Español](README.es.md)

In the same clinic, on the same day, a private patient pays at the counter and another, seen under a public tender, goes to a list
that is billed once a month. When invoices are typed again in another program, the two stop matching. Here the invoice is created
from the study already registered, and the month end is rehearsed with an invented month before it matters.

    php demo.php            # the whole story, and the measurements on your computer (--quick: a small month)
    php tests/run.php       # 49 tests, 24 of them generated from the decision table
    php tests/protections.php   # removes 18 protections, one by one, and checks that each test notices

PHP 8.4 or newer with `pdo_sqlite`. No framework, no packages. The invoicing service is **simulated**: a small HTTP server that
the program starts and stops on 127.0.0.1, ports 31200 to 31299.

## How it never bills twice (`src/Invoicer.php`)

1. The attempt is written down before calling.
2. If an earlier attempt had no answer, it asks the service before sending again. This covers a key that already expired.
3. Every attempt carries the same idempotency key. This covers a first attempt that is still on its way.

A rejection goes back to the person who can fix it, and only that role can. A cancelled study cancels its invoice; if the month is
already closed, that month does not change and a credit note goes to the next one.

## Who is billed, and when (`rules/decision-table.json`)

Client type, moment of payment and payer select one rule. Six of the 24 combinations have one. The rest stop the close.

## The month end (`src/MonthClose.php`)

It freezes the month, builds the lists in batches of 500, invoices each client once, and compares three totals: the studies at the
price of their day, the charges, and what the service says it invoiced. If they differ by one yen, the month is not closed.

This checks the close, not an outside record: the first two totals use the same price table. Invoices issued during the month were
loaded into the simulated service beforehand. The close itself issues the 7 monthly ones.

Measured on an Apple M1 Max with 32 GB, macOS, PHP 8.5.12, SQLite 3.54.1, on 2026-12-26, with other work running. Median of 9 runs
(`recording/run.json`):

| Studies | Time | Worst | Memory |
|---|---|---|---|
| 5,000 | 1.7 s | 1.9 s | 29.0 MB |
| 50,000 | 3.7 s | 5.2 s | 29.5 MB |

Both months closed without a difference.

Killed with SIGKILL after 25,000 of 50,000 studies, it resumed and gave the same result. With a cash desk charging without pause,
26 charges were completed during the close, 0.16 s each (worst 0.49 s; 0.09 s without a close), and none was lost or repeated.
Times change a lot with whatever else the computer is doing.

## What it does NOT do

- It issues no real invoice and connects to no real provider.
- It does not contain the rules of Japanese public health insurance or of any tax. The 10 % rate is sample data.
- It has no screens, users or passwords: the role is a parameter. A real system must take it from the session.
- SQLite lets one process write at a time. It is here so that you can try it alone, not as a recommendation for a hospital.
- A killed process was tested; a power cut or a damaged disk was not.

All patients, clients, prices and codes are invented by `src/Generator.php`. Apache 2.0; see `NOTICE`.
