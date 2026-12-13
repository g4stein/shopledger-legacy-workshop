'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const baseline = '68c85a9e1cb97c470b4bfd9d1a3f99488cec8639';
const reviewed = 'cf2fea3dd8c043da721c354cbddfcc281470c5c4';
const seed = '5eb8a81a552ca87e4d0a1a5c78ae0312af93e45cb70f490470a761460c141b09';
const database = dir => fs.readFileSync(join(dir, 'data/db.json'));
const hash = dir => createHash('sha256').update(database(dir)).digest('hex');
const git = (...args) => execFileSync('git', args, { cwd: root });

function unpack(dir, revision) {
  fs.mkdirSync(dir);
  const archive = git('archive', '--format=tar', revision);
  execFileSync('tar', ['-xf', '-'], { cwd: dir, input: archive });
  assert.equal(hash(dir), seed, revision + ' seed SHA-256');
}

const testCount = 27;
const sharedFailures = [
  'shuffled same-day IDs sort descending within a single-day range',
  'decimal payments from zero reconcile with entries and credit balance',
  'reject fractional paisa without changing entries, totals or IDs',
  'blank bounds leave the full chronological history intact',
  'whitespace opposite a valid bound keeps that bound inclusive',
  'reject a settlement if either addend would lose a paisa',
  'preserve prior fractional paisa by refusing a lossy update'
];

const reviewedFailures = [
  ...sharedFailures,
  'same-day appends show the newest allocated ID first'
];

const baselineFailures = [
  ...sharedFailures,
  'orders are newest first across months and years',
  'January range returns only January orders, newest first',
  'range includes both endpoints across the new year',
  'numeric string payment updates both totals and entry as numbers',
  'repeated string and numeric payments accumulate',
  'reject non-numeric strings without changing the ledger',
  'reject non-finite values without changing the ledger',
  'reject payments that overflow the balance without changing the ledger',
  'reject non-payment types without changing the ledger',
  'one-sided ranges accept both date formats',
  'inverted ranges return no orders',
  'unparseable nonblank bounds do not expose unfiltered history',
  'status, search and dates preserve fixtures and sort ties by descending ID'
];

