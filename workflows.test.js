'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store, newBook, makeBackup, readBackup, day } = require('./app/store');
const { fileStem } = require('./app/desktop');

const date = '2026-05-10';
const items = [
  { description: 'Sample card', qty: '3', price: '0.10' },
  { description: 'Test pen', qty: 2, price: '2.35' },
];
const order = {
  date,
  items,
  party: 'Sample customer',
  reference: 'DO-1',
  address: '12 Test Street',
  description: 'Handle with care',
};
const sale = { date, items, reference: 'POS-01', tendered: '10.00', category: 'Retail' };
const invoice = { date, reference: 'INV-01', due: '2026-06-10', category: 'Wholesale' };
const defaults = { cashier: false, invoices: true, deliveries: false };
const enabled = { cashier: true, invoices: true, deliveries: true };
const auth = ({ book, rev }) => ({ id: book.id, rev });
const open = (t, filename = ':memory:') => {
  const db = new Store(filename);
  t.after(() => db.close());
  return db;
};
function create(db, options = {}) {
  return db.insert(
    newBook({ name: 'Example Co.', currency: 'MYR', features: enabled, businessType: 'mixed', ...options }),
  );
}
function ship(db, state, patch = {}) {
  return db.delivery({ ...auth(state), order: { ...order, ...patch } });
}
function convert(db, state, patch = {}) {
  return db.convertDelivery({ ...auth(state), orderId: state.book.orders[0].id, ...invoice, ...patch });
}
function ring(db, state, patch = {}) {
  return db.checkout({ ...auth(state), ...sale, ...patch });
}
function checksum(body) {
  return JSON.stringify({ ...body, sha256: createHash('sha256').update(JSON.stringify(body)).digest('hex') });
}

test('legacy books and backups receive defaults without rewriting stored revisions', (t) => {
  const db = open(t);
  const legacy = {
    id: 'old',
    name: 'Old Shop',
    currency: 'USD',
    entries: [],
    created: '2025-01-01T00:00:00.000Z',
  };
  db.db
    .prepare('INSERT INTO books (id,name,payload,rev,demo) VALUES (?,?,?,4,1)')
    .run(legacy.id, legacy.name, JSON.stringify(legacy));
  const first = db.select(legacy.id);
  assert.equal(first.rev, 4);
  assert.equal(first.book.businessType, 'other');
  assert.deepEqual(first.book.features, defaults);
  assert.deepEqual(first.book.orders, []);
  assert.deepEqual(first.book.sales, []);
  assert.equal(first.book.demo, true);
  assert.equal(db.active().payload, JSON.stringify(legacy));
  const legacyCopy = readBackup(
    checksum({ format: 'SJ Books Desktop', schema: 1, saved: legacy.created, book: legacy }),
  );
  assert.equal(legacyCopy.demo, false);
  assert.deepEqual(legacyCopy.features, defaults);
  assert.equal(db.restore(legacyCopy).demo, false);
});

test('business settings validate type and booleans, discard unauthorized edits and preserve history', (t) => {
  const db = open(t);
  let s = ring(db, create(db));
  for (const profile of [
    { businessType: 'bogus' },
    { features: null },
    { features: { cashier: true } },
    { features: { ...enabled, deliveries: 1 } },
    { features: { ...enabled, invoices: 'false' } },
  ]) {
    assert.throws(() => db.update({ ...auth(s), profile }));
    assert.deepEqual(db.state(), s);
  }
  const recorded = s.book.sales;
  for (const businessType of ['retail', 'delivery', 'services', 'other', 'mixed']) {
    s = db.update({
      ...auth(s),
      profile: {
        businessType,
        features: defaults,
        demo: true,
        currency: 'EUR',
        sales: [],
        entries: [],
        orders: [order],
      },
    });
    assert.equal(s.book.businessType, businessType);
    assert.equal(s.book.currency, 'MYR');
    assert.equal(s.demo, false);
    assert.deepEqual(s.book.features, defaults);
    assert.equal(s.book.entries.length, 1);
    assert.deepEqual(s.book.sales, recorded);
    assert.deepEqual(s.book.orders, []);
  }
  assert.throws(() => ring(db, s, { reference: 'OTHER' }), /enable/i);
  assert.throws(() => ship(db, s), /enable/i);
});

