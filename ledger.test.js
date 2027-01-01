'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseMoney, append, appendMany, createAppender, validate, report } = require('./app/ledger');

const first = '2026-02-01',
  last = '2026-02-28';
const book = (entries = []) => ({
  id: 'workshop-1',
  name: 'Sample Workshop',
  currency: 'MYR',
  address: '12 Example Road',
  registration: '',
  email: '',
  created: '2026-01-01T00:00:00.000Z',
  entries,
});
function row(id, type, amount, date = first, extra = {}) {
  return { id, type, amount, date, ...extra };
}
const opening = row('a', 'opening', 100000, '2026-01-01');
const invoice = row('i', 'invoice', 27010, first, {
  reference: 'INV-001',
  party: 'Sample Customer',
  due: last,
  items: [{ description: 'Service', qty: 2, price: 13505 }],
});
const bill = row('b', 'bill', 6000, first, {
  reference: 'BILL-001',
  party: 'Sample Supplier',
  category: 'Materials',
});
const receipt = row('r', 'receipt', 10000, '2026-02-03', { against: 'i' });
const payment = row('p', 'payment', 6000, '2026-02-04', { against: 'b' });
const undo = (against, date = last) => ({ id: 'u-' + against, type: 'reversal', date, against });
const mixed = [
  opening,
  invoice,
  bill,
  receipt,
  payment,
  row('c', 'income', 1025, last),
  row('d', 'expense', 648, last),
];

function balanced(summary) {
  const debit = summary.trial.reduce((sum, line) => sum + line.debit, 0);
  const credit = summary.trial.reduce((sum, line) => sum + line.credit, 0);
  assert.equal(debit, credit);
  assert.equal(
    summary.lines.reduce((sum, line) => sum + line.debit - line.credit, 0),
    0,
  );
  assert.equal(summary.cash + summary.receivable, summary.payable + summary.equity);
}

test('parses strings exactly without floating point and rejects ambiguous formats', () => {
  for (const [input, cents] of [
    ['0', 0],
    ['.8', 80],
    ['0.01', 1],
    ['  23.34 ', 2334],
    ['1,000.21', 100021],
    ['999,999,999,999.99', 99999999999999],
  ])
    assert.equal(parseMoney(input), cents);
  for (const bad of [
    '',
    ' ',
    '.',
    '1.',
    '1,00',
    '1,3.00',
    '1,00,123',
    '1e6',
    '1.123',
    '1.10junk',
    '1000000000000.00',
    '0x20',
    '-.1',
    '-1',
    '+1',
    'NaN',
    1.1,
    undefined,
    null,
    {},
    [],
  ]) {
    assert.throws(() => parseMoney(bad));
  }
});

test('append is immutable, normalized and JSON-restorable', () => {
  const src = { ...book(), name: ' Workshop ', currency: 'myr', color: 'blue' };
  const input = structuredClone(invoice);
  const out = append(src, input);
  assert.equal(out.name, 'Workshop');
  assert.equal(out.color, 'blue');
  assert.equal(out.currency, 'MYR');
  assert.equal(out.entries[0].category, 'Sales');
  assert.equal(out.entries[0].description, '');
  assert.equal(src.entries.length, 0);
  assert.equal(src.name, ' Workshop ');
  assert.equal(input.category, undefined);
  input.items[0].price = 1;
  assert.equal(out.entries[0].items[0].price, 13505);
  const full = appendMany(book(), [
    ...mixed,
    undo('r'),
    undo('i'),
    undo('p'),
    undo('b'),
    undo('c'),
    undo('d'),
    undo('a', opening.date),
  ]);
  const snapshot = structuredClone(full);
  assert.deepEqual(validate(JSON.parse(JSON.stringify(full))), full);
  assert.deepEqual(
    report(full).trial.filter((l) => l.debit || l.credit),
    [],
  );
  assert.deepEqual(full, snapshot);
});

