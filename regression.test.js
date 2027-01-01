'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { append, appendMany, createAppender, report, validate } = require('./app/ledger');
const { exportCsv, preview } = require('./app/csv');
const { Store, newBook, makeBackup, readBackup } = require('./app/store');
const Papa = require('./app/vendor/papaparse.min.js');

const empty = () => newBook({ name: 'Example Studio', currency: 'MYR' });
const day = '2026-02-01';
const entry = (id, type, amount, props = {}) => ({ id, type, amount, date: day, ...props });
const count = (p) => [p.valid, p.duplicates, p.invalid];
const apply = (book, csv) => {
  const p = preview(book, csv);
  assert.equal(p.invalid, 0, JSON.stringify(p.rows.map((r) => r.issue)));
  return appendMany(
    book,
    p.rows.filter((r) => !r.duplicate).map((r) => r.entry),
  );
};
const parse = (csv) => Papa.parse(csv, { header: true, skipEmptyLines: true }).data;

test('supplier scopes bill numbers, but customer does not scope invoice numbers', () => {
  const a = entry('a', 'bill', 10000, { party: 'Café Paper', reference: 'Ref-001' });
  const b = entry('b', 'bill', 65000, { party: 'Printer Supply', reference: 'REF-001' });
  const posted = appendMany(empty(), [a, b]);
  assert.equal(report(posted).payable, 75000);
  const alias = { ...a, id: 'c', party: '  CAFE\u0301   paper ', reference: ' ref-001 ' };
  assert.throws(() => append(posted, alias), /supplier/);
  const asInvoice = [a, b].map((e) => ({ ...e, type: 'invoice' }));
  assert.throws(() => appendMany(empty(), asInvoice), /invoice reference/);
  const restored = readBackup(makeBackup(posted));
  assert.deepEqual(restored, posted);
  assert.equal(report(apply(empty(), exportCsv(posted, 'transactions'))).payable, 75000);
});

test('same bill number is payable to both suppliers, and conflicting bills are not skipped', () => {
  const head = 'date,type,party,amount,reference\n';
  const rows = head + '2026-02-03,bill,Paper Supply,100.00,001\n2026-02-03,bill,Equipment Co,650.00,001';
  const posted = apply(empty(), rows);
  assert.equal(report(posted).payable, 75000);
  assert.deepEqual(count(preview(posted, rows)), [0, 2, 0]);
  const conflict = preview(posted, head + '2026-02-03,bill,PAPER   supply,500.00,001');
  assert.deepEqual(count(conflict), [0, 0, 1]);
  assert.match(conflict.rows[0].issue, /different details/);
});

test('same-day expenses survive reimport when categories differ or IDs alone distinguish them', () => {
  const entries = ['Breakfast', 'Lunch', 'Lunch'].map((category, i) =>
    entry('expense' + i, 'expense', 850, { party: 'Cafe', category }),
  );
  const source = appendMany(empty(), entries);
  const csv = exportCsv(source, 'transactions');
  const copy = apply(empty(), csv);
  assert.equal(report(copy).expense, 2550);
  assert.deepEqual(
    copy.entries.map((e) => e.sourceId),
    entries.map((e) => e.id),
  );
  assert.ok(copy.entries.every((e) => e.sourceId !== e.id));
  assert.equal(exportCsv(copy, 'transactions'), csv);
  const restored = readBackup(makeBackup(copy));
  assert.deepEqual(restored, copy);
  assert.deepEqual(count(preview(restored, csv)), [0, 3, 0]);
  const noIds =
    'date,type,party,amount,category\n2026-02-03,expense,Cafe,8.50,Breakfast\n2026-02-03,expense,Cafe,8.50,Lunch';
  const independent = apply(empty(), noIds);
  assert.equal(report(independent).expense, 1700);
  assert.deepEqual(count(preview(independent, noIds)), [0, 2, 0]);
});

test('source IDs distinguish purchases even across separate files, and prevent posting edited amounts', () => {
  const file = (id, amount = '5.00') =>
    'date,type,party,amount,id\n2026-02-03,expense,Cafe,' + amount + ',' + id;
  const book = apply(apply(empty(), file('X001')), file('X002'));
  assert.equal(report(book).expense, 1000);
  const restored = readBackup(makeBackup(book));
  assert.deepEqual(count(preview(restored, file('X001'))), [0, 1, 0]);
  const problem = preview(restored, file('X001', '12.50'));
  assert.deepEqual(count(problem), [0, 0, 1]);
  assert.match(problem.rows[0].issue, /CSV ID has different details/i);
  assert.throws(
    () => validate({ ...book, entries: book.entries.map((e) => ({ ...e, sourceId: 'X001' })) }),
    /source ID/,
  );
  assert.throws(() => append(book, entry('X001', 'income', 1)), /ID/);
});

