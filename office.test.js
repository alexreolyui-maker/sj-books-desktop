'use strict';

// Real in-memory SQLite for the office workflows. On-disk tests use only
// newly-created temporary directories and fictional businesses.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store, newBook, readBackup, makeBackup } = require('./app/store');
const { workspaceFile } = require('./app/upgrade');
const ledger = require('./app/ledger');

const jan = '2024-01-10',
  close = '2024-01-31',
  feb = '2024-02-01';
const contact = 'Cedar & Pine';
const invoice = {
  type: 'invoice',
  party: contact,
  reference: 'INV-11',
  amount: '200.05',
  category: 'Services',
  date: jan,
};
const bill = {
  type: 'bill',
  party: contact,
  reference: 'B-3',
  amount: '125.02',
  category: 'Supplies',
  date: jan,
};
const journal = {
  type: 'journal',
  description: 'January rent',
  date: jan,
  reference: 'J-1',
  amount: '10.00',
  dr: 'Expense · Rent',
  cr: 'Cash & bank',
};
const template = {
  action: 'record',
  kind: 'template',
  label: 'Monthly rent',
  amount: '125',
  date: close,
  dr: 'Expense · Rent',
  cr: 'Cash & bank',
};
const lock = { action: 'lock', date: close, reason: 'January reconciled' };
const file = {
  name: 'Sample statement.pdf',
  content: Buffer.from('%PDF-1.4\n% fictional attachment\n%%EOF\n').toString('base64'),
};
const fresh = (options = {}) =>
  newBook({
    name: 'Paper Birch',
    currency: 'MYR',
    date: '2024-01-01',
    features: { cashier: true, invoices: true, deliveries: true },
    ...options,
  });
function office(t, options = {}) {
  const store = new Store(':memory:');
  t.after(() => store.close());
  store.insert(fresh(options));
  const state = () => store.state();
  const token = () => {
    const { book, rev } = state();
    return { id: book.id, rev };
  };
  const post = (entry) => store.post({ ...token(), entry }).book.entries.at(-1);
  const reverse = (e, date = feb) =>
    post({ type: 'reversal', date, against: e.id, description: 'Correct test posting' });
  const change = (payload, module = 'controls') => store.change({ ...token(), module, payload });
  const reject = (fn, match) => {
    const before = state();
    assert.throws(fn, match);
    assert.deepEqual(state(), before, 'Failed actions must preserve records, balances, audit and revision');
  };
  return { store, state, token, post, reverse, change, reject };
}
function sum(r, expected) {
  for (const [name, value] of Object.entries(expected)) assert.equal(r[name], value, name);
  assert.equal(r.totalAssets, r.totalDebts + r.equity);
  assert.equal(
    r.trial.reduce((n, l) => n + l.debit - l.credit, 0),
    0,
  );
  assert.equal(
    r.lines.reduce((n, l) => n + l.debit - l.credit, 0),
    0,
  );
}
function offset(office) {
  const inv = office.post(invoice),
    due = office.post(bill);
  return {
    action: 'contra',
    invoice: inv.id,
    bill: due.id,
    date: close,
    reference: 'C-01',
    description: 'Agreed offset',
    amount: '25.02',
  };
}

