const test = require('node:test');
const assert = require('node:assert/strict');
const orders = require('../lib/orders');
const ledger = require('../lib/ledger');
const dates = require('../lib/dates');

function history() {
  const days = [
    '28/12/2021', '05/01/2022', '14/01/2022', '30/01/2022',
    '02/02/2022', '18/02/2022', '04/03/2022', '15/03/2022'
  ];
  return { orders: days.map((date, i) => ({ id: 1001 + i, date })) };
}

function account() {
  return {
    customers: [{
      id: 7, name: 'Test customer', openingBalance: 450,
      totalBilled: 1982.01, totalSettled: 1200, balance: 1232.01
    }],
    settlements: [],
    nextSettlementId: 1
  };
}

test('Issue #3: orders are newest first across months and years', () => {
  const result = orders.list(history());
  assert.deepEqual(result.map(o => o.id), [1008, 1007, 1006, 1005, 1004, 1003, 1002, 1001]);
  assert.equal(result[0].date, '15/03/2022');
});

test('Issue #3: January range returns only January orders, newest first', () => {
  const result = orders.list(history(), { from: '2022-01-01', to: '2022-01-31' });
  assert.deepEqual(result.map(o => o.id), [1004, 1003, 1002]);
});

test('Issue #3: range includes both endpoints across the new year', () => {
  const result = orders.list(history(), { from: '2021-12-28', to: '2022-01-05' });
  assert.deepEqual(result.map(o => o.id), [1002, 1001]);
});

test('Issue #3: same-day appends show the newest allocated ID first', () => {
  const db = { nextOrderId: 1009, orders: [] };
  for (let i = 0; i < 3; i++) orders.add(db, { date: '01/03/2022' });
  assert.deepEqual(orders.list(db).map(o => o.id), [1011, 1010, 1009]);
  assert.deepEqual(db.orders.map(o => o.id), [1009, 1010, 1011]);
});

test('Issue #3: shuffled same-day IDs sort descending within a single-day range', () => {
  const db = { orders: [
    { id: 2, date: '01/03/2022' },
    { id: 1, date: '01/03/2022' },
    { id: 3, date: '01/03/2022' }
  ] };
  const result = orders.list(db, { from: '2022-03-01', to: '2022-03-01' });
  assert.deepEqual(result.map(o => o.id), [3, 2, 1]);
});

test('CURRENT BEHAVIOUR: both same-month range endpoints are inclusive', () => {
  const db = history();
  db.orders = db.orders.slice(1, 4);
  const result = orders.list(db, { from: '2022-01-05', to: '2022-01-14' });
  assert.deepEqual(result.map(o => o.id), [1003, 1002]);
});

test('Issue #3: numeric string payment updates both totals and entry as numbers', () => {
  const db = account();
  const result = ledger.recordSettlement(db, 7, '500');
  assert.equal(result.ok, true);
  assert.equal(db.customers[0].totalSettled, 1700);
  assert.equal(db.customers[0].balance, 732.01);
  assert.equal(db.settlements.length, 1);
  assert.equal(db.settlements[0].amount, 500);
});

test('CURRENT BEHAVIOUR: numeric payments accumulate and reduce the balance', () => {
  const db = account();
  assert.equal(ledger.recordSettlement(db, 7, 500).ok, true);
  assert.equal(db.customers[0].totalSettled, 1700);
  assert.equal(db.customers[0].balance, 732.01);
  assert.equal(ledger.recordSettlement(db, 7, 0.01).ok, true);
  assert.equal(db.customers[0].totalSettled, 1700.01);
  assert.equal(db.customers[0].balance, 732);
  assert.deepEqual(db.settlements.map(s => s.amount), [0.01, 500]);
});

test('Issue #3: repeated string and numeric payments accumulate', () => {
  const db = account();
  for (const amount of ['12.50', 5, '0.25']) {
    assert.equal(ledger.recordSettlement(db, 7, amount).ok, true);
  }
  assert.equal(db.customers[0].totalSettled, 1217.75);
  assert.equal(db.customers[0].balance, 1214.26);
  assert.deepEqual(db.settlements.map(s => s.amount), [0.25, 5, 12.5]);
});

for (const [category, amounts] of [
  ['empty or non-positive', [undefined, null, '', '   ', 0, '0', -1, '-1']],
  ['non-numeric strings', ['oops', '500xyz']],
  ['non-finite values', [Infinity, -Infinity, NaN, 'Infinity', 'NaN', '1e999']],
  ['payments that overflow the balance', [Number.MAX_VALUE]],
  ['non-payment types', [true, false, [500], {}]]
]) {
  test('Issue #3: reject ' + category + ' without changing the ledger', () => {
    for (const amount of amounts) {
      const db = account();
      const result = ledger.recordSettlement(db, 7, amount);
      assert.equal(result.ok, false, 'Unexpected acceptance of ' + String(amount));
      assert.deepEqual(db, account());
    }
  });
}

test('CURRENT BEHAVIOUR: date keys use DD/MM/YYYY and trim whitespace', () => {
  assert.equal(dates.normalizeDateKey('2022-01-05'), '05/01/2022');
  assert.equal(dates.normalizeDateKey(' 05/01/2022 '), '05/01/2022');
  assert.equal(dates.normalizeDateKey(''), '');
  assert.match(dates.today(), /^\d{2}\/\d{2}\/\d{4}$/);
});

