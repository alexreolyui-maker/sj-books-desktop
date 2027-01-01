'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { apply, normalize, csvRows } = require('./app/documents');
const { validate, append, report } = require('./app/ledger');
const { exportCsv } = require('./app/csv');
const { makeBackup, readBackup, newBook, Store } = require('./app/store');
const features = { invoices: true, deliveries: true, cashier: false };
const fresh = () => newBook({ name: 'Pine Paper', currency: 'MYR', features });
const date = '2024-01-31';
const items = [
  { description: 'Notebook', qty: '3', price: '2.14' },
  { description: 'Sticker', qty: '2', price: '.01' },
];
const record = (kind, changes = {}) => ({
  action: 'create',
  kind,
  date,
  party: 'Birch Studio',
  reference: 'A-1',
  description: 'Handle with care',
  address: 'Paper Lane',
  items,
  cadence: 'monthly',
  terms: '7',
  ...changes,
});
const create = (kind, changes = {}) => apply(fresh(), record(kind, changes));
const convert = (book, kind, changes = {}) =>
  apply(book, {
    action: 'convert',
    docId: book.documents.at(-1).id,
    date,
    kind,
    reference: 'B-2',
    ...changes,
  });
const cancel = (book, doc = book.documents.at(-1)) => apply(book, { action: 'cancel', docId: doc.id });

test('old books default to empty documents and new IDs, totals and statuses cannot be supplied by forms', () => {
  assert.deepEqual(normalize({}), []);
  const source = fresh();
  const out = apply(
    source,
    record('quotes', { id: 'forged', amount: 41, target: 'bad', cancelled: true, issued: ['fake'] }),
  );
  assert.deepEqual(source.documents, []);
  const quote = out.documents[0];
  assert.notEqual(quote.id, 'forged');
  assert.equal(quote.amount, 644);
  assert.equal(quote.cancelled, false);
  assert.equal(quote.target, '');
  assert.deepEqual(validate(out), out);
  assert.equal(report(out).lines.length, 0);
});

test('quote to sales order to delivery creates one price-free delivery record and no ledger posting', () => {
  const quoted = create('quotes', { due: '2024-02-02' });
  const accepted = convert(quoted, 'salesorders', { date: '2024-02-02' });
  const delivered = convert(accepted, 'orders', {
    date: '2024-02-05',
    address: 'Pick-up desk',
    description: 'Collect after noon',
  });
  assert.equal(quoted.documents[0].target, '');
  assert.equal(accepted.orders.length, 0);
  assert.equal(delivered.documents[0].target, delivered.documents[1].id);
  assert.equal(delivered.documents[1].target, delivered.orders[0].id);
  assert.deepEqual(delivered.orders[0].items, delivered.documents[0].items);
  assert.equal(delivered.orders[0].address, 'Pick-up desk');
  assert.equal(delivered.entries.length, 0);
  assert.throws(() => convert(delivered, 'invoice'), /already/);
  assert.throws(() => convert(delivered, 'orders'), /already/);
  assert.throws(() => cancel(delivered), /already/);
  assert.deepEqual(validate(delivered), delivered);
});

for (const kind of ['quotes', 'salesorders']) {
  test(kind + ' posts exactly one invoice and remains linked after payment and reversal', () => {
    const source = create(kind);
    const invoiced = convert(source, 'invoice', {
      party: 'Forged',
      amount: 1,
      items: [],
      category: 'Stationery',
    });
    const invoice = invoiced.entries[0];
    assert.equal(invoice.party, 'Birch Studio');
    assert.equal(invoice.amount, 644);
    assert.equal(invoice.category, 'Stationery');
    assert.equal(report(invoiced).receivable, 644);
    const paid = append(invoiced, { id: 'paid', type: 'receipt', date, amount: 644, against: invoice.id });
    assert.equal(report(paid).receivable, 0);
    const undo = append(paid, { id: 'undo', type: 'reversal', date, against: 'paid' });
    const reversed = append(undo, { id: 'rev', type: 'reversal', date, against: invoice.id });
    assert.equal(report(reversed).income, 0);
    assert.throws(() => convert(reversed, 'invoice', { reference: 'NEW' }), /already/);
    assert.equal(reversed.documents[0].target, invoice.id);
  });
}