test('journals post both sides, classify assets and liabilities, and reverse in the correct period', (t) => {
  const { state, post, reverse } = office(t, { start: '500.00' });
  post({
    ...journal,
    reference: 'LOAN',
    description: 'Loan drawdown',
    amount: '250',
    dr: 'Cash & bank',
    cr: 'Liability · Loan',
  });
  post({ ...journal, reference: 'PLANT', description: 'Printer', amount: '180', dr: 'Asset · Equipment' });
  const depreciation = post({
    ...journal,
    reference: 'DEPR',
    description: 'Equipment depreciation',
    amount: '15',
    dr: 'Expense · Depreciation',
    cr: 'Asset · Accumulated depreciation',
  });
  post({
    ...journal,
    reference: 'FEE',
    amount: '10',
    description: 'Accrued fee',
    dr: 'Asset · Accrued revenue',
    cr: 'Income · Service fees',
  });
  post({
    ...journal,
    reference: 'BANK',
    amount: '5',
    description: 'Bank charges',
    dr: 'Expense · Bank fees',
  });
  const r = state().report;
  sum(r, {
    cash: 56500,
    receivable: 0,
    payable: 0,
    income: 1000,
    expense: 2000,
    profit: -1000,
    totalAssets: 74000,
    totalDebts: 25000,
    equity: 49000,
  });
  assert.deepEqual(Object.fromEntries(r.assets), {
    'Asset · Equipment': 18000,
    'Asset · Accumulated depreciation': -1500,
    'Asset · Accrued revenue': 1000,
  });
  assert.deepEqual(r.debts, [['Liability · Loan', 25000]]);
  assert.deepEqual(
    r.lines
      .filter((l) => l.id === depreciation.id)
      .map(({ account, debit, credit }) => [account, debit, credit]),
    [
      [depreciation.dr, 1500, 0],
      [depreciation.cr, 0, 1500],
    ],
  );
  reverse(depreciation);
  assert.deepEqual(ledger.report(state().book, '', close), r);
  sum(ledger.report(state().book, feb), {
    cash: 56500,
    income: 0,
    expense: -1500,
    profit: 1500,
    totalAssets: 75500,
    totalDebts: 25000,
    equity: 50500,
  });
});

test('journal input must have one valid debit, a different credit, an exact positive amount and explanation', (t) => {
  const { post, reject } = office(t);
  for (const patch of [
    { dr: '' },
    { cr: '' },
    { dr: journal.cr },
    { dr: 'Accounts receivable' },
    { cr: 'Accounts payable' },
    { dr: 'Contra clearing' },
    { dr: 'Asset · ' },
    { dr: 'Unknown · Equipment' },
    { cr: ['Cash & bank'] },
    { amount: '0' },
    { amount: '10.001' },
    { amount: '-1' },
    { amount: undefined, debit: '15', credit: '7' },
    { reference: ' ' },
    { description: '' },
    { against: 'wrong' },
  ])
    reject(() => post({ ...journal, ...patch }));
  post(journal);
  reject(() => post({ ...journal, reference: ' j-1 ' }), /already/);
});

test('credit and debit notes reduce their original category and outstanding balance without touching cash', (t) => {
  const { post, state, reverse, reject } = office(t);
  const inv = post(invoice),
    payable = post(bill);
  const credit = {
    type: 'credit',
    date: close,
    reference: 'CN-01',
    description: 'Partial return',
    category: 'Wrong',
    against: inv.id,
    amount: '50.05',
  };
  const debit = { ...credit, type: 'debit', reference: 'DN-01', against: payable.id, amount: '25.02' };
  const cn = post(credit),
    dn = post(debit);
  assert.equal(cn.category, 'Services');
  assert.equal(dn.category, 'Supplies');
  assert.equal(cn.party, contact);
  const r = state().report;
  sum(r, {
    cash: 0,
    receivable: 15000,
    payable: 10000,
    income: 15000,
    expense: 10000,
    profit: 5000,
    equity: 5000,
  });
  assert.deepEqual(r.open, { [inv.id]: 15000, [payable.id]: 10000 });
  for (const invalid of [
    credit,
    debit,
    { ...credit, reference: 'C2', amount: '150.01' },
    { ...debit, reference: 'D2', amount: '100.01' },
    { ...credit, against: payable.id },
    { ...debit, against: inv.id },
    { ...debit, reference: 'D2', party: 'Wrong contact' },
    { ...debit, description: '', reference: 'D3' },
    { ...credit, reference: 'C3', date: '2024-01-01' },
  ])
    reject(() => post(invalid));
  reject(() => reverse(inv), /Reverse all/);
  post({ type: 'receipt', date: close, against: inv.id, amount: '150' });
  post({ type: 'payment', date: close, against: payable.id, amount: '100' });
  sum(state().report, { cash: 5000, receivable: 0, payable: 0, profit: 5000 });
  reverse(cn);
  reverse(dn);
  sum(state().report, {
    cash: 5000,
    receivable: 5005,
    payable: 2502,
    income: 20005,
    expense: 12502,
    profit: 7503,
  });
  reject(() => post({ ...credit, reference: 'C4', amount: '25', date: close }), /overpay/);
});

