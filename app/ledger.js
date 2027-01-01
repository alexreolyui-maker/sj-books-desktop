'use strict';

// Monetary values in a saved book are always integer minor units. Limit gross
// activity (including reversals) so even intermediate report totals are exact.
const MAX_AMOUNT = 99_999_999_999_999;
const takes = new Set(['receipt', 'credit', 'contraIn']);
const settles = new Set([...takes, 'payment', 'debit', 'contraOut']);
const contra = new Set(['contraIn', 'contraOut']);
const TYPES = new Set([
  'opening',
  'income',
  'expense',
  'invoice',
  'bill',
  'receipt',
  'payment',
  'reversal',
  'credit',
  'debit',
  'contraIn',
  'contraOut',
  'refundOut',
  'refundIn',
  'journal',
]);
const CASH = 'Cash & bank',
  AR = 'Accounts receivable',
  AP = 'Accounts payable';
const CAPITAL = 'Opening equity';
const requireThat = (ok, message) => {
  if (!ok) throw new Error(message);
};

function parseMoney(value) {
  requireThat(typeof value === 'string', 'Enter an amount as text.');
  const s = value.trim();
  requireThat(
    s.length <= 32 && /^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?|\.\d{1,2})$/.test(s),
    'Enter a non-negative amount with at most two decimal places, such as 125.50.',
  );
  const [whole, fraction = ''] = s.replaceAll(',', '').split('.');
  const cents = BigInt(whole || '0') * 100n + BigInt(fraction.padEnd(2, '0'));
  requireThat(cents <= BigInt(MAX_AMOUNT), 'Amount exceeds 999,999,999,999.99.');
  return Number(cents);
}

function text(value, label, limit, required = false) {
  if (value == null) value = '';
  requireThat(typeof value === 'string', label + ' must be text.');
  value = value.trim();
  requireThat(!required || value, label + ' is required.');
  requireThat(value.length <= limit, label + ' must be at most ' + limit + ' characters.');
  requireThat(!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value), label + ' contains invalid characters.');
  return value;
}

function identifier(value, label) {
  const id = text(value, label, 128, true);
  requireThat(
    /^[a-zA-Z0-9._-]+$/.test(id) &&
      !(id in Object.prototype) &&
      id !== 'prototype' &&
      id !== '.' &&
      id !== '..',
    label + ' is invalid.',
  );
  return id;
}

function day(value, label, required = true) {
  const v = text(value, label, 10, required);
  if (v === '') return v;
  const dt = new Date(v + 'T00:00:00.000Z');
  requireThat(
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      !v.startsWith('0000') &&
      Number.isFinite(dt.valueOf()) &&
      dt.toISOString().slice(0, 10) === v,
    'Enter a valid ' + label.toLowerCase() + ' in YYYY-MM-DD format.',
  );
  return v;
}

function profile(book) {
  requireThat(
    book && typeof book === 'object' && Array.isArray(book.entries),
    'Select a valid book with an entries list.',
  );
  const id = identifier(book.id, 'Book ID');
  const name = text(book.name, 'Business name', 200, true);
  const currency = text(book.currency, 'Currency', 3, true).toUpperCase();
  requireThat(/^[A-Z]{3}$/.test(currency), 'Use a three-letter currency code.');
  const created = text(book.created, 'Creation date', 24, true);
  requireThat(
    Number.isFinite(Date.parse(created)) && new Date(created).toISOString() === created,
    'The book creation date must be an ISO timestamp.',
  );
  const address = text(book.address, 'Address', 2000);
  const registration = text(book.registration, 'Registration', 200);
  const email = text(book.email, 'Email', 320);
  return {
    ...book,
    ...require('./workflows').normalize(book),
    id,
    name,
    currency,
    address,
    registration,
    email,
    created,
    entries: [],
  };
}

// A vendor's invoice number is unique to that vendor. Our own invoices use a
// single sequence. Preserve the old reference rules for existing books.
function referenceKey(type, party, reference) {
  const supplier = type === 'bill' ? party.trim().normalize('NFC').replace(/\s+/g, ' ').toUpperCase() : '';
  return JSON.stringify([type, supplier, reference.trim().normalize('NFC').toUpperCase()]);
}

function defaultCategory(type) {
  if (type === 'income' || type === 'invoice') return 'Sales';
  if (type === 'expense' || type === 'bill') return 'General expenses';
  return '';
}