test('a damaged book cannot replace the last usable selection or its practice flag', (t) => {
  const db = open(t),
    bad = create(db);
  const good = create(db, { name: 'Unaffected' });
  const forged = { ...bad.book, sales: [{ entryId: 'missing', items: [], tendered: 1 }] };
  db.db.prepare('UPDATE books SET payload=? WHERE id=?').run(JSON.stringify(forged), bad.book.id);
  assert.throws(() => db.select(bad.book.id), /income/i);
  assert.deepEqual(db.state(), good);
  assert.throws(() => db.save(db.active(), { ...good.book, demo: true }), /identity/i);
  assert.deepEqual(db.state(), good);
});

test('delivery creation and cancellation have no accounting effect and cannot be spoofed or reused', (t) => {
  const db = open(t),
    initial = create(db);
  const s = ship(db, initial, { id: 'spoof', cancelled: true, invoiceId: 'spoof', amount: 999999 });
  const d = s.book.orders[0];
  assert.notEqual(d.id, 'spoof');
  assert.equal(d.cancelled, false);
  assert.equal(d.invoiceId, '');
  assert.equal(d.amount, 500);
  assert.equal(d.items[0].qty, 3);
  assert.equal(d.items[0].price, 10);
  assert.deepEqual(s.report, initial.report);
  assert.throws(() => ship(db, s, { reference: ' do-1 ' }), /reference/i);
  assert.throws(() => db.cancelDelivery({ ...auth(s), orderId: 'missing' }), /not found/i);
  const cancelled = db.cancelDelivery({ ...auth(s), orderId: d.id });
  assert.equal(cancelled.book.orders[0].cancelled, true);
  assert.deepEqual(cancelled.report, initial.report);
  assert.throws(() => db.cancelDelivery({ ...auth(cancelled), orderId: d.id }), /cancel/i);
  assert.throws(() => convert(db, cancelled), /cancel/i);
  assert.throws(() => ship(db, cancelled), /reference/i);
  assert.deepEqual(db.state(), cancelled);
});

test('conversion creates one exact invoice, survives reversals and cannot be repeated', (t) => {
  const db = open(t),
    s = ship(db, create(db));
  for (const bad of [
    { date: '2026-05-09' },
    { date: '2026-02-29' },
    { due: '2026-04-02' },
    { reference: '' },
  ]) {
    assert.throws(() => convert(db, s, bad));
    assert.deepEqual(db.state(), s);
  }
  const result = convert(db, s, { amount: 999999, party: 'Spoof', items: [] });
  const doc = result.book.entries[0];
  assert.equal(result.rev, s.rev + 1);
  assert.equal(doc.id, result.book.orders[0].invoiceId);
  assert.equal(doc.party, order.party);
  assert.equal(doc.type, 'invoice');
  assert.equal(doc.reference, 'INV-01');
  assert.equal(doc.category, 'Wholesale');
  assert.equal(doc.due, invoice.due);
  assert.deepEqual(doc.items, s.book.orders[0].items);
  assert.equal(result.report.receivable, 500);
  assert.equal(result.report.income, 500);
  assert.equal(result.report.cash, 0);
  assert.throws(() => convert(db, s), /changed/i);
  assert.throws(() => convert(db, result, { reference: 'INV-02' }), /already/i);
  assert.throws(() => db.cancelDelivery({ ...auth(result), orderId: s.book.orders[0].id }), /already/i);
  const reversed = db.post({
    ...auth(result),
    entry: { date, type: 'reversal', description: 'Returned', against: doc.id },
  });
  assert.equal(reversed.report.receivable, 0);
  assert.throws(() => convert(db, reversed, { reference: 'INV-02' }), /already/i);
  assert.equal(db.state().book.entries.length, 2);
});