test('accrual totals and paired entries for paid, unpaid and immediate transactions', () => {
  const r = report(book(mixed));
  assert.deepEqual(r.open, { i: 17010, b: 0 });
  assert.equal(r.cash, 104377);
  assert.equal(r.receivable, 17010);
  assert.equal(r.payable, 0);
  assert.equal(r.income, 28035);
  assert.equal(r.expense, 6648);
  assert.equal(r.profit, 21387);
  assert.equal(r.equity, 121387);
  assert.equal(r.lines.length, 14);
  assert.deepEqual(
    r.lines.filter((l) => l.id === 'r'),
    [
      { id: 'r', date: receipt.date, account: 'Cash & bank', debit: 10000, credit: 0 },
      { id: 'r', date: receipt.date, account: 'Accounts receivable', debit: 0, credit: 10000 },
    ],
  );
  balanced(r);
  balanced(report(book([])));
});

test('reports include opening amounts in ending balances and isolate period activity', () => {
  const source = book([...mixed, undo('r', '2026-03-01'), undo('i', '2026-03-01')]);
  const early = report(source, '', '2026-01-31');
  assert.equal(early.cash, opening.amount);
  assert.equal(early.income, 0);
  assert.deepEqual(early.open, {});
  assert.deepEqual(early.reversed, []);
  const oneDay = report(source, receipt.date, receipt.date);
  assert.equal(oneDay.lines.length, 2);
  assert.equal(oneDay.cash, 110000);
  assert.equal(oneDay.receivable, 17010);
  assert.equal(oneDay.payable, 6000);
  assert.equal(oneDay.profit, 0);
  assert.deepEqual(oneDay.open, { i: 17010, b: 6000 });
  const march = report(source, '2026-03-01');
  assert.equal(march.income, -invoice.amount);
  assert.equal(march.expense, 0);
  assert.equal(march.receivable, 0);
  assert.equal(march.cash, 94377);
  assert.deepEqual(march.open, { i: 0, b: 0 });
  assert.deepEqual(march.reversed, ['r', 'i']);
  assert.equal(march.equity, 94377);
  assert.equal(march.lines.length, 4);
  for (const r of [early, oneDay, march]) balanced(r);
  assert.throws(() => report(source, last, first));
  assert.throws(() => report(source, '2026-02-29'));
});

test('settlements must match document, customer, chronology, and unpaid amount', () => {
  const initial = book([invoice, bill, receipt, payment]);
  for (const extra of [
    { ...receipt, id: 'n', against: 'missing' },
    { ...receipt, id: 'n', against: 'b' },
    { ...payment, id: 'n', against: 'i' },
    { ...payment, id: 'n' },
    { ...receipt, id: 'n', party: 'Wrong' },
    { ...receipt, id: 'n', amount: 17011 },
    { ...receipt, id: 'n', date: '2026-01-01' },
    { ...receipt, id: 'n', amount: 0 },
    { ...receipt, id: 'n', amount: -100 },
    { ...receipt, id: 'n', against: '' },
    { ...receipt, id: 'n', type: 'income' },
    undo('i'),
    undo('b'),
  ])
    assert.throws(() => append(initial, extra));
  const final = append(initial, { ...receipt, id: 'n', amount: 17010 });
  assert.equal(final.entries.at(-1).party, invoice.party);
  assert.equal(report(final).open.i, 0);
  assert.equal(report(final).income, invoice.amount);
});

test('reversals use the original amount and cannot be doubled or backdated into a settled period', () => {
  const src = book([invoice, receipt, undo('r')]);
  assert.equal(report(src).open.i, invoice.amount);
  for (const extra of [
    { ...undo('r'), id: 'again' },
    undo('u-r'),
    undo('i', '2026-02-27'),
    { ...undo('i'), amount: 1 },
    { ...receipt, id: 'again', amount: invoice.amount, date: '2026-02-27' },
  ])
    assert.throws(() => append(src, extra));
  const replacement = append(src, { ...receipt, id: 'n', amount: invoice.amount, date: last });
  assert.equal(report(replacement).open.i, 0);
  const reversed = append(src, undo('i'));
  assert.throws(() => append(reversed, { ...receipt, id: 'late' }));
  assert.throws(() => append(reversed, { ...invoice, id: 'reusedRef' }));
  assert.throws(() => append(book([invoice, receipt]), undo('r', first)));
});

test('appender does not reserve IDs or mutate balances on failure', () => {
  const src = book([]);
  const add = createAppender(src);
  const added = add(invoice);
  added.party = 'Changed';
  assert.throws(() => add({ ...receipt, amount: invoice.amount + 1 }));
  assert.equal(add(receipt).party, invoice.party);
  assert.throws(() => add({ ...receipt, id: 'n', amount: 17011 }));
  assert.equal(add({ ...receipt, id: 'n', amount: 17010 }).amount, 17010);
  assert.equal(src.entries.length, 0);
});