test('corrections sharing a cash reference block the entire batch in SQLite, with or without an external ID', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const original = store.insert(empty());
  const keys = (s) => ({ id: s.book.id, rev: s.rev });
  const base = 'date,type,party,amount,reference,id\n2026-02-03,expense,Store,123.00,EXP-100,source-100';
  const p = store.preview(keys(original), base);
  const posted = store.apply({ ...keys(original), token: p.token });
  for (const source of ['source-100', 'another', '']) {
    const batch =
      base.replace('123.00', '125.00').replace('source-100', source) +
      '\n2026-02-04,expense,Cafe,10.00,EXP-101,source-101';
    const check = store.preview(keys(posted), batch);
    assert.deepEqual(count(check), [1, 0, 1]);
    assert.match(check.rows[0].issue, /different details/);
    assert.throws(() => store.apply({ ...keys(posted), token: check.token }), /preview/i);
    assert.deepEqual(store.state(), posted);
  }
  const sameFile = preview(empty(), base + '\n2026-02-03,expense,Store,125.00,EXP-100,source-100');
  assert.deepEqual(count(sameFile), [1, 0, 1]);
});

test('escaped external IDs stay consistent in payments, outstanding and journal exports', () => {
  const invoice = apply(
    empty(),
    'date,type,party,amount,reference,id\n2026-02-01,invoice,Cafe,350.00,I1,=sheet',
  );
  const source = invoice.entries[0];
  assert.equal(source.sourceId, '=sheet');
  const book = append(invoice, entry('payment', 'receipt', 15000, { against: source.id }));
  const [inv, paid] = parse(exportCsv(book, 'transactions'));
  assert.equal(inv.id, "'=sheet");
  assert.equal(paid.against, inv.id);
  assert.equal(parse(exportCsv(book, 'journal'))[0].id, inv.id);
  assert.equal(parse(exportCsv(book, 'outstanding'))[0].id, inv.id);
  assert.equal(apply(empty(), exportCsv(invoice, 'transactions')).entries[0].sourceId, '=sheet');
});

const opening = entry('open', 'opening', 10000, { date: '2026-01-01' });
const expense = entry('cost', 'expense', 3500, { date: '2026-01-10' });
const undo = entry('undo', 'reversal', 10000, {
  against: 'open',
  date: '2026-01-22',
  description: 'Correct opening',
});
test('new opening corrections must use the original date, including in staged batches', () => {
  const posted = appendMany(empty(), [opening, expense]);
  assert.throws(() => append(posted, undo), /original date, 2026-01-01/);
  const add = createAppender(posted);
  assert.throws(() => add(undo), /original date/);
  const correction = { ...undo, date: opening.date };
  assert.equal(add(correction).amount, 10000);
  const fixed = appendMany(posted, [correction, { ...opening, id: 'repaired', amount: 8000 }]);
  assert.equal(report(fixed).cash, 4500);
  assert.equal(report(fixed, '', opening.date).cash, 8000);
});

test('legacy late reversal remains readable and repair preserves all historical cutoffs', () => {
  const legacy = validate({ ...empty(), entries: [opening, expense, undo] });
  const old = report(legacy);
  assert.equal(old.cash, -3500);
  assert.equal(report(legacy, '', '2026-01-21').cash, 6500);
  const replace = entry('new', 'opening', 8000, { date: undo.date });
  for (const date of ['2026-01-01', '2026-01-21', '2026-01-23']) {
    assert.throws(() => append(legacy, { ...replace, date }), /previous opening reversal date, 2026-01-22/);
  }
  const fixed = append(legacy, replace);
  assert.equal(report(fixed).cash, 4500);
  assert.deepEqual(report(fixed, '', '2026-01-21'), report(legacy, '', '2026-01-21'));
  assert.deepEqual(readBackup(makeBackup(fixed)), fixed);
  assert.equal(report(append(fixed, entry('prior', 'income', 500, { date: '2026-01-06' }))).cash, 5000);
  assert.equal(
    report(
      appendMany(fixed, [
        { ...undo, id: 'undo2', against: 'new', amount: 8000 },
        { ...replace, id: 'second', amount: 7000 },
      ]),
    ).cash,
    3500,
  );
});

test('preview protects cashier receipts, leaving ordinary same-amount income references reusable', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const original = store.insert({
    ...empty(),
    features: { cashier: true, deliveries: false, invoices: true },
  });
  const sale = store.checkout({
    id: original.book.id,
    rev: original.rev,
    date: day,
    party: 'Client',
    reference: 'POS-001',
    category: 'Sales',
    items: [{ description: 'Cup', qty: 1, price: '5.00' }],
    tendered: '10',
  });
  const csv = exportCsv(sale.book, 'transactions');
  assert.deepEqual(count(preview(sale.book, csv)), [0, 1, 0]);
  const conflict = preview(
    sale.book,
    csv.replace(sale.book.entries[0].id, 'new-transaction').replace('Client', 'Other customer'),
  );
  assert.deepEqual(count(conflict), [0, 0, 1]);
  assert.match(conflict.rows[0].issue, /reference has different details/);
  const normal = append(empty(), entry('ordinary', 'income', 500, { reference: 'POS-001', party: 'Other' }));
  assert.deepEqual(count(preview(normal, csv)), [1, 0, 0]);
});
