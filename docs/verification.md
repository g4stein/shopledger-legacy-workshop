# Issue #3 verification

From the PR branch root, use a full Git clone with Node.js 22+, npm registry access and tar.

```sh
node scripts/verify-issue-3.cjs
```

The [verifier](../scripts/verify-issue-3.cjs) exports the original baseline, reviewed PR and committed
HEAD into separate temporary directories. It runs the same 27 tests on all three and starts
each app on a private loopback port. It installs dependencies once in the temporary
parent and removes the copies, dependencies and npm cache on success or failure.
Uncommitted edits are excluded.

## Five-checkpoint evidence index

1. **Repository inspection** — [Issue #3](https://github.com/SampurnR/shopledger-legacy-workshop/issues/3) and the [original source](https://github.com/g4stein/shopledger-legacy-workshop/tree/68c85a9e1cb97c470b4bfd9d1a3f99488cec8639).
2. **Architecture** — [Diagram](architecture.svg) with order placement, storage and the two original failure points.
3. **Characterization** — [Repository guidelines](../AGENTS.md) and [in-memory tests](../test/issue-3.test.js). Three of the seven original checks pinned defects and were replaced.
4. **Regression and fix** — [Production diff and tests](https://github.com/g4stein/shopledger-legacy-workshop/commit/371fa1b716343a4a8b37740ec6da23fee27692d9) and [HTTP evidence](verification.md#observed-localhost-responses).
5. **Submission** — [PR #1](https://github.com/g4stein/shopledger-legacy-workshop/pull/1) and the [reviewer script](../scripts/verify-issue-3.cjs).

## Recorded results

The original 15 tests passed on `cf2fea3`. Before production edits, the first
eight new tests raised that suite to 23 tests with four failures on the reviewed
PR. They reproduced drift, acceptance of fractional paise and two blank-bound
failures. A ninth exposed loss of a paisa at large magnitudes. During review,
a further test caught a lossy update to an existing fractional total before the
guard was tightened. A companion test protects accounts with ordinary binary drift.

| Same final suite on each revision | Passed | Failed | Test exit |
| --- | ---: | ---: | ---: |
| Original `68c85a9` | 7 | 20 | 1 |
| Reviewed `cf2fea3` | 19 | 8 | 1 |
| Hardened candidate | 27 | 0 | 0 |

On `51b970d`, the two new same-day tests failed before the comparator changed
(25 passed, 2 failed). Isolated single-day GETs returned appended IDs
`1009, 1010, 1011` and shuffled IDs `2, 1, 3`. With the fix they return
`1011, 1010, 1009` and `3, 2, 1`. Only equal dates use descending allocated IDs.
The original baseline passed the sequential case but failed the shuffled case.

The verifier requires the named assertion failures on each historical revision
and zero skips, cancellations or unexpected failures. The 27-test run used Node.js 24.22.3.

## Observed localhost responses

Each Express instance used a fresh copy. All started Meera Joshi at 1200 settled and 1232.01 due.
The table shows selected response fields in returned order.

| Request | Original | Reviewed and hardened |
| --- | --- | --- |
| GET `/api/orders` (200) | 1004, 1001, 1006, 1008, 1003, 1002, 1007, 1005 | 1008, 1007, 1006, 1005, 1004, 1003, 1002, 1001 |
| GET `/api/orders?from=2022-01-01&to=2022-01-31` (200) | Same eight IDs in the same order | 1004, 1003, 1002 |
| POST `/api/customers/1/settle` with `{"amount":"500"}` (201) | `totalSettled: "1200500", balance: -1198067.99` | `totalSettled: 1700, balance: 732.01` |

All three responses recorded a numeric 500 entry. The follow-up GET and copied
file agreed with each POST.

| Audit check | Reviewed | Hardened |
| --- | --- | --- |
| GET `/api/orders?from=%20&to=%09` (200) | `[]` | All eight IDs, newest first |
| Customer 3, initially zero, POST `"0.10"` then `"0.20"` to `/api/customers/3/settle` (201 each) | Settled `0.30000000000000004`, balance `-0.3` | Settled `0.3`, balance `-0.3` |
| Invalid POSTs (400), file unchanged after each | 11 | 15 including four fractional-paisa inputs |

The decimal checks compare each POST with GET and disk. The entries remain
`0.2` and `0.1`, newest first. The UI uses a ₹0.01 step and two-decimal display.
The ledger accepts positive whole-paisa amounts, including overpayments. It
rejects fractional paise instead of rounding the entry. It rounds the running
total and checks that both amounts can be recovered, allowing the existing
`1e-9` tolerance on prior totals. It does not repair historical records.

Blank bounds are absent. Nonblank bounds still use the existing date comparison.
For example, `from=invalid` returned no orders. This change adds no calendar validation.

The checkout SHA-256 of `data/db.json` before and after verification was
`5eb8a81a552ca87e4d0a1a5c78ae0312af93e45cb70f490470a761460c141b09`.
