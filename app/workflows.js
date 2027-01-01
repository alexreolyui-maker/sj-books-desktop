'use strict';

// These records supplement the ledger. Orders never post by themselves.
// A sale or a converted delivery refers to exactly one existing ledger entry.
const businessTypes = new Set([
  'retail',
  'services',
  'delivery',
  'mixed',
  'food',
  'trade',
  'online',
  'contractor',
  'manufacturing',
  'rental',
  'other',
]);
const defaults = { cashier: false, invoices: true, deliveries: false };

function check(condition, message) {
  if (!condition) throw Error(message);
}
function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}
function refKey(value) {
  return value.normalize('NFC').toUpperCase();
}
function settings(value = defaults) {
  check(object(value), 'Choose valid business features.');
  const features = {};
  for (const key of Object.keys(defaults)) {
    check(typeof value[key] === 'boolean', 'Choose whether to enable ' + key + '.');
    features[key] = value[key];
  }
  return features;
}

// The forms submit decimal strings. Compute the complete total before narrowing
// to integer cents. Stored item lists are checked again on every restore.
function fromItems(rows) {
  const { parseMoney, fields } = require('./ledger');
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= 1000, 'Enter 1 to 1,000 items.');
  let total = 0n;
  const items = rows.map((item) => {
    check(object(item), 'Enter valid document items.');
    const qty = Number(item.qty);
    check(
      ['string', 'number'].includes(typeof item.qty) &&
        /^\d+$/.test(String(item.qty)) &&
        Number.isSafeInteger(qty) &&
        qty > 0,
      'Use whole numbers of at least 1 for quantities.',
    );
    const price = parseMoney(item.price);
    total += BigInt(qty) * BigInt(price);
    return { description: item.description, qty, price };
  });
  check(total > 0n && total <= BigInt(fields.MAX_AMOUNT), 'Enter a positive total up to 999,999,999,999.99.');
  return { items, amount: Number(total) };
}

function normalize(book) {
  // Lazy import keeps the same field validators in use during ledger replay.
  const { text, identifier, day, lineItems, MAX_AMOUNT } = require('./ledger').fields;
  const { businessType = 'other', demo = false, orders = [], sales = [] } = book;
  check(businessTypes.has(businessType), 'Choose a valid business type.');
  check(typeof demo === 'boolean', 'Invalid practice company setting.');
  check(Array.isArray(orders) && Array.isArray(sales), 'Invalid delivery or cash sale records.');
  const profile = { businessType, features: settings(book.features), demo, orders: [], sales: [] };
  if (!orders.length && !sales.length) return profile;

  const entries = new Map(),
    incomeRefs = new Map();
  for (const entry of book.entries) {
    check(object(entry), 'Expected a transaction.');
    entries.set(identifier(entry.id, 'Transaction ID'), entry);
    if (sales.length && text(entry.type, 'Type', 20, true) === 'income') {
      const ref = refKey(text(entry.reference, 'Reference', 120));
      if (ref) incomeRefs.set(ref, (incomeRefs.get(ref) || 0) + 1);
    }
  }
  function lines(items, amount) {
    check(Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT, 'Invalid document total.');
    check(Array.isArray(items) && items.length, 'Include at least one item.');
    return lineItems(items, true, amount);
  }

  const orderIds = new Set(),
    orderRefs = new Set(),
    linked = new Set();
  for (const order of orders) {
    check(object(order), 'Invalid delivery order.');
    const id = identifier(order.id, 'Delivery ID');
    const date = day(order.date, 'Delivery date');
    const party = text(order.party, 'Customer', 200, true);
    const reference = text(order.reference, 'Delivery reference', 120, true);
    const address = text(order.address, 'Delivery address', 2000);
    const description = text(order.description, 'Delivery notes', 2000);
    const { amount, cancelled } = order;
    const items = lines(order.items, amount);
    const invoiceId = order.invoiceId === '' ? '' : identifier(order.invoiceId, 'Invoice ID');
    check(typeof cancelled === 'boolean', 'Invalid cancellation status.');
    check(!orderIds.has(id) && !entries.has(id), 'Duplicate delivery ID.');
    check(!orderRefs.has(refKey(reference)), 'This delivery reference is already in use.');
    orderIds.add(id);
    orderRefs.add(refKey(reference));
    if (invoiceId) {
      const invoice = entries.get(invoiceId);
      check(!cancelled && invoice?.type === 'invoice', 'A delivery must link to a valid invoice.');
      check(!linked.has(invoiceId), 'The invoice is already linked to another delivery.');
      check(day(invoice.date, 'Invoice date') >= date, 'An invoice cannot precede delivery.');
      check(invoice.party === party && invoice.amount === amount, 'The invoice must match the delivery.');
      const invoiced = lines(invoice.items, amount);
      check(
        items.length === invoiced.length &&
          items.every(
            (item, i) =>
              item.description === invoiced[i].description &&
              item.qty === invoiced[i].qty &&
              item.price === invoiced[i].price,
          ),
        'The invoice items must match the delivery.',
      );
      linked.add(invoiceId);
    }
    profile.orders.push({
      id,
      date,
      reference,
      party,
      address,
      description,
      items,
      amount,
      invoiceId,
      cancelled,
    });
  }

  for (const sale of sales) {
    check(object(sale), 'Invalid cash sale.');
    const entryId = identifier(sale.entryId, 'Cash sale ID');
    const entry = entries.get(entryId);
    check(entry?.type === 'income', 'Cash sale must link to income.');
    check(!linked.has(entryId), 'Duplicate cash sale.');
    const reference = text(entry.reference, 'Cash sale reference', 120, true);
    check(incomeRefs.get(refKey(reference)) === 1, 'This cash sale reference is already in use.');
    const items = lines(sale.items, entry.amount);
    const { tendered } = sale;
    check(
      Number.isSafeInteger(tendered) && tendered >= entry.amount && tendered <= MAX_AMOUNT,
      'Enter cash received of at least the sale total.',
    );
    linked.add(entryId);
    profile.sales.push({ entryId, items, tendered });
  }
  return profile;
}

function requireFeature(book, feature) {
  const labels = { cashier: 'Cashier', invoices: 'Invoices', deliveries: 'Delivery orders' };
  check(book.features[feature] === true, 'Enable ' + labels[feature] + ' in Settings first.');
}
function pendingOrder(book, orderId) {
  requireFeature(book, 'deliveries');
  const order = book.orders.find((item) => item.id === orderId);
  check(order, 'Delivery order not found.');
  check(!order.cancelled, 'This delivery was cancelled.');
  check(!order.invoiceId, 'This delivery has already been invoiced.');
  return order;
}

module.exports = { normalize, fromItems, requireFeature, pendingOrder };