test('cash refunds reverse the correct direction and cannot also settle a bill or invoice', (t) => {
  const { post, state, reverse, reject } = office(t);
  post({ type: 'income', date: jan, amount: '100' });
  post({ type: 'expense', date: jan, amount: '40' });
  const give = {
    type: 'refundOut',
    amount: '15.02',
    description: 'Refund customer',
    reference: 'R-1',
    date: close,
    party: contact,
  };
  const take = {
    ...give,
    type: 'refundIn',
    amount: '10.01',
    description: 'Supplier refund',
    reference: 'R-2',
  };
  const paid = post(give),
    received = post(take);
  sum(state().report, { cash: 5499, income: 8498, expense: 2999, profit: 5499, payable: 0, receivable: 0 });
  reject(() => post(give), /already/);
  reject(() => post({ ...take, reference: '' }));
  reject(() => post({ ...take, against: paid.id, reference: 'R-3' }), /linked/);
  reverse(received);
  reverse(paid);
  sum(state().report, { cash: 6000, profit: 6000, income: 10000, expense: 4000 });
  sum(ledger.report(state().book, feb), { profit: 501, income: 1502, expense: 1001 });
});

test('contra saves one balanced pair, reduces both open balances and reverses both halves together', (t) => {
  const o = office(t);
  const payload = offset(o),
    initial = o.state();
  const state = o.change(payload);
  assert.equal(state.rev, initial.rev + 1);
  const [a, b] = state.book.entries.slice(-2);
  assert.equal(a.type, 'contraIn');
  assert.equal(b.type, 'contraOut');
  assert(a.offset && a.offset === b.offset);
  assert.equal(a.amount, b.amount);
  assert.equal(state.book.controls.audit.length, 3);
  sum(state.report, {
    cash: 0,
    receivable: 17503,
    payable: 10000,
    income: 20005,
    expense: 12502,
    profit: 7503,
  });
  const clearing = state.report.trial.find((r) => r.account === 'Contra clearing');
  assert.equal((clearing?.debit || 0) - (clearing?.credit || 0), 0);
  o.reverse(b);
  const undone = o.state();
  assert.deepEqual(
    undone.book.entries
      .slice(-2)
      .map((e) => e.against)
      .sort(),
    [a.id, b.id].sort(),
  );
  sum(undone.report, { cash: 0, receivable: 20005, payable: 12502, profit: 7503 });
  assert.deepEqual(ledger.report(undone.book, '', close), state.report);
  o.reject(() => o.reverse(a), /already/);
});

test('contra rejects single legs, overapplication, unequal dates, mismatched contacts and partial undo', (t) => {
  const o = office(t);
  const data = offset(o);
  const other = o.post({ ...bill, party: 'Unrelated company' });
  o.reject(() => o.change({ ...data, bill: other.id }), /contact/);
  o.reject(() => o.change({ ...data, amount: '125.03' }), /balance/);
  o.reject(() => o.change({ ...data, amount: '0' }));
  o.reject(() => o.change({ ...data, date: '2024-01-01' }));
  o.reject(() => o.post({ ...data, type: 'contraIn', against: data.invoice }), /Contra/);
  const { book } = o.change(data);
  for (const mutate of [
    (b) => b.entries.pop(),
    (b) => b.entries.at(-1).amount++,
    (b) => (b.entries.at(-1).date = feb),
    (b) => (b.entries.at(-2).offset = 'other-pair'),
    (b) => b.entries.push({ id: 'half', type: 'reversal', date: feb, against: b.entries.at(-1).id }),
  ]) {
    const broken = structuredClone(book);
    mutate(broken);
    assert.throws(() => ledger.validate(broken), /contra/i);
  }
});

test('an offset reference cannot be silently replayed or changed on only one side', (t) => {
  const o = office(t),
    payload = offset(o);
  const { book } = o.change(payload);
  o.reject(() => o.change({ ...payload, reference: ' c-01 ' }));
  book.entries.at(-1).reference = 'another-reference';
  assert.throws(() => ledger.validate(book));
});