test('CURRENT BEHAVIOUR: fiscal year changes on April 1 in both formats', () => {
  assert.equal(dates.getFiscalYear('31/03/2024'), 'FY23-24');
  assert.equal(dates.getFiscalYear('2024-03-31'), 'FY23-24');
  assert.equal(dates.getFiscalYear('01/04/2024'), 'FY24-25');
  assert.equal(dates.getFiscalYear('2024-04-01'), 'FY24-25');
  assert.equal(dates.getFiscalYear(''), 'FY21-22');
});

test('Issue #3: decimal payments from zero reconcile with entries and credit balance', () => {
  const db = {
    customers: [{ id: 7, openingBalance: 0, totalBilled: 0, totalSettled: 0, balance: 0 }],
    settlements: [],
    nextSettlementId: 1
  };
  for (const [amount, expected] of [[0.10, 0.10], ['0.20', 0.30], ['0.10', 0.40], [0.20, 0.60]]) {
    const result = ledger.recordSettlement(db, 7, amount);
    assert.equal(result.ok, true);
    assert.equal(result.settlement.amount, Number(amount));
    assert.equal(db.customers[0].totalSettled, expected);
    assert.equal(db.customers[0].balance, -expected);
    const paisa = db.settlements.reduce((sum, entry) => sum + Math.round(entry.amount * 100), 0);
    assert.equal(paisa / 100, expected);
  }
});

test('Issue #3: reject fractional paisa without changing entries, totals or IDs', () => {
  for (const amount of [0.001, '0.005', 1.234, '1e-3']) {
    const db = account();
    assert.equal(ledger.recordSettlement(db, 7, amount).ok, false, String(amount));
    assert.deepEqual(db, account());
  }
});

test('Issue #3: blank bounds leave the full chronological history intact', () => {
  for (const filters of [{ from: '  ' }, { to: '\t' }, { from: ' ', to: ' ' }]) {
    const result = orders.list(history(), filters);
    assert.deepEqual(result.map(o => o.id), [1008, 1007, 1006, 1005, 1004, 1003, 1002, 1001]);
  }
});

test('Issue #3: whitespace opposite a valid bound keeps that bound inclusive', () => {
  const db = history();
  assert.deepEqual(orders.list(db, { from: '04/03/2022', to: ' ' }).map(o => o.id), [1008, 1007]);
  assert.deepEqual(orders.list(db, { from: ' ', to: '2022-01-05' }).map(o => o.id), [1002, 1001]);
});

test('Issue #3: one-sided ranges accept both date formats', () => {
  const db = history();
  for (const from of ['2022-02-18', '18/02/2022']) {
    assert.deepEqual(orders.list(db, { from }).map(o => o.id), [1008, 1007, 1006]);
  }
  for (const to of ['2022-01-14', '14/01/2022']) {
    assert.deepEqual(orders.list(db, { to }).map(o => o.id), [1003, 1002, 1001]);
  }
});

test('Issue #3: inverted ranges return no orders', () => {
  assert.deepEqual(orders.list(history(), { from: '2022-02-02', to: '30/01/2022' }), []);
});

test('Issue #3: unparseable nonblank bounds do not expose unfiltered history', () => {
  for (const filters of [{ from: ' invalid ' }, { to: 'invalid' }]) {
    assert.deepEqual(orders.list(history(), filters), []);
  }
});

test('Issue #3: status, search and dates preserve fixtures and sort ties by descending ID', () => {
  const db = { orders: [
    { id: 6, date: '31/12/2021', customer: 'Meera' },
    { id: 4, date: '01/01/2022', customer: 'Meera', status: 'pending' },
    { id: 5, date: '01/01/2022', customer: 'Meera' },
    { id: 2, date: '01/01/2022', customer: 'Meera' },
    { id: 7, date: '01/01/2022', customer: 'Other' },
    { id: 8, date: '02/01/2022', customer: 'Meera' }
  ] };
  const filters = { from: '31/12/2021', to: '2022-01-01', status: 'completed', search: ' MEE ' };
  const before = structuredClone({ db, filters });
  const result = orders.list(db, filters);
  assert.deepEqual({ db, filters }, before);
  assert.deepEqual(result.map(o => o.id), [5, 2, 6]);
});

test('Issue #3: reject a settlement if either addend would lose a paisa', () => {
  for (const [previous, payment] of [[1e15, 0.01], [0.01, 1e15]]) {
    const db = account();
    db.customers[0].totalSettled = previous;
    const before = structuredClone(db);
    assert.equal(ledger.recordSettlement(db, 7, payment).ok, false);
    assert.deepEqual(db, before);
  }
});

test('Issue #3: preserve prior fractional paisa by refusing a lossy update', () => {
  const db = account();
  db.customers[0].totalSettled = 0.001;
  const before = structuredClone(db);
  assert.equal(ledger.recordSettlement(db, 7, 0.10).ok, false);
  assert.deepEqual(db, before);
});

test('Issue #3: ordinary prior floating-point drift still permits payment', () => {
  const db = account();
  db.customers[0].totalSettled = 0.1 + 0.2;
  assert.equal(ledger.recordSettlement(db, 7, 0.10).ok, true);
  assert.equal(db.customers[0].totalSettled, 0.40);
  assert.equal(db.customers[0].balance, 2431.61);
});
