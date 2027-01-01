'use strict';

// Internal documents never post money. Only the final invoice or bill is a
// ledger entry. Store links once, in the originating document, so conversion
// and its audit trail are saved in the same revision of the book.
const { randomUUID } = require('node:crypto');
const { fromItems, requireFeature } = require('./workflows');
const routes = {
  quotes: ['salesorders', 'invoice'],
  salesorders: ['orders', 'invoice'],
  purchaserequests: ['purchaseorders'],
  purchaseorders: ['goods'],
  goods: ['bill'],
  recurring: ['invoice'],
  recurringbills: ['bill'],
};
const recurring = (kind) => kind === 'recurring' || kind === 'recurringbills';
const intervals = { weekly: 0, monthly: 1, quarterly: 3, yearly: 12 };
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
function check(ok, message) {
  if (!ok) throw Error(message);
}
function localDay() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function dateString(date) {
  return date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : '';
}

// Always advance from the original date, so 31 Jan → 28 Feb → 31 Mar and a
// leap-day anniversary returns to 29 Feb in leap years. UTC avoids DST drift.
function schedule(doc, index) {
  const d = new Date(doc.date + 'T00:00:00Z');
  if (doc.cadence === 'weekly') d.setUTCDate(d.getUTCDate() + 7 * index);
  else {
    const anchor = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + index * intervals[doc.cadence] + 1, 0);
    d.setUTCDate(Math.min(anchor, d.getUTCDate()));
  }
  const date = dateString(d);
  if (!date || (doc.due && date > doc.due)) return null;
  d.setUTCDate(d.getUTCDate() + doc.terms);
  const due = dateString(d);
  return due ? { date, due } : null;
}
function sameLines(a, b) {
  return (
    Array.isArray(b) &&
    a.length === b.length &&
    a.every(
      (line, i) =>
        line.description === b[i]?.description && line.price === b[i]?.price && line.qty === b[i]?.qty,
    )
  );
}

function normalize(book) {
  const { documents = [], entries = [], orders = [] } = book;
  check(Array.isArray(documents), 'Invalid business documents.');
  if (!documents.length) return [];
  const { day, text, identifier, lineItems, MAX_AMOUNT } = require('./ledger').fields;
  const records = new Map(),
    used = new Set(),
    numbers = new Set();
  function index(item, kind) {
    check(object(item), 'Invalid document record.');
    const id = identifier(item.id, 'Document ID');
    check(!records.has(id), 'Duplicate document ID.');
    records.set(id, { item, kind });
  }
  check(Array.isArray(entries) && Array.isArray(orders), 'Invalid ledger or delivery records.');
  for (const entry of entries) index(entry, entry?.type);
  for (const order of orders) {
    index(order, 'orders');
    if (order.invoiceId) used.add(order.invoiceId);
  }
  const docs = documents.map((raw) => {
    check(
      object(raw) && typeof raw.kind === 'string' && Object.hasOwn(routes, raw.kind),
      'Unknown document type.',
    );
    const { kind, amount, cancelled } = raw;
    const id = identifier(raw.id, 'Document ID');
    const date = day(raw.date, 'Document date');
    const due = day(raw.due, 'End date', false);
    check(!due || due >= date, 'The end date cannot precede the document date.');
    const reference = text(raw.reference, 'Document number', 120, true);
    const key = kind + ':' + reference.normalize('NFC').toUpperCase();
    check(!numbers.has(key), 'This document number is already in use.');
    numbers.add(key);
    const party = text(raw.party, 'Customer or supplier', 200, true);
    const address = text(raw.address, 'Address', 2000);
    const description = text(raw.description, 'Notes', 2000);
    check(Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT, 'Invalid document amount.');
    const items = lineItems(raw.items, true, amount);
    check(items.length > 0, 'Include at least one item.');
    check(typeof cancelled === 'boolean', 'Invalid cancellation status.');
    const target = raw.target === '' ? '' : identifier(raw.target, 'Linked document ID');
    check(!target || (!cancelled && !recurring(kind)), 'Invalid link on a cancelled document or template.');
    const doc = {
      id,
      kind,
      reference,
      date,
      due,
      party,
      address,
      description,
      amount,
      items,
      cancelled,
      target,
    };
    if (recurring(kind)) {
      check(
        typeof raw.cadence === 'string' && Object.hasOwn(intervals, raw.cadence),
        'Choose a billing frequency.',
      );
      check(
        Number.isInteger(raw.terms) && raw.terms >= 0 && raw.terms <= 3650,
        'Enter payment terms from 0 to 3650 days.',
      );
      check(Array.isArray(raw.issued), 'Invalid recurring history.');
      doc.cadence = raw.cadence;
      doc.terms = raw.terms;
      doc.category =
        text(raw.category, 'Category', 120) || (kind === 'recurring' ? 'Sales' : 'General expenses');
      doc.issued = raw.issued.map((v) => identifier(v, 'Recurring entry ID'));
      check(schedule(doc, 0), 'Choose an earlier start date or shorter payment terms.');
      doc.next = cancelled ? null : schedule(doc, doc.issued.length);
    } else check(raw.issued === undefined, 'Only recurring templates have an invoice history.');
    index(doc, kind);
    return doc;
  });
  function verifyLink(doc, id, period) {
    const { item, kind } = records.get(id) || {};
    check(item && routes[doc.kind].includes(kind), 'Missing or invalid linked document.');
    check(!used.has(id), 'That document is already linked to another record.');
    used.add(id);
    const date = day(item.date, 'Linked document date');
    check(date >= doc.date, 'A conversion cannot precede the original document.');
    if (doc.kind === 'quotes')
      check(!doc.due || date <= doc.due, 'Choose a date within the quotation validity period.');
    check(
      item.party === doc.party && item.amount === doc.amount && sameLines(doc.items, item.items),
      'The party, items and amount must match the original document.',
    );
    if (recurring(doc.kind)) {
      const dates = schedule(doc, period);
      check(
        dates && dates.date === date && dates.due === item.due && doc.category === item.category,
        'The entry does not match this billing schedule.',
      );
    }
  }
  for (const doc of docs) {
    if (doc.target) verifyLink(doc, doc.target);
    doc.issued?.forEach((id, i) => verifyLink(doc, id, i));
  }
  return docs;
}

