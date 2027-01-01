'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { template, preview, exportCsv } = require('./app/csv.js');
const { append } = require('./app/ledger.js');
const Papa = require('./app/vendor/papaparse.min.js');

const empty = () => ({
  id: 'sample',
  name: 'Sample Tools',
  currency: 'MYR',
  created: '2026-01-01T00:00:00.000Z',
  email: '',
  address: '',
  registration: '',
  entries: [],
});
const parse = (csv) => Papa.parse(csv, { header: true, skipEmptyLines: true }).data;
function posted() {
  const entries = preview(empty(), template()).rows.map((r) => r.entry);
  return entries.reduce((book, entry) => append(book, entry), empty());
}

test('CSV sample validates and staging leaves the book untouched', () => {
  const book = empty();
  const { rows, valid, invalid, duplicates } = preview(book, template());
  assert.deepEqual([valid, invalid, duplicates], [4, 0, 0]);
  assert.deepEqual(
    rows.map((r) => r.line),
    [2, 3, 4, 5],
  );
  assert.deepEqual(
    rows.map((r) => r.entry.amount),
    [85000, 2490, 32000, 7250],
  );
  assert.equal(new Set(rows.map((r) => r.entry.id)).size, 4);
  assert.ok(rows.every((r) => !r.issue && !r.duplicate && r.entry.id));
  assert.deepEqual(book, empty());
});

test('UTF-8 BOM, reordered headings, comma, quotes, Unicode, multiline notes and line numbers', () => {
  const text =
    '\uFEFF AMOUNT ,Type,Date,Description,party\r\n\r\n' +
    '1.01,Income,2026-01-01,"Sales, ""new""","Mélanie 王"\r\n' +
    '50,expense,2026-01-02,"one\r\ntwo",Shop\r\n' +
    '10.70,income,2026-01-04,Other,Kai\r\n';
  const { rows } = preview(empty(), text);
  assert.deepEqual(
    rows.map((r) => r.line),
    [3, 4, 6],
  );
  assert.equal(rows[0].entry.party, 'Mélanie 王');
  assert.equal(rows[0].entry.description, 'Sales, "new"');
  assert.equal(rows[0].entry.amount, 101);
  assert.equal(rows[0].issue, '');
  assert.equal(rows[2].entry.amount, 1070);
});

test('Preview isolates invalid rows, currency mismatches and duplicates within the file', () => {
  const text = [
    'date,type,amount,party,reference,currency',
    '2026-01-01,opening,100.10,,,MYR',
    '2026-01-02,expense,10.00,Shop,A,MYR',
    '2026-01-02,expense,10,shop,a,MYR',
    '2026-01-03,bill,8.00,Shop,123,MYR',
    '2026-01-04,bill,4.00,Shop,123,MYR',
    '2026-01-04,invoice,4.00,Shop,123,MYR',
    '2026-01-05,expense,12.345,Shop,,MYR',
    '2026-01-05,expense,10,Shop,,USD',
    '2026-02-30,expense,10,Shop,,MYR',
    '2026-01-05,receipt,50.00,Shop,,MYR',
    '2026-01-05,invoice,50.00,Shop,,MYR',
    '2026-01-06,expense,2,Shop,,MYR,Extra',
    '2026-01-07,expense,1.01,Shop,,MYR',
  ].join('\n');
  const { rows, valid, invalid, duplicates } = preview(empty(), text);
  assert.deepEqual([valid, invalid, duplicates], [5, 7, 1]);
  assert.deepEqual(
    rows.filter((r) => r.duplicate).map((r) => r.line),
    [4],
  );
  assert.match(rows[4].issue, /reference has different details/i);
  assert.ok(rows.slice(6, 12).every((r) => r.issue && !r.duplicate));
  assert.equal(rows.at(-1).issue, '');
});

test('Refuse missing or ambiguous headings, broken quotes, empty or excessive files', () => {
  for (const input of [
    '',
    'date,type,amount',
    'date,amount\n2026-01-01,10',
    'date,type,amount,Type\n2026-01-01,income,10,expense',
    'date,type,amount,due date\n2026-01-01,income,10,',
    'date,type,amount,party\n2026-01-01,income,10,"abc',
    'date,type,amount\n2026-01-01,income,10\x00',
    '€'.repeat(700000),
    'date,type,amount\n' + '2026-01-01,income,10\n'.repeat(2001),
  ]) {
    assert.throws(() => preview(empty(), input));
  }
});