test('features gate new invoices and delivery operations without blocking prior documents or CSV', (t) => {
  const db = open(t),
    s = ship(db, create(db));
  const hidden = db.update({ ...auth(s), profile: { features: { ...enabled, invoices: false } } });
  assert.throws(() => convert(db, hidden), /enable/i);
  assert.throws(
    () =>
      db.post({ ...auth(hidden), entry: { ...invoice, party: 'Person', type: ' invoice ', amount: '5.00' } }),
    /enable/i,
  );
  const p = db.preview(
    auth(hidden),
    'type,date,amount,reference,party\ninvoice,2026-05-10,5.00,INV-CSV,Sample\n',
  );
  assert.equal(p.valid, 1);
  const imported = db.apply({ ...auth(hidden), token: p.token });
  const paid = db.post({
    ...auth(imported),
    entry: { date, type: 'receipt', against: imported.book.entries[0].id, amount: '3.00' },
  });
  assert.equal(paid.report.receivable, 200);
  const off = db.update({ ...auth(paid), profile: { features: defaults } });
  assert.throws(() => convert(db, off), /enable/i);
  assert.throws(() => db.cancelDelivery({ ...auth(off), orderId: s.book.orders[0].id }), /enable/i);
  assert.deepEqual(db.state().book.orders, s.book.orders);
});

test('cashier posts only the sale, records tender and keeps details when reversed', (t) => {
  const db = open(t),
    s = create(db);
  const paid = ring(db, s, { amount: '900', change: 0, party: 'Test customer' });
  assert.equal(paid.rev, s.rev + 1);
  assert.equal(paid.book.entries.length, 1);
  const entry = paid.book.entries[0],
    receipt = paid.book.sales[0];
  assert.equal(entry.type, 'income');
  assert.equal(entry.amount, 500);
  assert.equal(entry.category, 'Retail');
  assert.equal(entry.party, 'Test customer');
  assert.equal(entry.id, receipt.entryId);
  assert.equal(receipt.items[0].price, 10);
  assert.equal(receipt.tendered - entry.amount, 500);
  assert.equal(paid.report.cash, 500);
  assert.equal(paid.report.profit, 500);
  assert.equal(paid.report.lines.length, 2);
  assert.throws(() => ring(db, paid, { reference: ' pos-01 ' }), /reference/i);
  assert.throws(
    () => db.post({ ...auth(paid), entry: { type: ' reversal ', against: entry.id, date } }),
    /reason/i,
  );
  assert.throws(
    () => db.post({ ...auth(paid), entry: { date, type: 'income', reference: 'POS-01', amount: '2.00' } }),
    /reference/i,
  );
  const undo = db.post({
    ...auth(paid),
    entry: { date, type: 'reversal', description: 'Returned', against: entry.id },
  });
  assert.equal(undo.report.cash, 0);
  assert.deepEqual(undo.book.sales, paid.book.sales);
  assert.throws(() => ring(db, undo), /reference/i);
  const exact = ring(db, undo, { reference: 'POS-02', tendered: '5.00' });
  assert.equal(exact.book.sales[1].tendered, 500);
  assert.equal(exact.report.income, 500);
});

test('receipt references cannot collide with manual income and orders have a separate sequence', (t) => {
  const db = open(t),
    initial = create(db);
  const manual = db.post({
    ...auth(initial),
    entry: { type: 'income', date, amount: '1.00', reference: 'Café-1' },
  });
  assert.throws(() => ring(db, manual, { reference: ' Cafe\u0301-1 ' }), /reference/i);
  const s = ship(db, manual, { reference: 'POS-01' });
  const ok = ring(db, s);
  assert.equal(ok.report.cash, 600);
  assert.equal(ok.book.orders.length, 1);
  assert.equal(ok.book.sales.length, 1);
  assert.deepEqual(readBackup(makeBackup(ok.book)), ok.book);
});

test('invalid orders, sale totals, quantities and short payments cannot partially post', (t) => {
  const db = open(t),
    s = create(db);
  for (const bad of [
    { reference: ' ' },
    { date: '2026-02-29' },
    { items: [] },
    { items: null },
    { items: [null] },
    { items: Array(1001).fill(items[0]) },
    ...[false, '0x10', 0, '1.25', '9007199254740992'].map((qty) => ({ items: [{ ...items[0], qty }] })),
    ...['NaN', '0.0001', '0', '-1', '999999999999.99'].map((price) => ({ items: [{ ...items[0], price }] })),
    { items: [{ ...items[0], description: ' ' }] },
  ]) {
    assert.throws(() => ship(db, s, bad));
    assert.throws(() => ring(db, s, bad));
  }
  for (const tendered of ['4.99', '0', '', 500, '1e4', undefined])
    assert.throws(() => ring(db, s, { tendered }));
  assert.throws(() => ship(db, s, { party: '' }));
  assert.deepEqual(db.state(), s);
});

