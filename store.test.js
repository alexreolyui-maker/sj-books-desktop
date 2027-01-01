'use strict';

// File-backed SQLite integration tests. Every test uses a separate temporary
// directory, including its WAL and shared-memory files. No real books are read.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store, newBook, makeBackup, readBackup } = require('./app/store');
const { exportCsv, template } = require('./app/csv');

function database(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sjbooks-store-'));
  const file = path.join(dir, 'test.sqlite');
  const connections = new Set();
  const connect = () => {
    const db = new Store(file);
    connections.add(db);
    return db;
  };
  function reopen() {
    for (const db of connections) db.close();
    connections.clear();
    return connect();
  }
  t.after(() => {
    for (const db of connections) db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { db: connect(), connect, reopen };
}

const date = '2026-01-02';
const profile = (name = 'Example Studio', overrides = {}) => ({
  name,
  currency: 'MYR',
  address: '1 Example Lane\nSample City',
  email: 'office@example.com',
  registration: 'TEST-12',
  ...overrides,
});
const create = (db, name, overrides) => db.insert(newBook(profile(name, overrides)));
const auth = (state) => ({ id: state.book.id, rev: state.rev });
const post = (db, state, entry) => db.post({ ...auth(state), entry });
const income = { type: 'income', date, amount: '0.10', description: 'Sample sale' };
const invoice = {
  type: 'invoice',
  date,
  party: 'Example customer',
  reference: 'INV-1',
  due: '2026-02-01',
  items: [
    { description: 'Service', qty: '3', price: '0.10' },
    { description: 'Materials', qty: 2, price: '3.45' },
  ],
};
const csv = 'date,type,amount\n2026-01-02,income,12.34\n';
const stage = (db, state, input = csv) => db.preview(auth(state), input);
const commit = (db, state, preview) => db.apply({ ...auth(state), token: preview.token });

test('a clean installation persists the selected business, settings, amounts and backup status across restarts', (t) => {
  const { db, reopen } = database(t);
  assert.equal(db.state().books.length, 0);
  assert.equal(db.state().report, null);
  assert.equal(db.state().backed, false);
  assert.equal(db.state().updates, true);
  db.set('updates', 'no');
  assert.equal(db.state().updates, false);
  db.set('updates', 'yes');
  const first = create(db, undefined, { start: '1,200.15', date });
  const current = post(db, first, income);
  assert.equal(current.rev, 2);
  assert.equal(current.report.cash, 120025);
  assert.equal(current.backed, false);
  const saved = db.backed(db.current(auth(current)));
  assert.equal(saved.backed, true);
  assert.ok(saved.backup);
  const next = reopen();
  assert.deepEqual(next.state(), saved);
  assert.equal(next.state().updates, true);
  const changed = post(next, saved, { ...income, amount: '0.20' });
  assert.equal(changed.report.cash, 120045);
  assert.equal(changed.backed, false);
  assert.equal(changed.backup, saved.backup);
  assert.deepEqual(reopen().state(), changed);
});

test('separate businesses and sample books share no entries, settlements or account balances', (t) => {
  const { db, reopen } = database(t);
  const first = post(db, create(db, 'Maple Studio'), invoice);
  const before = first.book.entries[0];
  const second = create(db, 'Second Studio', { currency: 'USD' });
  assert.equal(second.report.receivable, 0);
  assert.throws(() => post(db, first, income), /changed/i);
  assert.throws(
    () => post(db, second, { type: 'receipt', date, against: before.id, amount: '1.00' }),
    /not found/i,
  );
  const separate = post(db, second, invoice);
  assert.notEqual(separate.book.entries[0].id, before.id);
  assert.equal(separate.book.currency, 'USD');
  const demo = db.demo();
  assert.equal(demo.demo, true);
  assert.notEqual(demo.book.name, first.book.name);
  assert.ok(demo.book.entries.length > 2);
  assert.equal(db.demo().book.id, demo.book.id);
  assert.equal(db.state().books.length, 3);
  assert.equal(db.select(first.book.id).demo, false);
  assert.throws(() => db.select("doesn't exist"), /not found/i);
  const next = reopen();
  assert.deepEqual(next.state().book, first.book);
  assert.deepEqual(next.state().report, first.report);
  assert.deepEqual(next.select(second.book.id).book, separate.book);
  assert.deepEqual(next.select(demo.book.id).book, demo.book);
});

test('only editable profile fields change and punctuation is stored as literal text', (t) => {
  const { db, reopen } = database(t);
  const first = create(db, 'Original');
  const state = post(db, create(db, 'Company B'), income);
  assert.throws(() => db.update({ ...auth(state), profile: profile('  original ') }), /taken/i);
  assert.throws(() => create(db, 'COMPANY B'), /exists/i);
  assert.deepEqual(db.state(), state);
  const name = "D'Angelo & Sons (Sample)";
  const updated = db.update({
    ...auth(state),
    profile: profile(name, {
      id: first.book.id,
      currency: 'GBP',
      entries: [],
      created: '',
      demo: true,
    }),
  });
  assert.equal(updated.book.name, name);
  assert.equal(updated.book.id, state.book.id);
  assert.equal(updated.book.currency, state.book.currency);
  assert.equal(updated.book.created, state.book.created);
  assert.deepEqual(updated.book.entries, state.book.entries);
  assert.equal(updated.demo, false);
  assert.deepEqual(reopen().select(first.book.id).book, first.book);
});

test('a failed insertion rolls back the selection and leaves SQLite usable', (t) => {
  const { db, reopen } = database(t);
  const first = create(db, 'First');
  const second = create(db, 'Second');
  assert.throws(() => db.insert({ ...first.book, name: 'Duplicate identity' }));
  assert.deepEqual(db.state(), second);
  const third = create(db, 'Third');
  assert.equal(third.books.length, 3);
  assert.deepEqual(reopen().state(), third);
});

test('stale revisions and concurrent writers cannot overwrite accepted entries or mark newer changes as backed up', (t) => {
  const { db, connect, reopen } = database(t);
  const first = create(db);
  const oldRow = db.current(auth(first));
  const other = connect();
  const current = post(other, first, income);
  assert.throws(() => post(db, first, { ...income, amount: '2.00' }), /changed/i);
  assert.throws(() => db.save(oldRow, oldRow.book), /changed/i);
  assert.equal(db.backed(oldRow).backed, false);
  assert.equal(db.backed(db.current(auth(current))).backed, true);
  assert.equal(db.backed(oldRow).backed, true);
  assert.deepEqual(reopen().state().book, current.book);
});

test('template import is a single revision, skips duplicates and round-trips with transaction export', (t) => {
  const { db, reopen } = database(t);
  const initial = create(db);
  const preview = stage(db, initial, template());
  assert.equal(preview.valid, 4);
  assert.equal(preview.invalid, 0);
  assert.deepEqual(db.state(), initial);
  const imported = commit(db, initial, preview);
  assert.equal(imported.rev, initial.rev + 1);
  assert.equal(imported.book.entries.length, 4);
  assert.equal(imported.report.cash, 82510);
  assert.equal(imported.report.receivable, 32000);
  assert.equal(imported.report.payable, 7250);
  assert.equal(imported.report.profit, 107260);
  assert.throws(() => commit(db, imported, preview), /preview/i);
  const exported = exportCsv(imported.book, 'transactions');
  const repeats = stage(db, imported, exported);
  assert.equal(repeats.duplicates, 4);
  assert.throws(() => commit(db, imported, repeats), /preview/i);
  const mixed = stage(
    db,
    imported,
    template() + '2026-01-20,expense,Example,Paper,Supplies,1.00,MISC-99,\r\n',
  );
  assert.equal(mixed.duplicates, 4);
  assert.equal(mixed.valid, 1);
  const updated = commit(db, imported, mixed);
  assert.equal(updated.book.entries.length, 5);
  const blank = create(db, 'Second copy');
  const copy = commit(db, blank, stage(db, blank, exported));
  const { lines, open, ...totals } = imported.report;
  const { lines: newLines, open: newOpen, ...newTotals } = copy.report;
  assert.deepEqual(newTotals, totals);
  assert.notEqual(copy.book.entries[0].id, imported.book.entries[0].id);
  assert.deepEqual(reopen().select(updated.book.id).book, updated.book);
});

test('one invalid CSV row blocks the entire import without disturbing existing entries', (t) => {
  const { db, reopen } = database(t);
  const state = post(db, create(db), income);
  const preview = stage(db, state, csv + '2026-02-30,expense,2.99\n');
  assert.equal(preview.valid, 1);
  assert.equal(preview.invalid, 1);
  assert.throws(() => commit(db, state, preview), /preview/i);
  assert.throws(() => stage(db, state, 'wrong,headings\nnot,rows\n'), /headings/i);
  assert.deepEqual(reopen().state(), state);
});

test('a preview token expires on replacement, write, business switch and restart', (t) => {
  const { db, reopen } = database(t);
  const other = create(db, 'Other');
  const state = create(db);
  const first = stage(db, state);
  const second = stage(db, state);
  assert.notEqual(first.token, second.token);
  assert.throws(() => commit(db, state, first), /preview/i);
  assert.throws(() => commit(db, state, { token: 'unrecognised' }), /preview/i);
  const now = post(db, state, income);
  assert.throws(() => commit(db, state, second), /changed/i);
  assert.throws(() => commit(db, now, second), /preview/i);
  const third = stage(db, now);
  db.select(other.book.id);
  assert.throws(() => commit(db, other, third), /preview/i);
  db.select(now.book.id);
  assert.throws(() => commit(db, now, third), /preview/i);
  const fourth = stage(db, now);
  const next = reopen();
  assert.throws(() => commit(next, now, fourth), /preview/i);
  assert.deepEqual(next.state(), now);
});

test('restoring a backup creates independent, uniquely named books and preserves linked payments', (t) => {
  const { db, reopen } = database(t);
  const issued = post(db, create(db), invoice);
  const paid = post(db, issued, {
    type: 'receipt',
    against: issued.book.entries[0].id,
    amount: '1.70',
    date,
  });
  const archive = makeBackup(paid.book);
  assert.deepEqual(readBackup(archive), paid.book);
  const changed = post(db, paid, income);
  const restored = db.restore(readBackup(archive));
  assert.notEqual(restored.book.id, paid.book.id);
  assert.notEqual(restored.book.name, paid.book.name);
  assert.equal(restored.book.name, paid.book.name + ' (restored 1)');
  assert.equal(restored.demo, false);
  assert.equal(restored.backed, false);
  assert.deepEqual(restored.report, paid.report);
  assert.deepEqual(restored.book.entries, paid.book.entries);
  const clone = db.restore(readBackup(archive));
  assert.notEqual(clone.book.id, restored.book.id);
  assert.notEqual(clone.book.name, restored.book.name);
  const fullyPaid = post(db, clone, {
    type: 'receipt',
    against: issued.book.entries[0].id,
    amount: '5.50',
    date,
  });
  assert.equal(fullyPaid.report.receivable, 0);
  const next = reopen();
  assert.deepEqual(next.state().book, fullyPaid.book);
  assert.deepEqual(next.select(restored.book.id).book, restored.book);
  assert.deepEqual(next.select(changed.book.id).book, changed.book);
});

test('corrupt or unsupported backups, unsafe IDs and invalid linked amounts leave the current book intact', (t) => {
  const { db, reopen } = database(t);
  const state = post(db, create(db), invoice);
  const archive = makeBackup(state.book);
  const body = JSON.parse(archive);
  body.book.entries[0].amount++;
  for (const bytes of [
    archive.slice(0, -5),
    'null',
    '{}',
    JSON.stringify(body),
    JSON.stringify({ ...body, schema: 4 }),
    JSON.stringify({ ...body, format: 'other' }),
  ])
    assert.throws(() => readBackup(bytes));
  const row = state.book.entries[0];
  for (const entries of [
    [{ ...row, id: '__proto__' }],
    [{ ...row, id: 'constructor' }],
    [{ ...row, amount: 0 }],
    [{ ...row, amount: 700 }],
    [row, { id: 'extra', type: 'receipt', date, amount: 721, against: row.id }],
    [row, { id: 'extra', type: 'reversal', date, amount: 720, against: 'missing' }],
  ])
    assert.throws(() => db.restore({ ...state.book, entries }));
  assert.deepEqual(reopen().state(), state);
});

test('line items determine exact totals, and documented reversals undo settlements before invoices', (t) => {
  const { db, reopen } = database(t);
  const first = create(db);
  const issued = post(db, first, { ...invoice, id: 'caller-id', amount: '8888.00' });
  const doc = issued.book.entries[0];
  assert.notEqual(doc.id, 'caller-id');
  assert.equal(doc.amount, 720);
  assert.equal(doc.items[0].price, 10);
  const settled = post(db, issued, { type: 'receipt', against: doc.id, date, amount: '3.00' });
  const paymentId = settled.book.entries[1].id;
  const reversal = {
    type: 'reversal',
    date,
    against: paymentId,
    description: 'Correction',
    amount: '8888.00',
  };
  assert.throws(() => post(db, settled, { ...reversal, description: '  ' }), /reason/i);
  assert.throws(() => post(db, settled, { ...reversal, against: doc.id }), /reverse/i);
  assert.deepEqual(db.state(), settled);
  const receiptUndone = post(db, settled, reversal);
  assert.equal(receiptUndone.book.entries.at(-1).amount, 300);
  assert.equal(receiptUndone.report.cash, 0);
  assert.equal(receiptUndone.report.receivable, 720);
  assert.throws(() => post(db, receiptUndone, reversal), /already/i);
  const bothUndone = post(db, receiptUndone, { ...reversal, against: doc.id });
  assert.deepEqual(bothUndone.report.reversed, [paymentId, doc.id]);
  assert.equal(bothUndone.report.receivable, 0);
  assert.equal(bothUndone.report.income, 0);
  assert.equal(bothUndone.book.entries.length, 4);
  assert.deepEqual(reopen().state(), bothUndone);
});

test('invalid quantities, monetary inputs and dates do not advance the revision', (t) => {
  const { db, reopen } = database(t);
  const state = create(db);
  for (const qty of [true, '0x10', '1e3', '0', '-1', '1.2', 'NaN', '9007199254740992']) {
    assert.throws(() =>
      post(db, state, { ...invoice, items: [{ description: 'Bad row', qty, price: '0.10' }] }),
    );
  }
  for (const amount of ['-1.00', '0', '2.999', 'NaN', 'Infinity', '1e3', 2]) {
    assert.throws(() => post(db, state, { ...income, amount }));
  }
  assert.throws(() => post(db, state, { ...income, date: '2026-02-29' }));
  assert.deepEqual(reopen().state(), state);
});