test('locks reject same-day and older journal, correction, CSV, stock and document changes atomically', (t) => {
  const o = office(t);
  const inv = o.post(invoice);
  const order = o.store.delivery({
    ...o.token(),
    order: {
      reference: 'DO-01',
      date: jan,
      party: contact,
      items: [{ description: 'Tea', qty: 1, price: '10' }],
    },
  }).book.orders[0];
  o.reject(() => o.change({ ...lock, reason: ' ' }));
  o.change(lock);
  o.reject(() => o.change(lock));
  o.reject(() => o.post({ ...journal, date: close }), /locked/);
  o.reject(() => o.reverse(inv, close), /locked/);
  o.reject(() => o.store.cancelDelivery({ ...o.token(), orderId: order.id }), /locked/);
  o.reject(
    () =>
      o.change(
        {
          action: 'create',
          kind: 'quotes',
          date: jan,
          reference: 'Q-01',
          party: contact,
          items: [{ description: 'Tea', qty: 1, price: '10' }],
        },
        'documents',
      ),
    /locked/,
  );
  o.reject(
    () =>
      o.change(
        {
          action: 'item',
          name: 'Tea',
          code: 'TEA',
          unit: 'box',
          opening: '2',
          minimum: '0',
          date: jan,
          location: 'Main',
        },
        'directory',
      ),
    /locked/,
  );
  const preview = o.store.preview(
    o.token(),
    'date,type,amount,description\n2024-02-04,expense,6.40,Tea\n2024-01-31,income,10.00,Fee\n',
  );
  assert.equal(preview.valid, 2);
  o.reject(() => o.store.apply({ ...o.token(), token: preview.token }), /locked/);
  o.post({ type: 'receipt', against: inv.id, date: feb, amount: '100' });
  o.store.convertDelivery({ ...o.token(), orderId: order.id, date: feb, reference: 'INV-2' });
  sum(o.state().report, { cash: 10000, receivable: 11005, income: 21005 });
  o.reject(() => o.change({ action: 'lock', date: '', reason: '' }));
  o.change({ action: 'lock', date: '', reason: 'Additional January detail' });
  o.post(journal);
  assert.equal(o.state().book.controls.locked, '');
  const notes = o
    .state()
    .book.controls.audit.map((r) => r.detail)
    .join(' ');
  assert.match(notes, /January reconciled/);
  assert.match(notes, /Additional January detail/);
});

test('monthly journal approval preserves month-end, stops duplicate posts, and pauses without deleting history', (t) => {
  const o = office(t);
  const item = o.change(template).book.controls.records[0];
  const post = (date, reference) => o.change({ action: 'repeat', recordId: item.id, date, reference });
  assert.equal(o.state().book.entries.length, 0);
  const first = post(close, 'R-01');
  assert.equal(first.book.controls.records[0].date, '2024-02-29');
  o.reject(() => post(close, 'R-02'));
  o.reject(() => post('2024-02-29', 'R-01'));
  const second = post('2024-02-29', 'R-02');
  assert.equal(second.book.controls.records[0].date, '2024-03-31');
  sum(second.report, { cash: -25000, expense: 25000, profit: -25000 });
  o.change({ action: 'toggle', recordId: item.id });
  o.reject(() => post('2024-03-31', 'R-03'));
  o.change({ action: 'toggle', recordId: item.id });
  assert.equal(post('2024-03-31', 'R-03').book.controls.records[0].date, '2024-04-30');
});

test('a journal template cannot accept a reserved account or replace its schedule anchor with free text', (t) => {
  const o = office(t);
  o.reject(() => o.change({ ...template, dr: 'Accounts receivable' }));
  const item = o.change({ ...template, date: '2024-01-01', detail: '-9' }).book.controls.records[0];
  const next = o.change({ action: 'repeat', recordId: item.id, date: item.date, reference: 'R-01' });
  assert.equal(next.book.controls.records[0].date, '2024-02-01');
});

