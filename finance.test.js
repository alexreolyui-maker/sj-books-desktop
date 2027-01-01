'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('./app/finance');
const L = require('./app/ledger');
const { Store, makeBackup, readBackup, newBook } = require('./app/store');
const Papa = require('./app/vendor/papaparse.min.js');

function demo() {
  const b = newBook({ name: 'Example', currency: 'MYR', start: '100.00', date: '2026-01-01' });
  return L.appendMany(b, [
    { id: 'sale', type: 'income', date: '2026-01-08', amount: 12505, category: 'Custom' },
    { id: 'rent', type: 'expense', date: '2026-01-10', amount: 3500, category: 'Rent' },
    {
      id: 'bill',
      type: 'bill',
      date: '2026-01-17',
      amount: 2600,
      party: 'Supplier',
      reference: 'B',
      category: 'Rent',
    },
    {
      id: 'doc',
      type: 'invoice',
      date: '2026-01-18',
      amount: 19800,
      due: '2026-01-30',
      reference: 'I',
      party: 'Customer',
      category: 'Custom',
    },
    { id: 'rcpt', type: 'receipt', date: '2026-01-20', amount: 4500, against: 'doc' },
    {
      id: 'ret',
      type: 'credit',
      date: '2026-01-31',
      amount: 800,
      against: 'doc',
      reference: 'C',
      description: 'Return',
    },
    { id: 'undo', type: 'reversal', date: '2026-02-03', against: 'rcpt', description: 'Cancelled' },
    { id: 'later', type: 'income', date: '2026-02-06', amount: 12505, category: 'Custom' },
  ]);
}
const bank = {
  action: 'statement',
  name: 'January',
  from: '2026-01-01',
  to: '2026-01-31',
  opening: '100',
  closing: '190.05',
  text: 'date,description,amount,reference\n2026-01-09,"Card, order",125.05,001\n2026-01-10,Office,-35,R',
};
const next = {
  action: 'statement',
  name: 'February',
  from: '2026-02-01',
  to: '2026-02-28',
  opening: '190.05',
  closing: '190.05',
  text: 'date,amount\n2026-02-02,45\n2026-02-03,-45',
};
const budget = { action: 'budget', month: '2026-01', kind: 'income', category: 'Custom', amount: '300' };
const asset = {
  action: 'asset',
  date: '2026-11-15',
  months: '3',
  name: 'Desk',
  reference: 'A1',
  cost: '102.30',
  residual: '2.30',
};
const match = (b, index, entryId, stmt = 0) =>
  F.apply(b, { action: 'match', recordId: b.finance.statements[stmt].id, index, entryId });

test('finance defaults and nonposting additions survive validated backup and restore', () => {
  const prior = demo();
  delete prior.finance;
  assert.deepEqual(F.normalize(prior), { budgets: [], statements: [], assets: [] });
  const report = L.report(prior);
  const b = match([asset, bank, budget].reduce(F.apply, prior), 0, 'sale');
  assert.equal(prior.finance, undefined);
  assert.deepEqual(L.report(b), report);
  assert.deepEqual(readBackup(makeBackup(b)).finance, b.finance);
  for (const bad of [null, {}, { ...b.finance, assets: null }, { ...b.finance, statements: [null] }])
    assert.throws(() => L.validate({ ...b, finance: bad }));
});

test('bank CSV accepts signed or split amounts, preserves duplicate lines and checks currency', () => {
  const parsed = F.parseStatement(bank.text, 'MYR');
  assert.deepEqual(
    parsed.map((r) => r.amount),
    [12505, -3500],
  );
  assert.equal(parsed[0].description, 'Card, order');
  assert.equal(parsed[0].reference, '001');
  assert.deepEqual(
    F.parseStatement(
      '\ufeffDate,Debit,Credit,Currency\r\n2024-02-29,"1,000.50",,myr\r\n2024-02-29,0,3,MYR',
      'MYR',
    ).map((r) => r.amount),
    [-100050, 300],
  );
  assert.equal(F.parseStatement('date,amount\n' + '2026-01-01,+10\n'.repeat(2000), 'MYR').length, 2000);
  for (const bad of [
    'date,amount\n' + '2026-01-01,1\n'.repeat(2001),
    'date,amount,date\n2026-01-01,1,2026-01-01',
    'date,amount\n2026-01-01,"1',
    'date,amount\n2026-02-29,1',
    'date,amount,other\n2026-01-01,1,a',
    'date,amount,currency\n2026-01-01,1,USD',
    'date,amount\n2026-01-01,0',
    'date,amount\n2026-01-01,1.001',
    'date,debit,credit\n2026-01-01,1,2',
    'date,debit,amount\n2026-01-01,1,1',
    'date,amount\n2026-01-01,1,extra',
    'date,amount\n2026-01-01,1e3',
  ])
    assert.throws(() => F.parseStatement(bad, 'MYR'));
});

