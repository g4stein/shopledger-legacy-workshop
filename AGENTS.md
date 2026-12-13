# Repository Guidelines

## ShopLedger structure

- `server.js` serves `public/`, parses JSON, mounts four Express routers under `/api`, and renders `GET /orders/:id/invoice` directly. `config.js` holds the port, shop details, tax slabs, inventory defaults, and coupons.
- `public/index.html`, `public/css/style.css`, and `public/js/app.js` provide the browser UI. The JavaScript uses XMLHttpRequest for JSON requests.
- In `routes/`, `products.js` handles the catalog and coupons, `orders.js` handles history, checkout and cancellation, `customers.js` handles Khata accounts and settlements, and `reports.js` handles dashboard, GST reconciliation, pricing preview and export.
- In `lib/`, `orders.js`, `inventory.js`, and `ledger.js` manage orders, stock and customer credit. `dates.js` handles dates and fiscal years. `pricing.js` uses `coupons.js` and `tax.js` for discounts and GST. `invoice.js` calculates and renders invoices. `reports.js` builds summaries and reconciles invoice figures.
- `lib/store.js` reads and rewrites the entire `data/db.json` file, including ID counters and audit history.

## Setup and commands

Use Node.js and npm from the application root. For interactive checks, work in a disposable copy of the application.

| Command | Purpose |
| --- | --- |
| `npm install --no-package-lock` | Install Express and body-parser without generating a lockfile. |
| `npm start` | Run `node server.js`. Open `http://localhost:3000` unless `PORT` overrides the default. |
| `npm test` | The current placeholder prints “Error: no test specified” and exits 1. It runs no tests. |

## Test isolation and evidence

- Preserve the original `data/db.json` byte for byte. Never write to it, even temporarily. Use fresh in-memory fixtures for module checks.
- For HTTP, UI or persistence checks, run a temporary application copy with its own independent database file. Verify the path before starting. The store resolves the file relative to its own directory, so changing the working directory alone is insufficient.
- Characterize behavior before fixing it. Record inputs, observed outputs, expected behavior and nearby cases that must remain unchanged. For Issue #3, check cross-year sorting, inclusive date boundaries and a string settlement amount. Inspect both the settlement entry and the customer totals.
- Repeat the same checks after the change. Report only commands actually run and results observed. Identify skipped or blocked checks and keep predictions separate from results.

## Code and contribution workflow

1. Review the issue and `git status --short`. Preserve existing work and trace callers before editing shared helpers.
2. Make the smallest change that addresses the issue. Match surrounding CommonJS, two-space indentation, single quotes, semicolons and camelCase names. Keep HTTP handling in routers and business logic in `lib/`. Preserve API shapes and stored date formats. Avoid unrelated refactors and dependency changes.
3. Review `git diff`, `git diff --check` and `git status --short`. Compare the original database checksum before and after checks. Exclude fixtures, generated files and unrelated edits.
4. Keep commits focused. In the pull request, link the issue, summarize the behavior change and include verified before-and-after evidence and any remaining limitations.
