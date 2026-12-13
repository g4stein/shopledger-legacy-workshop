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

test('Issue #3: equal dates retain input order within a single-day range', () => {
  const db = { orders: [
    { id: 2, date: '01/03/2022' },
    { id: 1, date: '01/03/2022' },
    { id: 3, date: '01/03/2022' }
  ] };
  const result = orders.list(db, { from: '2022-03-01', to: '2022-03-01' });
  assert.deepEqual(result.map(o => o.id), [2, 1, 3]);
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