test('statement period, running balance and duplicate import controls fail closed', () => {
  const b = F.apply(demo(), bank);
  for (const data of [
    bank,
    { ...next, from: '2026-02-02' },
    { ...next, to: '2026-02-02' },
    { ...next, opening: '10', closing: '10' },
    { ...next, closing: '125' },
    { ...next, recordId: b.finance.statements[0].id },
  ])
    assert.throws(() => F.apply(b, data));
  const two = F.apply(b, next);
  assert.throws(() => F.apply(two, { action: 'removeStatement', recordId: b.finance.statements[0].id }));
  assert.deepEqual(
    F.apply(two, { action: 'removeStatement', recordId: two.finance.statements[1].id }).finance,
    b.finance,
  );
  const negative = F.apply(demo(), { ...bank, opening: '-100', closing: '-9.95' });
  assert.equal(negative.finance.statements[0].closing, -995);
});

test('matches require unique signed cash movements, respect cutoffs and permit explicit unmatch', () => {
  const b = F.apply(demo(), bank);
  for (const id of ['rent', 'later', 'missing', 'doc', 'rcpt', 'ret', b.entries[0].id])
    assert.throws(() => match(b, 0, id));
  const one = match(b, 0, 'sale');
  assert.throws(() => match(one, 0, 'sale'));
  assert.throws(() => match(one, -1, 'sale'));
  const duplicate = F.apply(demo(), {
    ...bank,
    text: bank.text + '\n2026-01-10,Card,125.05,002',
    closing: '315.10',
  });
  assert.throws(() => match(match(duplicate, 0, 'sale'), 2, 'sale'), /only once/);
  assert.deepEqual(F.apply(one, { action: 'unmatch', index: 0, recordId: one.finance.statements[0].id }), b);
  const invalid = structuredClone(one);
  invalid.finance.statements[0].rows[0].entryId = 'rent';
  assert.throws(() => L.validate(invalid), /amount and direction/);
  invalid.finance.statements[0].rows[0].entryId = 'sale';
  invalid.finance.statements[0].closing++;
  assert.throws(() => L.validate(invalid), /closing/);
});

test('reconciliation reflects outstanding cash until cleared and retains historical cutoffs', () => {
  let b = match(match(F.apply(demo(), bank), 0, 'sale'), 1, 'rent');
  const first = b.finance.statements[0];
  const january = F.reconcile(b, L.report(b), first);
  assert.equal(january.balance, 23505);
  assert.equal(january.outstanding, 4500);
  assert.equal(january.difference, 0);
  assert.deepEqual(
    january.pending.map((e) => e.id),
    ['rcpt'],
  );
  b = match(match(F.apply(b, next), 0, 'rcpt', 1), 1, 'undo', 1);
  const february = F.reconcile(b, L.report(b), b.finance.statements[1]);
  assert.equal(february.unmatched.length, 0);
  assert.equal(february.outstanding, 12505);
  assert.equal(february.difference, 0);
  assert.equal(F.reconcile(b, L.report(b), first).outstanding, 4500);
  const wrong = F.apply(demo(), { ...bank, opening: '110', closing: '200.05' });
  const reconciliation = F.reconcile(wrong, L.report(wrong), wrong.finance.statements[0]);
  assert.equal(reconciliation.difference, -1000);
  assert.equal(reconciliation.unmatched.length, 2);
});

test('cash journal postings and refunds follow the actual ledger pair and its reversal', () => {
  let b = L.appendMany(demo(), [
    {
      type: 'journal',
      id: 'j',
      date: '2026-01-09',
      amount: 12505,
      dr: 'Cash & bank',
      cr: 'Equity · Funding',
      reference: 'J',
      description: 'Investment',
    },
    {
      type: 'refundOut',
      id: 'refund',
      date: '2026-01-10',
      amount: 3500,
      reference: 'F',
      description: 'Refund',
    },
  ]);
  b = match(match(F.apply(b, bank), 0, 'j'), 1, 'refund');
  assert.equal(F.reconcile(b, L.report(b), b.finance.statements[0]).unmatched.length, 0);
});

test('budgets group ledger movements by category, including accruals and reversals', () => {
  const b = F.apply(demo(), budget);
  const jan = F.budgets(b, L.report(b), '2026-01');
  assert.deepEqual(jan.income, { amount: 30000, actual: 31505 });
  assert.deepEqual(jan.expense, { amount: 0, actual: 6100 });
  assert.deepEqual(
    jan.rows.map((r) => r.variance),
    [1505, null],
  );
  assert.equal(F.budgets(b, L.report(b), '2026-02').income.actual, 12505);
  const corrected = L.append(b, { type: 'reversal', id: 'r', against: 'sale', date: '2026-02-15' });
  assert.equal(F.budgets(corrected, L.report(corrected), '2026-02').income.actual, 0);
  assert.throws(() => F.apply(b, budget), /already/);
  assert.throws(() => F.apply(b, { ...budget, month: '2026-13' }));
  const recordId = b.finance.budgets[0].id;
  const edit = F.apply(b, { ...budget, recordId, amount: '0' });
  assert.equal(edit.finance.budgets[0].amount, 0);
  assert.equal(F.apply(edit, { action: 'removeBudget', recordId }).finance.budgets.length, 0);
});