test('purchase request → purchase order → goods receipt → supplier bill posts only once', () => {
  const request = create('purchaserequests');
  const po = convert(request, 'purchaseorders');
  const received = convert(po, 'goods');
  assert.equal(received.entries.length, 0);
  const billed = convert(received, 'bill', { reference: 'SUP-1', category: 'Supplies' });
  assert.equal(billed.entries[0].type, 'bill');
  assert.equal(report(billed).payable, 644);
  assert.equal(report(billed).expense, 644);
  assert.equal(billed.documents[2].target, billed.entries[0].id);
  assert.throws(() => convert(billed, 'bill', { reference: 'SUP-2' }), /already/);
  assert.throws(() => convert(po, 'bill'), /valid conversion/);
  assert.throws(() => convert(received, 'invoice'), /valid conversion/);
  const paid = append(billed, {
    id: 'pay',
    type: 'payment',
    amount: 644,
    date,
    against: billed.entries[0].id,
  });
  assert.equal(report(paid).payable, 0);
  assert.deepEqual(validate(paid), paid);
});

test('cancellation is permanent, preserves history, and leaves unrelated records alone', () => {
  for (const [kind, next] of Object.entries({
    quotes: 'invoice',
    salesorders: 'orders',
    purchaseorders: 'goods',
    goods: 'bill',
    purchaserequests: 'purchaseorders',
    recurring: 'invoice',
    recurringbills: 'bill',
  })) {
    const book = create(kind);
    const cancelled = cancel(book);
    assert.equal(cancelled.documents[0].cancelled, true);
    assert.equal(book.documents[0].cancelled, false);
    assert.throws(() => convert(cancelled, next), /cancelled/);
    assert.throws(() => cancel(cancelled), /cancelled/);
    assert.equal(cancelled.entries.length, 0);
  }
});

test('feature gates apply when converting existing documents without hiding their data', () => {
  const book = create('salesorders');
  book.features = { invoices: false, deliveries: false, cashier: true };
  assert.throws(() => convert(book, 'invoice'), /Enable Invoices/);
  assert.throws(() => convert(book, 'orders'), /Enable Delivery/);
  assert.equal(validate(book).documents.length, 1);
  const repeat = create('recurring');
  repeat.features = book.features;
  assert.throws(() => convert(repeat, 'invoice'), /Enable Invoices/);
});

test('invalid dates, references, unwanted conversions and invalid money never modify the source', () => {
  for (const changes of [
    { date: '2024-02-30' },
    { due: '2024-01-01' },
    { reference: ' ' },
    { party: ' ' },
    { items: [] },
    { items: [{ description: '', qty: 1, price: '2' }] },
    { items: [{ description: 'Pen', qty: 1.5, price: '5' }] },
    { items: [{ description: 'Pen', qty: 2, price: '999999999999.99' }] },
    { kind: '__proto__' },
  ])
    assert.throws(() => create('quotes', changes));
  const book = create('quotes', { due: '2024-02-04' });
  const original = structuredClone(book);
  assert.throws(() => apply(book, record('quotes', { reference: ' a-1 ' })), /already/);
  assert.throws(() => convert(book, 'invoice', { date: '2024-02-05' }), /validity/);
  assert.throws(() => convert(book, 'salesorders', { date: '2024-01-30' }), /precede/);
  assert.throws(() => convert(book, 'goods'), /valid conversion/);
  assert.throws(() => convert(book, 'invoice', { due: '2024-01-29' }), /Due dates/);
  assert.deepEqual(book, original);
});

