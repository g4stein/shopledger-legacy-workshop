# Issue #3 verification

[Upstream issue](https://github.com/SampurnR/shopledger-legacy-workshop/issues/3) · Node.js v24.22.3

The seven original characterization tests passed. Three expectations pinned the bugs
(day-first sorting, all eight January results and a concatenated payment total).
After replacing them and adding coverage, the same 15 tests ran against both versions.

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

## Reproduce from the submission branch

Run this Bash block at the repository root. It exports each revision into a new
temporary directory, runs the submission tests against both, and sends HTTP requests
only to the exported apps. The baseline test command is expected to exit 1.

```bash
(
set -eo pipefail
sha256sum data/db.json
tmp=$(mktemp -d)
for rev in 68c85a9e1cb97c470b4bfd9d1a3f99488cec8639 HEAD; do
  mkdir "$tmp/$rev"
  git archive "$rev" | tar -x -C "$tmp/$rev"
  mkdir -p "$tmp/$rev/test"
  cp test/issue-3.test.js "$tmp/$rev/test/"
  (
    cd "$tmp/$rev"
    node --test || { code=$?; [[ $rev != HEAD && $code == 1 ]]; }
    npm install --no-package-lock --ignore-scripts --no-audit --no-fund --cache "$tmp/cache"
    node <<'NODE'
const app = require('./server');
const server = app.listen(0, '127.0.0.1', async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  async function call(path, options) {
    const response = await fetch(base + '/api/' + path, options);
    console.log(path, response.status);
    return response.json();
  }
  function show(data) {
    const {totalSettled, balance} = data.customers.find(c => c.id === 1);
    console.log({totalSettled, balance});
  }
  try {
    for (const path of ['orders', 'orders?from=2022-01-01&to=2022-01-31']) {
      console.log((await call(path)).map(o => o.id));
    }
    show(await call('customers'));
    const result = await call('customers/1/settle', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({amount: '500'})
    });
    show({customers: [result.customer]});
    console.log(result.settlement.amount);
    show(await call('customers'));
    show(require('./data/db.json'));
  } finally {
    server.close();
  }
});
NODE
  )
done
sha256sum data/db.json
)
```