test('Transaction export round-trips eligible rows with fresh IDs and rejects repeats', () => {
  const book = posted();
  const text = exportCsv(book, 'transactions');
  assert.equal(text.charCodeAt(0), 0xfeff);
  const records = parse(text);
  assert.equal(records[0].amount, '850.00');
  assert.equal(records[1].id, book.entries[1].id);
  assert.equal(records[2].currency, 'MYR');
  const result = preview(empty(), text);
  assert.equal(result.valid, 4);
  for (const [i, row] of result.rows.entries()) {
    const source = book.entries[i];
    assert.notEqual(row.entry.id, source.id);
    assert.deepEqual({ ...row.entry, id: source.id }, { ...source, sourceId: source.id });
  }
  assert.equal(preview(book, text).duplicates, 4);
  const other = { ...empty(), currency: 'USD' };
  assert.equal(preview(other, text).invalid, 4);
});

test('Formula prefixes and apostrophes escape in spreadsheets and round-trip exactly', () => {
  const original = append(empty(), {
    id: 'doc',
    type: 'invoice',
    date: '2026-01-01',
    amount: 270,
    party: '=SUM(1,1)',
    description: '+New, "sign"',
    reference: '@D1',
    category: "'Sales",
    items: [{ description: 'Two sheets', qty: 2, price: 135 }],
  });
  const text = exportCsv(original, 'transactions');
  const [row] = parse(text);
  assert.equal(row.party, "'=SUM(1,1)");
  assert.equal(row.reference, "'@D1");
  assert.equal(row.description, '\'+New, "sign"');
  assert.equal(row.category, "''Sales");
  const staged = preview(empty(), text).rows[0];
  assert.equal(staged.issue, '');
  assert.deepEqual({ ...staged.entry, id: 'doc' }, { ...original.entries[0], sourceId: 'doc' });
  assert.equal(parse(exportCsv(original, 'journal'))[0].party, "'=SUM(1,1)");
  assert.equal(parse(exportCsv(original, 'outstanding'))[0].reference, "'@D1");
});

test('Reports respect date windows and as-of dates, preserving signs, cents and settlement IDs', () => {
  const book = posted();
  const invoice = book.entries.find((e) => e.type === 'invoice');
  const paid = append(book, {
    id: 'payment1',
    type: 'receipt',
    date: '2026-01-10',
    amount: 10001,
    against: invoice.id,
  });
  const range = parse(exportCsv(paid, 'transactions', '2026-01-10', '2026-01-10'));
  assert.equal(range.length, 1);
  assert.equal(range[0].against, invoice.id);
  assert.equal(preview(empty(), exportCsv(paid, 'transactions')).invalid, 1);
  const journal = parse(exportCsv(paid, 'journal', '2026-01-10', '2026-01-10'));
  assert.deepEqual(journal.map((r) => r.debit).sort(), ['0.00', '100.01']);
  const trial = parse(exportCsv(paid, 'trial', '2026-01-10', '2026-01-10'));
  assert.ok(trial.length > 2);
  const loss = parse(exportCsv(paid, 'profit', '2026-01-04', '2026-01-04'));
  assert.deepEqual(
    loss.map((r) => r.amount),
    ['0.00', '24.90', '-24.90'],
  );
  const balance = (to) =>
    parse(exportCsv(paid, 'outstanding', '', to)).find((r) => r.type === 'invoice').outstanding;
  assert.equal(balance('2026-01-09'), '320.00');
  assert.equal(balance('2026-01-10'), '219.99');
  assert.throws(() => exportCsv(paid, 'no-such-report'));
});

test('Invalid items stay out of the preview payload and do not reserve references', () => {
  const text = [
    'date,type,party,reference,amount,items',
    '2026-01-01,invoice,Client,AB-1,12,notJSON',
    '2026-01-01,invoice,Client,AB-1,12,[[[1]]]',
    '2026-01-01,invoice,Client,AB-1,12,[]',
  ].join('\n');
  const p = preview(empty(), text);
  assert.deepEqual([p.valid, p.duplicates, p.invalid], [1, 0, 2]);
  assert.deepEqual(p.rows[1].entry.items, []);
  assert.equal(p.rows[2].issue, '');
});

test('Manual imports preserve literal apostrophes, exported data preserves cent precision', () => {
  const text = "date,type,description,amount\n2026-01-01,income,'-manual,999999999999.99";
  const row = preview(empty(), text).rows[0];
  assert.equal(row.entry.description, "'-manual");
  const result = exportCsv(append(empty(), row.entry), 'transactions');
  assert.equal(parse(result)[0].amount, '999999999999.99');
  assert.equal(preview(empty(), result).rows[0].entry.description, "'-manual");
});