test('restore rejects mismatched parties, amounts, lines, document IDs and double links', () => {
  const source = convert(create('quotes'), 'salesorders');
  const corruptions = [
    (b) => (b.documents[0].target = 'unknown'),
    (b) => (b.documents[0].target = b.documents[0].id),
    (b) => (b.documents[1].id = b.documents[0].id),
    (b) => (b.documents[1].items[0].description = 'Other'),
    (b) => (b.documents[1].amount = 643),
    (b) => (b.documents[1].party = 'Elsewhere'),
    (b) => (b.documents[0].cancelled = true),
    (b) => (b.documents[0].issued = []),
    (b) => b.documents.push({ ...b.documents[0], id: 'other', reference: 'other' }),
  ];
  for (const change of corruptions) {
    const copy = structuredClone(source);
    change(copy);
    assert.throws(() => validate(copy));
  }
});

test('monthly invoices preserve the original month-end and avoid duplicate or skipped periods', () => {
  const book = create('recurring', { due: '2024-03-31', category: 'Subscriptions' });
  assert.deepEqual(book.documents[0].next, { date, due: '2024-02-07' });
  const jan = convert(book, 'invoice', { reference: 'JAN', due: '2028-11-02', category: 'Forged' });
  assert.equal(jan.entries[0].category, 'Subscriptions');
  assert.equal(jan.entries[0].due, '2024-02-07');
  assert.deepEqual(jan.documents[0].next, { date: '2024-02-29', due: '2024-03-07' });
  assert.throws(() => convert(jan, 'invoice', { reference: 'JAN2' }), /next scheduled/);
  assert.throws(() => convert(jan, 'invoice', { date: '2024-03-31' }), /next scheduled/);
  const feb = convert(jan, 'invoice', { date: '2024-02-29', reference: 'FEB' });
  assert.equal(feb.documents[0].next.date, '2024-03-31');
  const mar = convert(feb, 'invoice', { date: '2024-03-31', reference: 'MAR' });
  assert.equal(mar.documents[0].next, null);
  assert.deepEqual(
    mar.documents[0].issued,
    mar.entries.map((e) => e.id),
  );
  assert.equal(report(mar).receivable, 1932);
  assert.throws(() => convert(mar, 'invoice', { date: '2024-04-30' }), /next scheduled/);
  mar.documents[0].issued.reverse();
  assert.throws(() => validate(mar), /schedule/);
});

test('repeating bills post by explicit approval, handle payment terms and stop cleanly', () => {
  for (const [cadence, expected] of [
    ['weekly', '2024-02-07'],
    ['quarterly', '2024-04-30'],
    ['yearly', '2025-01-31'],
  ]) {
    const template = create('recurringbills', { cadence, terms: 0 });
    assert.equal(report(template).lines.length, 0);
    const bill = convert(template, 'bill', { reference: 'SUPPLIER-1' });
    assert.equal(bill.entries[0].due, date);
    assert.equal(bill.documents[0].next.date, expected);
    assert.throws(() => convert(bill, 'bill', { reference: 'SUPPLIER-1', date: expected }), /already in use/);
    const stopped = cancel(bill);
    assert.equal(stopped.documents[0].next, null);
    assert.equal(report(stopped).payable, 644);
    assert.equal(stopped.documents[0].issued.length, 1);
  }
});

test('rejects future posting and invalid recurrence fields', () => {
  const future = create('recurring', { date: '9999-01-01' });
  assert.throws(() => convert(future, 'invoice', { date: '9999-01-01' }), /not due/);
  for (const changes of [
    { terms: '' },
    { terms: 3651 },
    { terms: '1e2' },
    { cadence: 'never' },
    { date: '9999-12-31' },
  ])
    assert.throws(() => create('recurring', changes));
});

test('every document list exports decimal totals and escaped text, references survive conversion', () => {
  for (const kind of [
    'quotes',
    'salesorders',
    'purchaserequests',
    'purchaseorders',
    'goods',
    'recurring',
    'recurringbills',
  ]) {
    const book = create(kind, { party: '=1+2' });
    const csv = exportCsv(book, kind);
    assert.match(csv, /"'=1\+2"/);
    assert.match(csv, /"6\.44"/);
    assert.equal(csvRows(book, kind).rows.length, 1);
  }
  const sales = convert(create('quotes'), 'invoice', { reference: 'INV-109' });
  assert.match(exportCsv(sales, 'quotes'), /"converted","INV-109"/);
});