function lineItems(items, document, amount) {
  if (items === undefined || items === null) return [];
  requireThat(Array.isArray(items) && items.length <= 1000, 'Use an array of up to 1,000 items.');
  if (!items.length) return [];
  requireThat(document, 'Items can only be added to invoices and bills.');
  let total = 0n;
  const result = [];
  for (const item of items) {
    requireThat(item && typeof item === 'object' && !Array.isArray(item), 'Enter valid document items.');
    const { qty, price } = item;
    const description = text(item.description, 'Item description', 2000, true);
    requireThat(Number.isSafeInteger(qty) && qty > 0, 'Use a positive whole number for quantity.');
    requireThat(
      Number.isSafeInteger(price) && price >= 0 && price <= MAX_AMOUNT,
      'Enter a valid unit price in cents.',
    );
    total += BigInt(qty) * BigInt(price);
    result.push({ description, qty, price: price === 0 ? 0 : price });
  }
  requireThat(total === BigInt(amount), 'The line items must add up to the document amount.');
  return result;
}

// Replay in posting order, including when restoring a backup. Each document
// keeps a date-ordered settlement history so a backdated receipt cannot
// overpay a document even temporarily, before a later reversal took effect.
function journalAccount(a) {
  return a === CASH || a === CAPITAL || /^(Asset|Liability|Equity|Income|Expense) · \S.{0,119}$/u.test(a);
}
function indexBook(source) {
  const book = profile(source);
  const byId = new Map(),
    sourceIds = new Set(),
    documents = new Map(),
    references = new Set(),
    reversed = new Set();
  let total = 0,
    opening = '',
    previousFloor = '',
    firstActivity = '',
    lastOpeningReversal = '';

  function add(input, replay = false) {
    requireThat(input && typeof input === 'object' && !Array.isArray(input), 'Expected a transaction.');
    const id = identifier(input.id, 'Transaction ID');
    requireThat(!byId.has(id) && !sourceIds.has(id), 'Transaction ID already exists.');
    // External identifiers are opaque text. Keep them distinct from the local
    // identifiers used by payments and reversals, including after a restore.
    const sourceId = text(input.sourceId, 'CSV source ID', 200).normalize('NFC');
    if (sourceId)
      requireThat(
        sourceId !== id && !byId.has(sourceId) && !sourceIds.has(sourceId),
        'CSV source ID already exists.',
      );
    const type = text(input.type, 'Type', 20, true);
    requireThat(TYPES.has(type), 'Unknown transaction type.');
    const date = day(input.date, 'Date');
    const document = type === 'invoice' || type === 'bill';
    const settlement = settles.has(type);
    const undo = type === 'reversal';
    const against = text(input.against, 'Linked transaction ID', 128, settlement || undo);
    requireThat(!against || settlement || undo, 'This transaction cannot be linked to another entry.');
    const target = byId.get(against);
    if (against) {
      requireThat(target, 'Linked transaction was not found.');
      requireThat(!reversed.has(against), 'This transaction has already been reversed.');
      requireThat(date >= target.date, 'The date cannot precede the linked transaction.');
      if (undo) requireThat(target.type !== 'reversal', 'A reversal cannot itself be reversed.');
      else
        requireThat(
          target.type === (takes.has(type) ? 'invoice' : 'bill'),
          takes.has(type) ? 'Select an invoice for this receipt.' : 'Select a bill for this payment.',
        );
    }

    const amount = undo && input.amount == null ? target.amount : input.amount;
    requireThat(
      Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT,
      'Enter a positive amount up to 999,999,999,999.99.',
    );
    requireThat(!undo || amount === target.amount, 'A reversal must match the original amount.');
    requireThat(total <= Number.MAX_SAFE_INTEGER - amount, 'Book total exceeds the exact calculation limit.');
    const description = text(input.description, 'Description', 2000);
    const reference = text(input.reference, 'Reference', 120, document);
    const due = day(input.due, 'Due date', false);
    requireThat(!due || (document && due >= date), 'Due dates must be on or after the invoice or bill date.');
    const items = lineItems(input.items, document, amount);
    let party = text(input.party, 'Customer or supplier', 200, document);
    const refKey = document ? referenceKey(type, party, reference) : '';
    requireThat(
      !document || !references.has(refKey),
      type === 'bill'
        ? 'This bill reference is already in use for this supplier.'
        : 'This invoice reference is already in use.',
    );
    let category = text(input.category, 'Category', 120);
    if (target) {
      requireThat(
        !party || party === target.party,
        'The customer or supplier must match the linked transaction.',
      );
      party = target.party;
      if (undo || type === 'credit' || type === 'debit') category = target.category;
    }
    if (!category) category = defaultCategory(type);
    const entry = { id, type, date, party, description, category, amount, reference, due, against, items };
    if (type === 'journal') {
      for (const side of ['dr', 'cr']) {
        const a = text(input[side], 'Account', 140, true);
        requireThat(journalAccount(a), 'Choose a valid journal account.');
        entry[side] = a;
      }
      requireThat(entry.dr !== entry.cr, 'Choose different debit and credit accounts.');
      requireThat(description && reference, 'Enter a journal reference and explanation.');
    }
    if (contra.has(type)) entry.offset = identifier(input.offset, 'Contra pair');
    if (['credit', 'debit', 'refundOut', 'refundIn', 'journal'].includes(type)) {
      requireThat(reference && description, 'Enter a reference and a reason.');
      const key = referenceKey(type, '', reference);
      requireThat(!references.has(key), 'This reference is already in use.');
      references.add(key);
    }
    if (sourceId) entry.sourceId = sourceId;
    if (!replay && undo && target.type === 'opening') {
      requireThat(
        date === target.date,
        'Reverse the opening balance on its original date, ' + target.date + '.',
      );
    }
    if (type === 'opening') {
      requireThat(!opening, 'An opening balance already exists.');
      // 0.1.0 could reverse an opening after posting intervening transactions.
      // A replacement on that exact date preserves all earlier report cutoffs
      // without overlapping the opening that was subsequently reversed.
      if (firstActivity && lastOpeningReversal > firstActivity) {
        requireThat(
          date === lastOpeningReversal,
          'Use the previous opening reversal date, ' + lastOpeningReversal + ', for this replacement.',
        );
      } else {
        requireThat(
          date >= lastOpeningReversal,
          'The previous opening balance was still active on this date.',
        );
        requireThat(
          !firstActivity || date <= firstActivity,
          'The opening date must be on or before the first transaction.',
        );
      }
    } else if (opening) {
      requireThat(date >= opening, 'The transaction cannot precede the opening balance.');
    }

    if (undo && documents.has(against)) {
      const doc = documents.get(against);
      requireThat(doc.balance === target.amount, 'Reverse all receipts or payments for this document first.');
      requireThat(
        !doc.events.length || doc.events.at(-1).date <= date,
        'The reversal date must be on or after the last settlement reversal.',
      );
    }

    const undoSettlement = undo && settles.has(target.type);
    if (settlement || undoSettlement) {
      const doc = documents.get(settlement ? against : target.against);
      const delta = settlement ? -amount : amount;
      let position = doc.events.length,
        available = doc.balance;
      requireThat(available + delta >= 0, 'Amount exceeds the outstanding balance.');
      while (position > 0 && doc.events[position - 1].date > date) {
        available -= doc.events[--position].delta;
        requireThat(available + delta >= 0, 'This date would overpay the document before a later reversal.');
      }
      // No index changes occur until the entire entry has passed validation.
      doc.events.splice(position, 0, { date, delta });
      doc.balance += delta;
    }

    if (document) {
      references.add(refKey);
      documents.set(id, { balance: amount, events: [] });
    }
    // A repaired legacy book can still receive entries for its earlier active period.
    if (type === 'opening') {
      opening =
        firstActivity && firstActivity < date
          ? previousFloor && previousFloor < firstActivity
            ? previousFloor
            : firstActivity
          : date;
    } else if (undo && target.type === 'opening') {
      previousFloor = opening;
      opening = '';
      lastOpeningReversal = date;
    } else if (!firstActivity || firstActivity > date) firstActivity = date;
    if (undo) reversed.add(against);
    total += amount;
    if (sourceId) sourceIds.add(sourceId);
    byId.set(id, entry);
    book.entries.push(entry);
    return entry;
  }
  for (const entry of source.entries) add(entry, true);
  verifyContras(book.entries);
  for (const mod of ['documents', 'directory', 'finance', 'controls', 'catalog', 'mail'])
    book[mod] = require('./' + mod).normalize(book);
  return { book, add, byId };
}

