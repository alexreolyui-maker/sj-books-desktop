'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { headers, transform } = require('./app/mapping');
const { preview, exportCsv } = require('./app/csv');
const { newBook, Store } = require('./app/store');
const { appendMany, report } = require('./app/ledger');
const fresh = () => newBook({ name: 'Sample & Co.', currency: 'MYR' });
const source = [
  'Doc Date;Doc Type;Doc No;Company Name;Net Amount;Due Date;Currency;Record ID;Memo;Category',
  '31/01/2024;START;OB;;1.234,56;;MYR;01;Start;',
  '01/02/2024;SALE;INV-1;Fictional Studio;350,75;29/02/2024;MYR;02;Logo design;Design',
  '02/02/2024;PUR;BILL-1;Paper House;55,60;1/3/2024;MYR;03;Materials;Supplies',
  '03/02/2024;IN;CS-1;Walk-in;15,00;;MYR;04;Tea;Sales',
  '04/02/2024;OUT;PV-1;Print House;3,10;;MYR;05;Copies;Printing',
].join('\r\n');
const mapping = {
  columns: {
    date: 0,
    type: 1,
    reference: 2,
    party: 3,
    amount: 4,
    due: 5,
    currency: 6,
    id: 7,
    description: 8,
    category: 9,
  },
  types: [
    ['START', 'opening'],
    ['SALE', 'invoice'],
    ['PUR', 'bill'],
    ['IN', 'income'],
    ['OUT', 'expense'],
  ],
  dateFormat: 'dmy',
  amountFormat: 'comma',
};
const simple = {
  columns: { date: 0, amount: 1 },
  fixedType: 'expense',
  dateFormat: 'ymd',
  amountFormat: 'dot',
};
const mapped = (text = source, map = mapping, book = fresh()) => preview(book, transform(text, map));

test('reports the separator, count, examples and distinct labels without returning raw CSV rows', () => {
  const meta = headers('\ufeff' + source + '\r\n');
  assert.equal(meta.separator, ';');
  assert.equal(meta.count, 5);
  assert.deepEqual(meta.columns[1].values, ['START', 'SALE', 'PUR', 'IN', 'OUT']);
  assert.equal(meta.columns[3].example, 'Fictional Studio');
  assert.equal(meta.columns[3].values, null);
  assert.equal(meta.columns[4].name, 'Net Amount');
  assert(!Object.hasOwn(meta, 'rows'));
  const long = 'x'.repeat(1500);
  const { columns } = headers('Day,Notes\n2026-01-01,' + long);
  assert.equal(columns[1].values, null);
  assert.equal(columns[1].example.length, 49);
  assert(!JSON.stringify(columns).includes(long));
});

test('custom coded transactions map to all five supported types with exact decimal and date conversion', () => {
  const result = mapped();
  assert.deepEqual([result.valid, result.invalid, result.duplicates], [5, 0, 0]);
  const entries = result.rows.map((r) => r.entry);
  assert.deepEqual(
    entries.map((e) => e.type),
    ['opening', 'invoice', 'bill', 'income', 'expense'],
  );
  assert.deepEqual(
    entries.map((e) => e.amount),
    [123456, 35075, 5560, 1500, 310],
  );
  assert.deepEqual(
    entries.map((e) => e.sourceId),
    ['01', '02', '03', '04', '05'],
  );
  assert.equal(entries[1].date, '2024-02-01');
  assert.equal(entries[1].due, '2024-02-29');
  assert.equal(entries[2].due, '2024-03-01');
  const totals = report(appendMany(fresh(), entries));
  assert.equal(totals.receivable, 35075);
  assert.equal(totals.payable, 5560);
  assert.equal(totals.income, 36575);
  assert.equal(totals.expense, 5870);
  assert.equal(totals.cash, 124646);
});

test('staging uses the standard Store confirmation token, duplicate checks and rejection of corrected data', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const first = store.insert(fresh());
  const key = { id: first.book.id, rev: first.rev };
  const initial = store.preview(key, transform(source, mapping));
  assert.equal(initial.valid, 5);
  assert.deepEqual(store.state(), first);
  const saved = store.apply({ ...key, token: initial.token });
  assert.throws(() => store.apply({ ...key, token: initial.token }));
  const current = { ...key, rev: saved.rev };
  const replay = store.preview(current, transform(source, mapping));
  assert.equal(replay.duplicates, 5);
  assert.equal(replay.valid, 0);
  const changed = store.preview(current, transform(source.replace('350,75', '375,00'), mapping));
  assert.equal(changed.invalid, 1);
  assert.equal(changed.duplicates, 4);
  assert.match(changed.rows[1].issue, /ID has different/);
  assert.throws(() => store.apply({ ...current, token: changed.token }));
  assert.deepEqual(store.state(), saved);
});

test('one transaction type per file with custom indexes, UTF-8, quoted text and leading zero IDs', () => {
  for (const sep of [',', ';', '\t', '|']) {
    const text = [
      ['When', 'Amount', 'Name', 'Memo', 'Row ID'],
      ['2024.2.9', '"1,201.02"', 'Éclair 王', '"Hello, ""Bee"""', '00045'],
    ]
      .map((c) => c.join(sep))
      .join('\n');
    const result = mapped(text, {
      ...simple,
      columns: { date: 0, amount: 1, party: 2, description: 3, id: 4 },
    });
    assert.equal(result.valid, 1);
    const entry = result.rows[0].entry;
    assert.equal(entry.type, 'expense');
    assert.equal(entry.amount, 120102);
    assert.equal(entry.party, 'Éclair 王');
    assert.equal(entry.description, 'Hello, "Bee"');
    assert.equal(entry.date, '2024-02-09');
    assert.equal(entry.sourceId, '00045');
  }
});