test('backups preserve available and issued documents, including references to deliveries', () => {
  let all = convert(create('salesorders'), 'orders');
  all = apply(all, record('recurring'));
  all = convert(all, 'invoice');
  all = apply(all, record('purchaseorders'));
  assert.deepEqual(readBackup(makeBackup(all)), all);
});

test('Store preserves full sales chain across a real conversion, stale retries, and backup restore', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  let state = store.insert(fresh());
  const change = (payload) => {
    state = store.change({ id: state.book.id, rev: state.rev, module: 'documents', payload });
  };
  change(record('quotes'));
  for (const kind of ['salesorders', 'orders']) {
    change({ action: 'convert', kind, docId: state.book.documents.at(-1).id, date, reference: 'REF-1' });
  }
  assert.equal(state.report.lines.length, 0);
  const original = state.book.id;
  const payload = {
    id: original,
    rev: state.rev,
    date,
    reference: 'INV-1',
    orderId: state.book.orders[0].id,
  };
  state = store.convertDelivery(payload);
  assert.throws(() => store.convertDelivery(payload), /changed/);
  assert.throws(() => store.convertDelivery({ ...payload, rev: state.rev }), /already/);
  assert.equal(state.book.orders[0].invoiceId, state.book.entries[0].id);
  assert.equal(state.report.income, 644);
  const restored = store.restore(readBackup(makeBackup(state.book)));
  assert.notEqual(restored.book.id, original);
  assert.deepEqual(restored.book.documents, state.book.documents);
  assert.deepEqual(restored.book.orders, state.book.orders);
  assert.deepEqual(restored.report, state.report);
  assert.throws(
    () => store.change({ id: original, rev: state.rev, module: 'documents', payload: record('goods') }),
    /changed/,
  );
});

test('Store rejects locked or conflicting conversions without orphaning links or double posting', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  let state = store.insert(create('goods'));
  const change = (payload, module = 'documents') => {
    state = store.change({ id: state.book.id, rev: state.rev, module, payload });
  };
  change({ action: 'lock', date, reason: 'Closing January' }, 'controls');
  const payload = {
    action: 'convert',
    kind: 'bill',
    reference: 'SUP-10',
    docId: state.book.documents[0].id,
    date,
  };
  assert.throws(() => change(payload), /locked/);
  assert.deepEqual(store.state(), state);
  change({ ...payload, date: '2024-02-01' });
  assert.equal(state.report.payable, 644);
  change(record('goods', { reference: 'GR-2', date: '2024-02-02' }));
  assert.throws(
    () => change({ ...payload, docId: state.book.documents[1].id, date: '2024-02-02' }),
    /already in use/,
  );
  assert.deepEqual(store.state(), state);
  assert.equal(state.book.documents[1].target, '');
});

test('restore rejects an invoice claimed by both a delivery and a different sales order', () => {
  let book = convert(create('salesorders'), 'orders');
  book = apply(book, record('salesorders', { reference: 'SO-2' }));
  book = convert(book, 'invoice');
  book.orders[0].invoiceId = book.entries[0].id;
  assert.throws(() => validate(book), /already linked/);
});

test('CSV keeps direct and final references when a downstream delivery or bill is corrected', () => {
  const delivered = convert(convert(create('quotes'), 'salesorders', { reference: 'SO-A' }), 'orders', {
    reference: 'DO-A',
  });
  delivered.orders[0].cancelled = true;
  assert.match(exportCsv(delivered, 'quotes'), /"SO-A","orders","DO-A","cancelled"/);
  const billed = convert(convert(create('purchaseorders'), 'goods', { reference: 'GR-B' }), 'bill', {
    reference: 'SUP-B',
  });
  const reversed = append(billed, { id: 'undo', type: 'reversal', date, against: billed.entries[0].id });
  assert.match(exportCsv(reversed, 'purchaseorders'), /"GR-B","bill","SUP-B","reversed"/);
});