test('per-company settings and registers survive restore without changing any ledger balance', (t) => {
  const o = office(t);
  const preferences = {
    action: 'settings',
    terms: '14',
    invoice: 'SALE-',
    bill: 'SUP-',
    cash: 'POS-',
    delivery: 'SHIP-',
    footer: 'Thank you!',
  };
  o.change(preferences);
  for (const bad of [
    { invoice: '../bad' },
    { terms: '3.5' },
    { terms: '3651' },
    { cash: '=1+2' },
    { footer: 'a'.repeat(501) },
  ])
    o.reject(() => o.change({ ...preferences, ...bad }));
  for (const kind of [
    'cheque',
    'transfer',
    'project',
    'agent',
    'area',
    'team',
    'tax',
    'currency',
    'term',
    'note',
  ])
    o.change({
      action: 'record',
      kind,
      date: jan,
      label: 'Sample ' + kind,
      amount: '15.09',
      detail: 'Review later',
    });
  o.reject(() =>
    o.change({ action: 'record', kind: 'cheque', date: jan, label: 'Invalid cheque', amount: '0' }),
  );
  o.reject(() => o.change({ action: 'record', kind: 'unknown', date: jan, label: 'Invalid record' }));
  const { book, report } = o.state();
  assert.equal(book.controls.settings.terms, 14);
  assert.equal(book.controls.settings.footer, 'Thank you!');
  assert.equal(book.controls.records.length, 10);
  assert.equal(book.controls.records[0].amount, 1509);
  assert.equal(report.lines.length, 0);
  assert.deepEqual(readBackup(makeBackup(book)), book);
  const other = o.store.insert(fresh({ name: 'Other business' }));
  assert.deepEqual(other.book.controls.records, []);
  assert.equal(other.book.controls.settings.invoice, 'INV-');
  assert.equal(other.book.controls.settings.terms, 30);
});

test('attachments upload, link, unlink and restore as independent business-local copies', (t) => {
  const o = office(t);
  const e = o.post(invoice);
  const result = o.store.attach(o.token(), file);
  const item = result.book.controls.files[0];
  assert.equal(item.entryId, '');
  assert.equal(item.content, file.content);
  assert.equal(item.name, file.name);
  const link = { action: 'link', fileId: item.id, entryId: e.id };
  const linked = o.change(link);
  assert.equal(linked.book.controls.files[0].entryId, e.id);
  assert.deepEqual(linked.report, result.report);
  const restored = readBackup(makeBackup(linked.book));
  assert.deepEqual(restored.controls.files, linked.book.controls.files);
  assert.equal(o.change({ ...link, entryId: '' }).book.controls.files[0].entryId, '');
  o.reject(() => o.change({ ...link, fileId: 'absent' }));
  o.reject(() => o.change({ ...link, entryId: 'another-company' }));
  assert.equal(o.store.insert(fresh({ name: 'Other company' })).book.controls.files.length, 0);
  o.reject(() => o.change(link));
  o.reject(() => o.store.attach({ ...o.token(), entryId: e.id }, file));
});

test('attachment validation rejects unsafe names, file mismatches, oversized data and broken backup links', (t) => {
  const o = office(t);
  const max = Buffer.alloc(2 * 1024 * 1024 + 1);
  max.write('%PDF-');
  for (const bad of [
    { name: '../paper.pdf' },
    { name: 'a\\b.pdf' },
    { name: 'folder:file.pdf' },
    { name: 'letter.html' },
    { name: 'wrong.png' },
    { content: '***' },
    { content: '' },
    { content: max.toString('base64') },
  ])
    o.reject(() => o.store.attach(o.token(), { ...file, ...bad }));
  for (const [name, header] of [
    ['scan.PNG', '89504e470d0a1a0a'],
    ['receipt.jpg', 'ffd8ff'],
  ])
    o.store.attach(o.token(), { name, content: Buffer.from(header + '0000', 'hex').toString('base64') });
  const { book } = o.state();
  assert.equal(book.controls.files.length, 2);
  for (const mutate of [
    (c) => (c.files[1].id = c.files[0].id),
    (c) => (c.files[0].entryId = 'not-an-entry'),
    (c) => (c.files[1].name = 'invoice.pdf'),
    (c) => (c.files[0].content = '%%%bad'),
  ]) {
    const data = JSON.parse(makeBackup(book));
    mutate(data.book.controls);
    assert.throws(() => readBackup(reseal(data)));
  }
});