function checkTests(dir, expectedFailures) {
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap'], {
    cwd: dir, encoding: 'utf8', timeout: 60000
  });
  if (run.error) throw run.error;
  const tap = run.stdout;
  const failures = [...tap.matchAll(/^not ok \d+ - (.+)$/gm)]
    .map(match => match[1].replace('\\#', '#'));
  const count = label => Number(tap.match(new RegExp('^# ' + label + ' (\\d+)$', 'm'))?.[1]);
  console.log('Tests: %d passed, %d failed, exit %s', count('pass'), count('fail'), run.status);
  try {
    assert.equal(run.status, expectedFailures.length ? 1 : 0, 'test runner exit');
    const expected = expectedFailures.map(name => 'Issue #3: ' + name);
    assert.deepEqual(failures.sort(), expected.sort(), 'unexpected failing tests');
    assert.equal((tap.match(/^\s*code: ['"]?ERR_ASSERTION['"]?$/gm) || []).length,
      failures.length, 'expected assertion failures only');
    assert.equal(count('tests'), testCount);
    assert.equal(count('pass'), testCount - failures.length);
    assert.equal(count('fail'), failures.length);
    for (const label of ['cancelled', 'skipped', 'todo']) assert.equal(count(label), 0, label);
  } catch (error) {
    console.error(tap, run.stderr);
    throw error;
  }
}

async function checkHttp(dir, stage) {
  const fixed = stage !== 'Baseline';
  const hardened = stage === 'Hardened';
  assert.equal(hash(dir), seed, 'database changed before HTTP checks');
  const server = require(join(dir, 'server.js')).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/api/';
    async function request(path, status, body) {
      const response = await fetch(base + path, {
        method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      assert.equal(response.status, status, path + ' ' + JSON.stringify(body));
      return response.json();
    }

    const broken = [1004, 1001, 1006, 1008, 1003, 1002, 1007, 1005];
    const all = (await request('orders', 200)).map(o => o.id);
    const january = (await request('orders?from=2022-01-01&to=2022-01-31', 200)).map(o => o.id);
    assert.deepEqual(all, fixed ? [1008, 1007, 1006, 1005, 1004, 1003, 1002, 1001] : broken, 'order IDs');
    assert.deepEqual(january, fixed ? [1004, 1003, 1002] : broken, 'January IDs');
    console.log('Orders: %s | January: %s', all.join(', '), january.join(', '));

    const totals = ({ name, totalSettled, balance }) => [name, totalSettled, balance];
    const meera = data => totals(data.customers.find(c => c.id === 1));
    assert.deepEqual(meera(await request('customers', 200)), ['Meera Joshi', 1200, 1232.01]);
    const path = 'customers/1/settle';
    const result = await request(path, 201, { amount: '500' });
    const expected = fixed ? ['Meera Joshi', 1700, 732.01] : ['Meera Joshi', '1200500', -1198067.99];
    assert.deepEqual(totals(result.customer), expected, 'POST totals');
    assert.equal(result.settlement.amount, 500);
    assert.deepEqual(meera(await request('customers', 200)), expected, 'GET totals');
    const saved = database(dir);
    const data = JSON.parse(saved);
    assert.deepEqual(meera(data), expected, 'persisted totals');
    assert.deepEqual(data.settlements[0], result.settlement, 'persisted settlement');
    console.log('POST / GET / disk: %s', JSON.stringify(meera(data)));

    if (fixed) {
      const blank = (await request('orders?from=%20&to=%09', 200)).map(o => o.id);
      assert.deepEqual(blank, hardened ? all : [], 'blank bounds');
      console.log('Blank bounds:', blank.join(', ') || '[]');

      const account = data => totals(data.customers.find(c => c.id === 3)).slice(1);
      assert.deepEqual(account(data), [0, 0]);
      const entries = [];
      const payments = [
        ['0.10', [0.1, -0.1]],
        ['0.20', [hardened ? 0.3 : 0.30000000000000004, -0.3]]
      ];
      for (const [amount, expectedTotals] of payments) {
        const post = await request('customers/3/settle', 201, { amount });
        const api = await request('customers', 200);
        const disk = JSON.parse(database(dir));
        assert.deepEqual(totals(post.customer).slice(1), expectedTotals, 'decimal POST');
        assert.equal(post.settlement.amount, Number(amount));
        entries.unshift(post.settlement);
        for (const source of [api, disk]) {
          assert.deepEqual(account(source), expectedTotals, 'decimal totals');
          assert.deepEqual(source.settlements.slice(0, entries.length), entries, 'decimal entries');
        }
        console.log('Paid %s, POST / GET / disk:', amount, account(disk));
      }

      const beforeInvalid = database(dir);
      const invalid = ['oops', 'Infinity', true, 0, -1, '', null, [500], {}, '1e999', Number.MAX_VALUE];
      if (hardened) invalid.push('0.001', 0.005, '1.234', '1e-3');
      for (const amount of invalid) {
        await request(path, 400, { amount });
        assert.ok(database(dir).equals(beforeInvalid), 'database changed for ' + JSON.stringify(amount));
      }
      console.log('%d invalid payments returned 400 with identical database bytes', invalid.length);
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

async function verify() {
  const head = git('rev-parse', 'HEAD').toString().trim();
  const original = hash(root);
  console.log('Checkout SHA-256 before:', original);
  const tmp = fs.mkdtempSync(join(tmpdir(), 'shopledger-issue3-'));
  try {
    const before = join(tmp, 'before');
    const prior = join(tmp, 'reviewed');
    const after = join(tmp, 'after');
    unpack(before, baseline);
    unpack(prior, reviewed);
    unpack(after, head);

    // Install once in the shared temporary parent. Each app has its own code and data.
    const manifest = join(after, 'package.json');
    for (const dir of [before, prior]) {
      assert.deepEqual(fs.readFileSync(manifest), fs.readFileSync(join(dir, 'package.json')));
      fs.cpSync(join(after, 'test'), join(dir, 'test'), { recursive: true });
    }
    fs.copyFileSync(manifest, join(tmp, 'package.json'));
    execFileSync('npm', ['install', '--ignore-scripts', '--no-package-lock', '--no-audit',
      '--no-fund', '--cache', join(tmp, 'cache')], { cwd: tmp, stdio: 'inherit' });

    for (const [stage, dir, revision, failures] of [
      ['Baseline', before, baseline, baselineFailures],
      ['Reviewed', prior, reviewed, reviewedFailures],
      ['Hardened', after, head, []]
    ]) {
      console.log(stage + ':', revision);
      checkTests(dir, failures);
      await checkHttp(dir, stage);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    const final = hash(root);
    console.log('Checkout SHA-256 after: ', final);
    assert.equal(final, original, 'checkout database changed');
  }
}

verify().catch(error => {
  console.error('Issue #3 verification failed:', error);
  process.exitCode = 1;
});