function verifyContras(entries) {
  const pairs = new Map(),
    undone = new Map(),
    refs = new Set();
  for (const e of entries) {
    if (e.type === 'reversal') undone.set(e.against, e.date);
    if (!contra.has(e.type)) continue;
    const group = pairs.get(e.offset) || [];
    group.push(e);
    pairs.set(e.offset, group);
  }
  for (const group of pairs.values()) {
    const [a, b] = group;
    const key = referenceKey('contra', '', a.reference);
    requireThat(
      a.reference && a.reference === b?.reference && !refs.has(key),
      'Use a unique matching contra reference.',
    );
    refs.add(key);
    requireThat(
      group.length === 2 &&
        a.type !== b.type &&
        a.amount === b.amount &&
        a.date === b.date &&
        a.party.trim().normalize('NFC').toUpperCase() === b.party.trim().normalize('NFC').toUpperCase() &&
        undone.get(a.id) === undone.get(b.id),
      'A contra needs equal, simultaneous offsets for the same contact.',
    );
  }
}
function appendMany(book, inputs) {
  requireThat(Array.isArray(inputs), 'Expected a transaction list.');
  const state = indexBook(book);
  for (const input of inputs) state.add(input);
  verifyContras(state.book.entries);
  return state.book;
}

function createAppender(book) {
  const { add } = indexBook(book);
  return (input) => {
    const entry = add(input);
    return { ...entry, items: entry.items.map((item) => ({ ...item })) };
  };
}