test('new backups preserve profiles, sales, orders and practice status independently of originals', (t) => {
  const db = open(t),
    demo = db.demo();
  assert.deepEqual(demo.book.features, defaults);
  const active = db.update({ ...auth(demo), profile: { businessType: 'mixed', features: enabled } });
  const today = day();
  const converted = convert(db, ship(db, active, { date: today }), { date: today, due: today });
  const paid = ring(db, converted, { date: today });
  const bytes = makeBackup(paid.book);
  assert.equal(JSON.parse(bytes).schema, 2);
  const saved = readBackup(bytes);
  assert.deepEqual(saved, paid.book);
  const restored = db.restore(saved);
  assert.equal(restored.demo, true);
  assert.equal(restored.book.demo, true);
  assert.notEqual(restored.book.id, paid.book.id);
  assert.deepEqual(restored.book.sales, paid.book.sales);
  assert.deepEqual(restored.book.orders, paid.book.orders);
  assert.deepEqual(restored.report, paid.report);
  assert.deepEqual(db.select(paid.book.id).book, paid.book);
});

test('restore validates links, totals and identifiers even for a recomputed checksum', (t) => {
  const db = open(t),
    s = ring(db, convert(db, ship(db, create(db))));
  const original = JSON.parse(makeBackup(s.book));
  for (const corrupt of [
    (b) => delete b.features,
    (b) => (b.demo = 'true'),
    (b) => (b.sales = null),
    (b) => (b.orders = ''),
    (b) => (b.orders[0].cancelled = true),
    (b) => (b.orders[0].id = 'constructor'),
    (b) => (b.orders[0].invoiceId = 'missing'),
    (b) => delete b.orders[0].invoiceId,
    (b) => (b.orders[0].party = 'Other'),
    (b) => b.orders[0].amount++,
    (b) => (b.orders[0].date = '2026-12-01'),
    (b) => (b.orders[0].items[0].description = 'Other'),
    (b) => b.orders.push({ ...b.orders[0], id: 'second', reference: 'DO-2' }),
    (b) => (b.sales[0].entryId = b.entries[0].id),
    (b) => (b.sales[0].tendered = 499),
    (b) => b.sales[0].items[1].price++,
    (b) => b.sales.push({ ...b.sales[0] }),
  ]) {
    const { sha256, ...data } = structuredClone(original);
    corrupt(data.book);
    assert.throws(() => readBackup(checksum(data)));
  }
  assert.deepEqual(db.state(), s);
});

test('failed writes and competing sessions never duplicate a conversion or checkout', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sjflows-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = path.join(dir, 'sample.sqlite');
  const db = open(t, f),
    second = open(t, f),
    orderBook = ship(db, create(db));
  db.db.exec(
    "CREATE TEMP TRIGGER fail BEFORE UPDATE ON books BEGIN SELECT RAISE(ABORT, 'Interrupted'); END;",
  );
  assert.throws(() => convert(db, orderBook), /Interrupted/);
  assert.throws(() => ring(db, orderBook), /Interrupted/);
  assert.deepEqual(second.state(), orderBook);
  db.db.exec('DROP TRIGGER fail');
  const converted = convert(second, orderBook);
  assert.throws(() => convert(db, orderBook), /changed/i);
  assert.throws(() => ring(db, orderBook), /changed/i);
  const paid = ring(db, converted);
  assert.throws(() => ring(second, converted), /changed/i);
  const reopened = open(t, f);
  assert.deepEqual(reopened.state(), paid);
  assert.equal(reopened.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
});

test('reserved Windows device names are never suggested as PDF filenames', () => {
  for (const reserved of ['CON', 'prn', 'AUX', 'Nul', 'COM1', 'COM9', 'lpt1', 'LPT9']) {
    assert.equal(fileStem(reserved), 'SJ-' + reserved);
  }
  assert.equal(fileStem('CON-4'), 'CON-4');
  assert.equal(fileStem('INV/10'), 'INV_10');
});
