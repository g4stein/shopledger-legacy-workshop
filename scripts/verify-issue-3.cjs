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

const expectedFailures = [
  'orders are newest first across months and years',
  'January range returns only January orders, newest first',
  'range includes both endpoints across the new year',
  'equal dates retain input order within a single-day range',
  'numeric string payment updates both totals and entry as numbers',
  'repeated string and numeric payments accumulate',
  'reject non-numeric strings without changing the ledger',
  'reject non-finite values without changing the ledger',
  'reject payments that overflow the balance without changing the ledger',
  'reject non-payment types without changing the ledger'
].map(name => 'Issue #3: ' + name);

function checkTests(dir, fixed) {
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
    assert.equal(run.status, fixed ? 0 : 1, 'test runner exit');
    assert.deepEqual(failures, fixed ? [] : expectedFailures, 'unexpected failing tests');
    assert.equal((tap.match(/^\s*code: ['"]?ERR_ASSERTION['"]?$/gm) || []).length,
      failures.length, 'expected assertion failures only');
    assert.equal(count('tests'), 15);
    assert.equal(count('pass'), 15 - failures.length);
    assert.equal(count('fail'), failures.length);
    for (const label of ['cancelled', 'skipped', 'todo']) assert.equal(count(label), 0, label);
  } catch (error) {
    console.error(tap, run.stderr);
    throw error;
  }
}

async function checkHttp(dir, fixed) {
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
      const invalid = ['oops', 'Infinity', true, 0, -1, '', null, [500], {}, '1e999', Number.MAX_VALUE];
      for (const amount of invalid) {
        await request(path, 400, { amount });
        assert.ok(database(dir).equals(saved), 'database changed for ' + JSON.stringify(amount));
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
    const after = join(tmp, 'after');
    unpack(before, baseline);
    unpack(after, head);
    fs.cpSync(join(after, 'test'), join(before, 'test'), { recursive: true });
    // Install once in the shared temporary parent. Each app has its own code and data.
    const manifest = join(after, 'package.json');
    assert.deepEqual(fs.readFileSync(manifest), fs.readFileSync(join(before, 'package.json')));
    fs.copyFileSync(manifest, join(tmp, 'package.json'));
    execFileSync('npm', ['install', '--ignore-scripts', '--no-package-lock', '--no-audit',
      '--no-fund', '--cache', join(tmp, 'cache')], { cwd: tmp, stdio: 'inherit' });

    for (const [dir, revision] of [[before, baseline], [after, head]]) {
      console.log(dir === before ? 'Baseline:' : 'Fixed:', revision);
      checkTests(dir, dir === after);
      await checkHttp(dir, dir === after);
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