test('audit belongs to successful business revisions only, rejects stale writes and retains the original event', (t) => {
  const o = office(t);
  const old = o.token();
  const e = o.post(journal);
  const first = o.state().book.controls.audit.at(-1);
  assert.equal(first.ref, e.id);
  assert.match(first.detail, /J-1/);
  assert(Number.isFinite(Date.parse(first.at)));
  o.reject(() => o.store.post({ ...old, entry: { ...journal, reference: 'J-2' } }), /changed/);
  o.reject(() => o.post(journal), /already/);
  o.store.update({
    ...o.token(),
    profile: { address: 'Sample address', controls: { audit: [] }, audit: [] },
  });
  const audit = o.state().book.controls.audit;
  assert.equal(audit.length, 2);
  assert.deepEqual(audit[0], first);
  o.reverse(e);
  assert.equal(o.state().book.controls.audit.length, 3);
  assert.deepEqual(readBackup(makeBackup(o.state().book)).controls.audit, o.state().book.controls.audit);
});

test('invalid incidental audit fields cannot leave an unreadable book after a failed write', (t) => {
  const o = office(t);
  const prior = o.state();
  // An unrelated reference field is not part of this note. It may be
  // rejected or ignored but it must never poison the next book read.
  try {
    o.change({ action: 'record', kind: 'note', date: jan, label: 'Paper notes', reference: '\x00' });
  } catch {
    assert.deepEqual(o.state(), prior);
  }
  assert.deepEqual(ledger.validate(o.state().book), o.state().book);
});

function reseal(data) {
  const { sha256, ...body } = data;
  return JSON.stringify({ ...body, sha256: createHash('sha256').update(JSON.stringify(body)).digest('hex') });
}
function previous(schema) {
  const book = fresh({ start: '25.22', name: 'Book ' + schema });
  for (const key of ['controls', 'finance', 'documents', 'directory']) delete book[key];
  if (schema === 1)
    for (const key of ['businessType', 'features', 'orders', 'sales', 'demo']) delete book[key];
  else
    book.orders = [
      {
        id: 'ship',
        date: jan,
        reference: 'SHIP-01',
        party: contact,
        address: 'Sample address',
        description: 'Sample shipment',
        amount: 645,
        items: [{ description: 'Tea', qty: 3, price: 215 }],
        invoiceId: '',
        cancelled: false,
      },
    ];
  return book;
}

test('schema 1 and 2 backups gain independent workspace defaults and round-trip to schema 3', () => {
  for (const schema of [1, 2]) {
    const old = previous(schema);
    const restored = readBackup(
      reseal({ format: 'SJ Books Desktop', schema, saved: '2024-01-01T00:00:00.000Z', book: old }),
    );
    assert.equal(restored.orders.length, schema === 2 ? 1 : 0);
    assert.equal(restored.entries[0].amount, 2522);
    assert.equal(restored.controls.locked, '');
    assert.deepEqual(restored.controls.audit, []);
    assert.deepEqual(restored.documents, []);
    assert.deepEqual(restored.directory.items, []);
    assert.equal(JSON.parse(makeBackup(restored)).schema, 3);
    assert.deepEqual(readBackup(makeBackup(restored)), restored);
    assert.equal(Object.hasOwn(old, 'controls'), false);
  }
});