function apply(source, data) {
  const ledger = require('./ledger');
  check(object(data), 'Choose a document action.');
  // Replay into a new object. No caller-owned arrays are modified, including
  // when ledger checks reject a payment date, reused reference or bad amount.
  let book = ledger.validate(source);
  const { action, kind, date, reference, due } = data;
  function finish() {
    book.documents = normalize(book);
    return book;
  }
  const id = randomUUID();
  if (action === 'create') {
    check(typeof kind === 'string' && Object.hasOwn(routes, kind), 'Unknown document type.');
    const doc = {
      id,
      kind,
      date,
      reference,
      due,
      party: data.party,
      address: data.address,
      description: data.description,
      ...fromItems(data.items),
      target: '',
      cancelled: false,
    };
    if (recurring(kind)) {
      check(
        ['string', 'number'].includes(typeof data.terms) && /^\d{1,4}$/.test(String(data.terms)),
        'Enter payment terms from 0 to 3650 days.',
      );
      Object.assign(doc, {
        cadence: data.cadence,
        terms: Number(data.terms),
        category: data.category,
        issued: [],
      });
    }
    book.documents.push(doc);
    return finish();
  }
  const doc = book.documents.find((item) => item.id === data.docId);
  check(doc, 'Document not found.');
  check(!doc.cancelled, 'This document was cancelled.');
  check(!doc.target, 'This document has already been converted.');
  if (action === 'cancel') {
    check(!doc.issued || doc.next, 'This schedule is already complete.');
    doc.cancelled = true;
    return finish();
  }
  check(
    action === 'convert' && routes[doc.kind].includes(kind),
    'Choose a valid conversion for this document.',
  );
  const { party, items, amount } = doc;
  const values = { id, date, reference, party, items, amount };
  if (kind === 'invoice' || kind === 'bill') {
    if (kind === 'invoice') requireFeature(book, 'invoices');
    const repeat = recurring(doc.kind);
    if (repeat) {
      check(doc.next && date === doc.next.date, 'Review the next scheduled date.');
      check(date <= localDay(), 'The next scheduled entry is not due yet.');
    }
    book = ledger.append(book, {
      ...values,
      type: kind,
      description: doc.description,
      due: repeat ? doc.next.due : due,
      category: repeat ? doc.category : data.category,
    });
    const updated = book.documents.find((item) => item.id === doc.id);
    if (repeat) updated.issued.push(id);
    else updated.target = id;
  } else {
    const next = {
      ...values,
      address: data.address ?? doc.address,
      description: data.description ?? doc.description,
      cancelled: false,
    };
    if (kind === 'orders') {
      requireFeature(book, 'deliveries');
      // Validate delivery-specific fields before returning even outside Store.
      book.orders.push({ ...next, invoiceId: '' });
      book = ledger.validate(book);
      book.documents.find((item) => item.id === doc.id).target = id;
    } else {
      book.documents.push({ ...next, kind, due, target: '' });
      doc.target = id;
    }
  }
  return finish();
}

function csvRows(book, kind) {
  check(typeof kind === 'string' && Object.hasOwn(routes, kind), 'Choose a document list.');
  const docs = normalize(book);
  const refs = new Map();
  for (const d of docs)
    refs.set(d.id, { kind: d.kind, reference: d.reference, next: d.target, cancelled: d.cancelled });
  for (const d of book.orders || [])
    refs.set(d.id, { kind: 'orders', reference: d.reference, next: d.invoiceId, cancelled: d.cancelled });
  const reversed = new Set(book.entries.filter((e) => e.type === 'reversal').map((e) => e.against));
  for (const e of book.entries)
    refs.set(e.id, { kind: e.type, reference: e.reference, reversed: reversed.has(e.id) });
  const columns = [
    'reference',
    'date',
    'party',
    'address',
    'notes',
    'until_or_expected',
    'total',
    'currency',
    'status',
    'linked_reference',
    'latest_type',
    'latest_reference',
    'latest_correction',
    'frequency',
    'payment_days',
    'next_date',
    'issued_references',
    'items',
  ];
  const rows = docs
    .filter((doc) => doc.kind === kind)
    .map((d) => {
      const value = String(d.amount).padStart(3, '0');
      let latest = refs.get(d.target || d.issued?.at(-1));
      while (latest?.next) latest = refs.get(latest.next);
      return [
        d.reference,
        d.date,
        d.party,
        d.address,
        d.description,
        d.due,
        value.slice(0, -2) + '.' + value.slice(-2),
        book.currency,
        d.cancelled ? 'cancelled' : d.target ? 'converted' : d.issued && !d.next ? 'complete' : 'open',
        refs.get(d.target)?.reference || '',
        latest?.kind || '',
        latest?.reference || '',
        latest?.cancelled ? 'cancelled' : latest?.reversed ? 'reversed' : '',
        d.cadence || '',
        String(d.terms ?? ''),
        d.next?.date || '',
        d.issued ? JSON.stringify(d.issued.map((id) => refs.get(id).reference)) : '',
        JSON.stringify(d.items),
      ];
    });
  return { columns, rows };
}
module.exports = { normalize, apply, csvRows };
