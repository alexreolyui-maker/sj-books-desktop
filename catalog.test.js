'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./app/catalog');
const directory = require('./app/directory');
const ledger = require('./app/ledger');
const { newBook, makeBackup, readBackup, Store } = require('./app/store');

const line = { description: 'Notebook', qty: 2, price: 425 };
const invoice = {
  id: 'invoice',
  type: 'invoice',
  reference: 'INV-1',
  date: '2026-01-31',
  party: 'Elm & Pine',
  items: [line],
  amount: 850,
  due: '2026-02-20',
};
const sample = (name = 'Paper Store') => ledger.append(newBook({ name, currency: 'MYR' }), invoice);
const save = (book, kind, label, other = {}) =>
  C.apply(book, { action: 'save', kind, label, ...other });
const tag = (book, tags, entryId = 'invoice') => C.apply(book, { action: 'tag', tags, entryId });
const toggle = (book, enabled) => C.apply(book, { action: 'toggle', enabled });
const defaults = { action: 'defaults', nature: 'Stationery', terms: '14' };
const fx = { date: '2026-02-01', rate: '4.5125' };

test('Local invoice review is off initially and applies only to the selected business', () => {
  const a = sample(),
    b = sample('Another example');
  assert.deepEqual(C.normalize({}), { enabled: false, records: [], links: [] });
  assert.deepEqual(C.readiness(a), []);
  const enabled = toggle(a, true);
  assert.deepEqual(C.readiness(enabled)[0].missing, [
    'Business registration',
    'Business address',
    'Business activity',
    'Customer address',
    'Tax code tag',
  ]);
  assert.deepEqual(C.readiness(a), []);
  assert.deepEqual(C.readiness(b), []);
  assert.deepEqual(C.readiness(toggle(enabled, false)), []);
  assert.throws(() => toggle(a, 'true'), /checklist/);
  assert.deepEqual(enabled.entries, a.entries);
});
test('The checklist reflects profiles, contacts, tax tags, activity and item details without altering the books', () => {
  const a = sample();
  let b = directory.apply(
    { ...a, address: 'Example Road', registration: 'Example registration' },
    { action: 'contact', role: 'customer', name: 'ELM  & PINE', address: 'Example Lane' },
  );
  b = save(toggle(b, true), 'tax', 'Sample zero rate', { rate: '0' });
  b = save(b, 'activity', 'Retail');
  b = tag(b, { tax: b.catalog.records[0].id, activity: b.catalog.records[1].id });
  assert.deepEqual(C.readiness(b)[0].missing, []);
  b = ledger.appendMany(b, [
    { ...invoice, id: 'second', reference: 'INV-2', items: [] },
    { ...invoice, type: 'bill', id: 'bill', reference: 'BILL-1' },
    { id: 'reversal', type: 'reversal', against: 'invoice', date: invoice.date },
  ]);
  assert.equal(C.readiness(b).length, 1);
  assert.equal(C.readiness(b)[0].invoice.reference, 'INV-2');
  assert.ok(C.readiness(b)[0].missing.includes('Itemized lines'));
});
test('Business defaults change future terms and preserve prior invoice amounts, due dates and reports', () => {
  const a = sample(),
    b = C.apply(a, defaults);
  assert.equal(b.controls.settings.nature, 'Stationery');
  assert.equal(b.controls.settings.terms, 14);
  assert.equal(a.controls.settings.terms, 30);
  assert.equal(b.entries[0].due, '2026-02-20');
  assert.equal(C.due('2024-02-28', 1), '2024-02-29');
  assert.equal(C.due('2026-01-31', 30), '2026-03-02');
  assert.equal(C.due('9999-12-31', 1), '');
  assert.deepEqual(ledger.report(a), ledger.report(b));
  for (const terms of ['-2', '1.5', '3651', '', 'e1'])
    assert.throws(() => C.apply(a, { ...defaults, terms }), /days/);
});
test('Calculator uses decimal rates, rounds halves up and enforces currency bounds', () => {
  assert.equal(C.convert('10.00', '4.5125'), 4513);
  assert.equal(C.convert('45.12', '4.5125', 'fromBase'), 1000);
  assert.equal(C.convert('.01', '0.5'), 1);
  assert.equal(C.convert('.01', '2', 'fromBase'), 1);
  assert.equal(C.convert('5.00', '0.00000001'), 0);
  assert.equal(C.convert('999999999999.99', '1'), 99999999999999);
  assert.throws(() => C.convert('999999999999.99', '2'), /limit/);
  for (const rate of ['10,25', '0', '0.000000001', '1e5', '-1', 'Infinity', ''])
    assert.throws(() => C.convert('1', rate));
  for (const value of ['1.001', '-5', '1e5', '1,25', '']) assert.throws(() => C.convert(value, '2'));
  assert.throws(() => C.convert('1', '1', 'unknown'), /direction/);
});
test('Tax codes, dated rates, terms and normalized names have distinct validation rules', () => {
  const a = sample(),
    b = save(a, 'currency', 'usd', fx);
  assert.equal(b.catalog.records[0].label, 'USD');
  assert.equal(save(b, 'currency', 'USD', { ...fx, date: '2026-02-02' }).catalog.records.length, 2);
  assert.throws(() => save(b, 'currency', 'USD', fx), /already/);
  assert.throws(() => save(b, 'currency', 'MYR', fx), /base currency/);
  assert.throws(() => save(b, 'currency', 'U.S.', fx));
  assert.throws(() => save(b, 'currency', 'SGD', { ...fx, date: '2026-02-29' }));
  assert.throws(() => save(a, 'term', 'Net', { days: '3651' }), /days/);
  assert.throws(() => save(a, 'tax', 'Invalid', { rate: '100.0001' }));
  assert.throws(() => save(a, '__proto__', 'Sample'));
  const c = save(b, 'area', 'North West');
  assert.throws(() => save(c, 'area', ' NORTH    WEST '), /already/);
  assert.doesNotThrow(() => save(c, 'project', 'North West'));
});
test('Tags support all register types, keep historical values and allow removal', () => {
  const a = sample();
  let b = a;
  const tags = {};
  for (const kind of C.kinds) {
    b = save(b, kind, kind === 'currency' ? 'AUD' : kind, {
      days: '3',
      rate: '2.5',
      date: '2026-01-01',
    });
    tags[kind] = b.catalog.records.at(-1).id;
  }
  b = tag(b, tags);
  assert.deepEqual(b.catalog.links, [{ entryId: 'invoice', tags }]);
  assert.deepEqual(ledger.report(b), ledger.report(a));
  assert.throws(() => save(b, 'project', 'Changed', { recordId: tags.project }), /use/);
  const archived = C.apply(b, { action: 'archive', recordId: tags.project });
  assert.equal(archived.catalog.records.find((r) => r.kind === 'project').archived, true);
  assert.deepEqual(tag(archived, tags).catalog.links, b.catalog.links);
  const blank = tag(archived, {});
  assert.deepEqual(blank.catalog.links, []);
  assert.throws(() => tag(blank, tags), /active tag/);
  assert.equal(
    tag(C.apply(blank, { action: 'archive', recordId: tags.project }), tags).catalog.links.length,
    1,
  );
});
test('Invalid tag types, duplicate links, locked dates and cross-business references are rejected', () => {
  const a = save(sample(), 'agent', 'Example agent');
  const id = a.catalog.records[0].id;
  assert.throws(() => tag(a, { area: id }), /active tag/);
  assert.throws(() => tag(sample('Other'), { agent: id }), /active tag/);
  assert.throws(() => tag(a, { agent: id }, 'unknown'), /document/);
  assert.throws(
    () => tag({ ...a, controls: { ...a.controls, locked: invoice.date } }, { agent: id }),
    /locked/,
  );
  const b = tag(a, { agent: id });
  b.catalog.links.push(b.catalog.links[0]);
  assert.throws(() => C.normalize(b), /unique/);
  assert.throws(() => C.normalize({ catalog: null }), /Invalid/);
});
test('Deliveries and unposted documents can carry tags without creating new transactions', () => {
  const b = save(sample(), 'project', 'Example');
  const tags = { project: b.catalog.records[0].id };
  b.orders.push({ ...invoice, id: 'delivery', invoiceId: '', cancelled: false });
  b.documents.push({ ...invoice, kind: 'quotes', id: 'quote', target: '', cancelled: false });
  const linked = tag(tag(b, tags, 'delivery'), tags, 'quote');
  assert.equal(linked.catalog.links.length, 2);
  assert.equal(ledger.validate(linked).entries.length, 1);
  assert.equal(ledger.report(linked).receivable, 850);
});
test('Catalog survives audited store writes, backup and independent restore', () => {
  const s = new Store(':memory:');
  try {
    const start = s.insert(sample());
    const change = (state, payload) =>
      s.change({ module: 'catalog', id: state.book.id, rev: state.rev, payload });
    const enabled = change(start, { action: 'toggle', enabled: true });
    const saved = change(enabled, { action: 'save', kind: 'term', days: '15', label: 'Net 15' });
    const tagged = change(saved, {
      action: 'tag',
      entryId: 'invoice',
      tags: { term: saved.book.catalog.records[0].id },
    });
    const restored = s.restore(readBackup(makeBackup(tagged.book)));
    assert.notEqual(restored.book.id, start.book.id);
    assert.deepEqual(restored.book.catalog, tagged.book.catalog);
    assert.throws(() => change(start, { action: 'toggle', enabled: false }), /changed/);
    assert.ok(tagged.book.controls.audit.at(-1).event.includes('catalog'));
  } finally {
    s.close();
  }
});