test('straight-line schedule distributes cents exactly, covers year boundaries and stops at residual', () => {
  const b = F.apply(demo(), asset);
  const a = b.finance.assets[0],
    schedule = F.schedule(a);
  assert.deepEqual(
    schedule.map((r) => r.month),
    ['2026-11', '2026-12', '2027-01'],
  );
  assert.deepEqual(
    schedule.map((r) => r.charge),
    [3333, 3334, 3333],
  );
  assert.equal(schedule.at(-1).value, 230);
  assert.equal(F.assetAt(a, '2026-10').active, false);
  assert.deepEqual(F.assetAt(a, '2027-02'), { active: true, value: 230, depreciation: 10000, charge: 0 });
  for (const months of [1, 2, 13, 60, 1200]) {
    const schedule = F.schedule({ ...a, cost: L.fields.MAX_AMOUNT, months });
    assert.equal(
      schedule.reduce((n, row) => n + row.charge, 0),
      L.fields.MAX_AMOUNT - a.residual,
    );
  }
  assert.throws(() => F.apply(b, { ...asset, reference: 'a1' }), /already/);
  for (const change of [
    { months: '0' },
    { months: '1.5' },
    { months: '1201' },
    { date: '9999-11-30' },
    { residual: '120' },
  ])
    assert.throws(() => F.apply(demo(), { ...asset, ...change }));
  assert.equal(F.apply(b, { action: 'removeAsset', recordId: a.id }).finance.assets.length, 0);
});

test('as-of ageing distinguishes no due date, overdue boundaries, credit and reversed receipts', () => {
  const b = demo();
  for (const [date, band, amount] of [
    ['2026-01-30', 0, 15300],
    ['2026-01-31', 1, 14500],
    ['2026-03-01', 1, 19000],
    ['2026-03-02', 2, 19000],
    ['2026-03-31', 2, 19000],
    ['2026-04-01', 3, 19000],
    ['2026-04-30', 3, 19000],
    ['2026-05-01', 4, 19000],
  ]) {
    const r = L.report(b, '', date);
    const a = F.ageing(b, r, date, 'invoice');
    assert.equal(a.total, r.receivable);
    assert.equal(a.totals[band], amount);
    assert.equal(a.overdue, band ? amount : 0);
    const bills = F.ageing(b, r, date, 'bill');
    assert.equal(bills.totals[5], r.payable);
    assert.equal(bills.overdue, 0);
  }
});

test('account drilldown keeps opening balances and ties out to closing trial balances', () => {
  const b = demo(),
    report = L.report(b);
  const chart = F.accounts(report, '2026-02-01');
  for (const a of chart) {
    const t = report.trial.find((t) => t.account === a.account);
    assert.equal(a.opening + a.debit - a.credit, a.balance);
    assert.equal(a.balance, t ? t.debit - t.credit : 0);
    if (a.lines.length) assert.equal(a.lines.at(-1).balance, a.balance);
  }
  const cash = chart.find((a) => a.account === F.cash);
  assert.equal(cash.opening, 23505);
  assert.equal(cash.balance, report.cash);
  assert.equal(F.accounts(report, '', '2026-01-31')[0].balance, 23505);
});

test('finance spreadsheet escapes untrusted text and exports exact money, including negatives', () => {
  const out = F.encode([['=1+1', ' \u200b@cmd', '-text', 'a,"b"', -1, 0, L.fields.MAX_AMOUNT]]);
  assert.deepEqual(Papa.parse(out, { delimiter: ',' }).data[0], [
    "'=1+1",
    "' \u200b@cmd",
    "'-text",
    'a,"b"',
    '-0.01',
    '0.00',
    '999999999999.99',
  ]);
  for (const row of [[], [[null]], [[1.5]], [[{}]], [['x'.repeat(5001)]]]) assert.throws(() => F.encode(row));
});

test('price calculation rounds up to meet margin and distinguishes markup and loss', () => {
  assert.equal(F.price(1000, 3000).target, 1429);
  assert.equal(F.price(1000, 3000, 1250).markup, 25);
  assert.equal(F.price(1000, 3000, 1250).margin, 20);
  assert.equal(F.price(1000, 3000, 950).profit, -50);
  assert.throws(() => F.price(1000, 10000));
});

test('store revision checks and failed statement import preserve prior finance data', () => {
  const s = new Store(':memory:');
  try {
    const initial = s.insert(demo());
    const request = { id: initial.book.id, rev: initial.rev, module: 'finance', payload: bank };
    const after = s.change(request);
    assert.equal(after.book.finance.statements.length, 1);
    assert.throws(() => s.change(request), /changed/);
    assert.throws(() => s.change({ ...request, rev: after.rev, payload: { ...next, closing: '1234' } }));
    assert.deepEqual(s.state().book.finance, after.book.finance);
    assert.equal(s.state().rev, after.rev);
    assert.deepEqual(s.state().report, initial.report);
  } finally {
    s.close();
  }
});
