# Issue #3 verification

From the PR branch root, use a full Git clone with Node.js 24, npm registry access and tar.

```sh
node scripts/verify-issue-3.cjs
```

The [verifier](../scripts/verify-issue-3.cjs) exports the baseline and committed HEAD
into separate temporary directories. It runs the same tests against both and starts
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

Node.js v24.22.3 ran the following checks. The command requires the ten named
baseline assertion failures. A runner error, skipped test, unexpected failure or
incorrect HTTP result fails verification.

| `node --test` | Passed | Failed | Exit |
| --- | ---: | ---: | ---: |
| Before production edits | 5 | 10 | 1 |
| After fixes and again after review | 15 | 0 | 0 |

## Observed localhost responses

Each Express instance used a fresh copy. Both started Meera Joshi at 1200 settled and 1232.01 due.
The table shows selected response fields in returned order.

| Request | Before | After |
| --- | --- | --- |
| GET `/api/orders` (200) | 1004, 1001, 1006, 1008, 1003, 1002, 1007, 1005 | 1008, 1007, 1006, 1005, 1004, 1003, 1002, 1001 |
| GET `/api/orders?from=2022-01-01&to=2022-01-31` (200) | Same eight IDs in the same order | 1004, 1003, 1002 |
| POST `/api/customers/1/settle` with `{"amount":"500"}` (201) | `totalSettled: "1200500", balance: -1198067.99` | `totalSettled: 1700, balance: 732.01` |

Both settlement entries recorded numeric 500. A subsequent GET and the copied JSON file
confirmed each result. The original `data/db.json` SHA-256 before and after was
`5eb8a81a552ca87e4d0a1a5c78ae0312af93e45cb70f490470a761460c141b09`.

The verifier also sent 11 invalid payments to the fixed app. All returned HTTP 400,
and the entire copied database matched byte for byte after each request.
As a negative control, changing only the expected balance to 732.02 in a temporary
run produced `ERR_ASSERTION: POST totals` and exit 1. Both runs cleaned up their
temporary directories. Browser interactions and historical balance repair are outside
this check.