function append(book, input) {
  return appendMany(book, [input]);
}
function validate(book) {
  return indexBook(book).book;
}

function pair(entry) {
  switch (entry.type) {
    case 'opening':
      return [CASH, CAPITAL];
    case 'income':
      return [CASH, 'Income · ' + entry.category];
    case 'expense':
      return ['Expense · ' + entry.category, CASH];
    case 'invoice':
      return [AR, 'Income · ' + entry.category];
    case 'bill':
      return ['Expense · ' + entry.category, AP];
    case 'credit':
      return ['Income · ' + entry.category, AR];
    case 'debit':
      return [AP, 'Expense · ' + entry.category];
    case 'contraIn':
      return ['Contra clearing', AR];
    case 'contraOut':
      return [AP, 'Contra clearing'];
    case 'refundOut':
      return ['Income · ' + (entry.category || 'Sales returns'), CASH];
    case 'refundIn':
      return [CASH, 'Expense · ' + (entry.category || 'Purchase returns')];
    case 'journal':
      return [entry.dr, entry.cr];
    case 'receipt':
      return [CASH, AR];
    case 'payment':
      return [AP, CASH];
  }
}

function report(source, from = '', to = '') {
  from = day(from, 'Start date', false);
  to = day(to, 'End date', false);
  requireThat(!from || !to || from <= to, 'Start date must be on or before end date.');
  const { book, byId } = indexBook(source);
  const balances = new Map(),
    lines = [],
    open = {},
    reversed = [];
  let income = 0,
    expense = 0;
  const balance = (account) => balances.get(account) || 0;
  // Stable sort preserves posting order for same-day reversals and receipts.
  const rows = book.entries
    .filter((e) => !to || e.date <= to)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const row of rows) {
    const { id, date, amount } = row;
    const undo = row.type === 'reversal';
    const entry = undo ? byId.get(row.against) : row;
    if (undo) reversed.push(entry.id);
    const delta = undo ? -amount : amount;
    if (entry.type === 'invoice' || entry.type === 'bill') open[entry.id] = undo ? 0 : amount;
    if (settles.has(entry.type)) open[entry.against] -= delta;

    const [debit, credit] = undo ? pair(entry).reverse() : pair(entry);
    balances.set(debit, balance(debit) + amount);
    balances.set(credit, balance(credit) - amount);
    if (from && date < from) continue;
    if (debit.startsWith('Income · ')) income -= amount;
    if (credit.startsWith('Income · ')) income += amount;
    if (debit.startsWith('Expense · ')) expense += amount;
    if (credit.startsWith('Expense · ')) expense -= amount;
    lines.push(
      { id, date, account: debit, debit: amount, credit: 0 },
      { id, date, account: credit, debit: 0, credit: amount },
    );
  }
  const trial = Array.from(balances, ([account, net]) => ({
    account,
    debit: Math.max(net, 0),
    credit: Math.max(-net, 0),
  }));
  const cash = balance(CASH),
    receivable = balance(AR),
    payable = -balance(AP) || 0;
  const assets = trial
    .filter((r) => r.account.startsWith('Asset · '))
    .map((r) => [r.account, r.debit - r.credit]);
  const debts = trial
    .filter((r) => r.account.startsWith('Liability · '))
    .map((r) => [r.account, r.credit - r.debit]);
  const totalAssets = assets.reduce((n, [, amount]) => n + amount, cash + receivable);
  const totalDebts = debts.reduce((n, [, amount]) => n + amount, payable);
  return {
    assets,
    debts,
    totalAssets,
    totalDebts,
    cash,
    receivable,
    payable,
    income,
    expense,
    profit: income - expense,
    equity: totalAssets - totalDebts,
    trial,
    lines,
    open,
    reversed,
  };
}

module.exports = { parseMoney, append, appendMany, createAppender, validate, report };
module.exports.fields = {
  journalAccount,
  pair,
  day,
  text,
  identifier,
  lineItems,
  MAX_AMOUNT,
  referenceKey,
  defaultCategory,
};