test('current backups reject missing workspace sections and malformed controls even after checksum recomputation', (t) => {
  const o = office(t);
  const { book } = o.change(lock);
  for (const key of ['directory', 'controls', 'finance', 'documents', 'orders', 'features']) {
    const data = JSON.parse(makeBackup(book));
    delete data.book[key];
    assert.throws(() => readBackup(reseal(data)));
  }
  for (const mutate of [
    (c) => (c.audit[0].at = 'not a date'),
    (c) => (c.audit[0].event = ''),
    (c) => (c.locked = '2024-02-30'),
    (c) => (c.records = {}),
    (c) => (c.files = null),
    (c) => (c.settings.terms = -3),
    (c) => (c.settings.invoice = ''),
  ]) {
    const data = JSON.parse(makeBackup(book));
    mutate(data.book.controls);
    assert.throws(() => readBackup(reseal(data)));
  }
});

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-upgrade-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, legacy: path.join(dir, 'businesses.sqlite'), current: path.join(dir, 'workspace.sqlite') };
}
test('first upgrade reads committed WAL records, practice flag and preferences without rewriting the former books', (t) => {
  const { dir, legacy, current } = temp(t);
  const old = new Store(legacy);
  const older = previous(1),
    active = previous(2);
  let next;
  try {
    old.db.exec('PRAGMA wal_autocheckpoint=0');
    const insert = old.db.prepare(
      'INSERT INTO books(id,name,payload,rev,demo,backup,backrev) VALUES(?,?,?,?,?,?,?)',
    );
    insert.run(older.id, older.name, JSON.stringify(older), 7, 1, null, null);
    insert.run(active.id, active.name, JSON.stringify(active), 11, 0, '2024-02-01T00:00:00Z', 11);
    old.set('active', active.id);
    old.set('updates', 'no');
    assert.ok(fs.statSync(legacy + '-wal').size > 0);
    const original = old.db.prepare('SELECT * FROM books ORDER BY id').all();
    assert.equal(workspaceFile(dir), current);
    next = new Store(current);
    const migrated = next.state();
    assert.equal(migrated.rev, 11);
    assert.equal(migrated.backed, true);
    assert.equal(migrated.updates, false);
    assert.equal(migrated.book.id, active.id);
    assert.equal(migrated.book.orders[0].reference, 'SHIP-01');
    assert.equal(migrated.report.cash, 2522);
    assert.equal(migrated.books.length, 2);
    const practice = next.select(older.id);
    assert.equal(practice.demo, true);
    assert.equal(practice.book.demo, true);
    assert.equal(practice.rev, 7);
    assert.equal(practice.book.controls.audit.length, 0);
    next.select(active.id);
    next.post({ id: active.id, rev: 11, entry: journal });
    assert.equal(next.state().report.cash, 1522);
    assert.equal(old.state().report.cash, 2522);
    assert.deepEqual(old.db.prepare('SELECT * FROM books ORDER BY id').all(), original);
    old.set('updates', 'yes');
    next.close();
    next = null;
    assert.equal(workspaceFile(dir), current);
    next = new Store(current);
    assert.equal(next.state().report.cash, 1522);
    assert.equal(next.state().updates, false);
    assert.equal(next.state().rev, 12);
    assert.equal(next.state().book.controls.audit.length, 1);
    assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith('copy-')).length, 0);
  } finally {
    next?.close();
    old.close();
  }
});

test('fresh installs choose workspace.sqlite and never replace a current workspace with an older copy', (t) => {
  const { dir, legacy, current } = temp(t);
  assert.equal(workspaceFile(dir), current);
  assert.equal(fs.existsSync(current), false);
  const next = new Store(current);
  const latest = next.insert(fresh());
  next.close();
  fs.writeFileSync(legacy, 'Invalid previous database.');
  assert.equal(workspaceFile(dir), current);
  const again = new Store(current);
  try {
    assert.deepEqual(again.state(), latest);
  } finally {
    again.close();
  }
});

test('failed upgrades leave the old database and no partial workspace or staging file', (t) => {
  const { dir, legacy, current } = temp(t);
  const db = new DatabaseSync(legacy);
  db.exec('CREATE TABLE unrelated(id TEXT)');
  db.close();
  const before = fs.readFileSync(legacy);
  assert.throws(() => workspaceFile(dir));
  assert.deepEqual(fs.readFileSync(legacy), before);
  assert.equal(fs.existsSync(current), false);
  assert.deepEqual(fs.readdirSync(dir), ['businesses.sqlite']);
});