test('explicit date orders handle ambiguous values, and invalid dates remain visible in preview', () => {
  const text = 'Date,Amount\n03/04/2024,3.40\n02/30/2024,3.50';
  const us = mapped(text, { ...simple, dateFormat: 'mdy' });
  assert.equal(us.rows[0].entry.date, '2024-03-04');
  assert.equal(us.invalid, 1);
  assert.match(us.rows[1].issue, /valid date/);
  assert.equal(mapped(text, { ...simple, dateFormat: 'dmy' }).rows[0].entry.date, '2024-04-03');
  assert.throws(() => mapped(text, simple), /row 2/);
  assert.throws(() => mapped('Date,Amount\n01-01-24,10', { ...simple, dateFormat: 'dmy' }), /four-digit/);
});

test('incorrect currency, negative, decorated or imprecise amounts fail normal validation', () => {
  const text =
    'Date;Cost;CCY\n2026-01-01;-10;MYR\n2026-01-01;10.001;MYR\n2026-01-01;RM 10;MYR\n2026-01-01;15;USD\n2026-01-02;0.09;MYR';
  const result = mapped(text, { ...simple, columns: { ...simple.columns, currency: 2 } });
  assert.equal(result.invalid, 4);
  assert.equal(result.valid, 1);
  assert.match(result.rows[3].issue, /Currency/);
  assert.equal(result.rows[4].entry.amount, 9);
  assert.equal(mapped('D;A\n2026-01-01;12,345', { ...simple, amountFormat: 'comma' }).invalid, 1);
});

test('multiline and ignored cells preserve original review row numbers, including blank source lines', () => {
  const text =
    '\nDay,Amount,Unused,Notes\n\n2024-01-01,1,"hidden\ntext","outer\nrow"\n\n2024-01-02,2,x,final\n';
  const result = mapped(text, { ...simple, columns: { ...simple.columns, description: 3 } });
  assert.equal(result.valid, 2);
  assert.deepEqual(
    result.rows.map((r) => r.line),
    [4, 8],
  );
  assert.equal(result.rows[0].entry.description, 'outer\nrow');
});

test('type labels use exact string matching, including names of JS properties and HTML-like text', () => {
  const text = 'D,A,Code,Party\n2024-01-01,1,__proto__,=1+2\n2024-01-02,2,constructor,<Demo>';
  const result = mapped(text, {
    columns: { date: 0, amount: 1, type: 2, party: 3 },
    types: [
      ['__proto__', 'expense'],
      ['constructor', 'income'],
    ],
    dateFormat: 'ymd',
    amountFormat: 'dot',
  });
  assert.equal(result.valid, 2);
  assert.deepEqual(
    result.rows.map((r) => r.entry.party),
    ['=1+2', '<Demo>'],
  );
  const csv = exportCsv(
    appendMany(
      fresh(),
      result.rows.map((r) => r.entry),
    ),
    'transactions',
  );
  assert.match(csv, /"'=1\+2"/);
  assert.throws(() => headers(csv), /SJ Books export/);
});

test('rejects incomplete mappings, unsupported types, duplicate use and invalid column positions', () => {
  for (const columns of [
    { date: 0 },
    { amount: 4 },
    { amount: '4', date: 0 },
    { date: 0, amount: 0 },
    { date: 0, amount: -1 },
    { date: 0, amount: 10 },
    { date: 0, amount: 4, against: 3 },
  ])
    assert.throws(() => transform(source, { ...simple, columns }));
  for (const types of [
    [],
    null,
    [...mapping.types.slice(1), ['x', 'expense']],
    [...mapping.types.slice(1), ['SALE', 'income']],
    [...mapping.types.slice(1), ['START', 'payment']],
  ])
    assert.throws(() => transform(source, { ...mapping, types }));
  for (const patch of [{ dateFormat: 'auto' }, { amountFormat: 'unknown' }, { columns: null }])
    assert.throws(() => transform(source, { ...mapping, ...patch }));
  assert.throws(() => transform(source, { ...simple, fixedType: 'receipt' }));
  assert.throws(() => transform(source.replace('SALE', ''), mapping), /blank/);
});

test('limits, ambiguous headings and malformed source structures fail before staging', () => {
  for (const bad of [
    '',
    'D,A',
    'D,D\n1,2',
    'D, d\n1,2',
    'D,\n1,2',
    'D;A,B\n1,2,3',
    'D,A\n1,2,3',
    'D,A\n1,"broken',
    'D,A\n1,\0',
    'D,A\n1,\ufffd',
    'D,A\n' + '1,2\n'.repeat(2001),
    'x'.repeat(2 * 1024 * 1024 + 1),
  ])
    assert.throws(() => headers(bad));
  const text = 'D,A,Code\n' + Array.from({ length: 33 }, (_, i) => '2024-01-01,10,Code' + i).join('\n');
  assert.equal(headers(text).columns[2].values, null);
  assert.throws(
    () => transform(text, { ...simple, columns: { ...simple.columns, type: 2 }, types: [] }),
    /32/,
  );
});