test('opening must be unique and predate activity, with an explicit reversal for corrections', () => {
  assert.throws(() => append(book([opening]), { ...opening, id: 'other' }));
  assert.throws(() => append(book([invoice]), { ...opening, date: last }));
  assert.throws(() => append(book([opening]), { ...invoice, date: '2025-12-31' }));
  const corrected = appendMany(book(), [
    opening,
    invoice,
    undo('a', opening.date),
    { ...opening, id: 'a2', amount: 70000 },
  ]);
  assert.equal(report(corrected).cash, 70000);
  assert.equal(report(corrected).equity, 70000 + invoice.amount);
});

test('rejects malformed restores, duplicate IDs, duplicate document references, mismatched items and invalid dates', () => {
  for (const invalid of [
    null,
    [],
    { ...book(), id: '__proto__' },
    { ...book(), currency: 'RM' },
    { ...book(), created: '2025-02-29T00:00:00.000Z' },
    { ...book(), name: ' ' },
    { ...book(), entries: {} },
  ]) {
    assert.throws(() => validate(invalid));
  }
  for (const changes of [
    { id: 'constructor' },
    { id: '__proto__' },
    { id: '' },
    { type: 'nonsense' },
    { party: ' ' },
    { reference: ' ' },
    { type: 'income' },
    { date: '2026-02-29' },
    { date: '2026-00-01' },
    { date: '2026-2-01' },
    { due: '2025-01-01' },
    { amount: 1.5 },
    { amount: 999999999999999 },
    { amount: NaN },
    { amount: '123' },
    { amount: 1 },
    { items: [{ description: 'x', qty: 0.5, price: 54020 }] },
    { items: [{ description: 'x', qty: 1, price: -27010 }] },
    { items: [{ description: '', qty: 1, price: 27010 }] },
    { items: [null] },
    { items: 'x' },
  ])
    assert.throws(() => validate(book([{ ...invoice, ...changes }])));
  assert.throws(() => validate(book([invoice, { ...invoice, id: 'other', reference: ' inv-001 ' }])));
  assert.throws(() => validate(book([bill, { ...bill, id: 'other', reference: 'bill-001' }])));
  assert.throws(() => validate(book([invoice, { ...bill, id: invoice.id }])));
  assert.doesNotThrow(() => validate(book([{ ...invoice, date: '2024-02-29' }])));
});

test('gross turnover is bounded before any inexact report accumulation', () => {
  const high = Array.from({ length: 90 }, (_, i) => row('a' + i, 'income', 99_999_999_999_999));
  assert.equal(report(book(high)).income, 8_999_999_999_999_910);
  assert.throws(() => append(book(high), row('b', 'income', 99_999_999_999_999)));
});

test('the two control accounts agree with open documents at every cut-off, including reversals', () => {
  const entries = [];
  for (let i = 1; i <= 20; i++) {
    const day = (n) => '2026-02-' + String(n).padStart(2, '0');
    const inv = { ...invoice, id: 'i' + i, reference: 'INV' + i, date: day(i) };
    const supplier = { ...bill, id: 'b' + i, reference: 'BILL' + i, date: day(i) };
    const r = { ...receipt, id: 'r' + i, date: day(i + 1), against: inv.id, amount: 500 * i };
    const p = { ...payment, id: 'p' + i, date: day(i + 2), against: supplier.id, amount: 300 * i };
    entries.push(inv, supplier, r, p);
    if (i % 2) entries.push(undo(r.id, day(i + 3)));
    if (i % 3 === 0) entries.push(undo(p.id, day(i + 3)), undo(supplier.id, day(i + 4)));
  }
  for (let day = 1; day <= 28; day++) {
    const r = report(book(entries), '', '2026-02-' + String(day).padStart(2, '0'));
    const openTotal = (type) =>
      entries.filter((e) => e.type === type).reduce((sum, e) => sum + (r.open[e.id] || 0), 0);
    assert.equal(r.receivable, openTotal('invoice'));
    assert.equal(r.payable, openTotal('bill'));
    balanced(r);
  }
});
