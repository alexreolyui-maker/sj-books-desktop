'use strict';

const { randomUUID } = require('node:crypto');
const Papa = require('./vendor/papaparse.min.js');
const { createAppender, parseMoney, report, fields } = require('./ledger.js');

const columns = ['date', 'type', 'party', 'description', 'category', 'amount', 'reference', 'due'];
const extra = ['currency', 'id', 'against', 'items'];
const supported = new Set(['income', 'expense', 'invoice', 'bill', 'opening']);
const maxBytes = 2 * 1024 * 1024;
const maxRows = 2000;

// Never convert to floating point dollars, even when writing a report.
function decimal(cents) {
  if (!Number.isSafeInteger(cents)) throw new Error('Invalid amount in report.');
  const digits = String(Math.abs(cents)).padStart(3, '0');
  return (cents < 0 ? '-' : '') + digits.slice(0, -2) + '.' + digits.slice(-2);
}

// Neutralise formulas in text fields, leaving signed monetary columns numeric.
// Double a genuine initial apostrophe too so the prefix can be undone on import.
const formula = /^(?:['\t\r\n]|[\s\p{Cf}]*[=+@\-＝＋＠－])/u;
function cell(value = '') {
  const str = String(value);
  return formula.test(str) ? "'" + str : str;
}

function unescapeCell(value) {
  const trimmed = value.trim();
  return trimmed.startsWith("'") && formula.test(trimmed.slice(1)) ? trimmed.slice(1) : trimmed;
}

function encode(header, values) {
  return '\uFEFF' + Papa.unparse([header, ...values], { newline: '\r\n', quotes: true }) + '\r\n';
}

function template() {
  return encode(columns, [
    ['2026-01-03', 'income', 'Example Coffee', 'Design work', 'Sales', '850.00', 'SALE-001', ''],
    ['2026-01-04', 'expense', 'Example Paper', 'Envelopes', 'Supplies', '24.90', 'EXP-001', ''],
    ['2026-01-05', 'invoice', 'Example Design', 'Signage', 'Sales', '320.00', 'INV-001', '2026-02-04'],
    ['2026-01-06', 'bill', 'Example Print', 'Labels', 'Supplies', '72.50', 'BILL-001', '2026-01-20'],
  ]);
}

function readHeader(values) {
  const names = values.map((s) => s.trim().toLowerCase());
  if (new Set(names).size !== names.length) throw new Error('Each CSV column needs a unique heading.');
  if (!['date', 'type', 'amount'].every((name) => names.includes(name))) {
    throw new Error('Use a comma-separated CSV with at least date, type and amount headings.');
  }
  const unknown = names.find((name) => !columns.includes(name) && !extra.includes(name));
  if (unknown !== undefined)
    throw new Error('Unrecognised column "' + unknown.slice(0, 60) + '". Use the CSV template.');
  return names;
}

// Compare the business details people can edit, independent of locally
// assigned IDs. An omitted category must match its normalized ledger default.
function fingerprint(entry) {
  const key = (s) => (s || '').trim().normalize('NFC').replace(/\s+/g, ' ').toUpperCase();
  return JSON.stringify([
    entry.type,
    entry.date,
    entry.amount,
    key(entry.party),
    key(entry.description),
    key(entry.category || fields.defaultCategory(entry.type)),
    fields.referenceKey(entry.type, entry.party || '', entry.reference || ''),
    entry.due || '',
    (entry.items || []).map((item) => [key(item.description), item.qty, item.price]),
  ]);
}

// Exact repeats are safe to skip. A conflicting source ID or document
// reference needs review and blocks the whole batch. Distinct IDs let a file
// represent two otherwise identical purchases without losing either one.
function duplicateCheck(book) {
  const ids = new Map(),
    amounts = new Map(),
    seen = new Set(),
    withoutSource = new Set();
  const saleIds = new Set((book.sales || []).map((sale) => sale.entryId));
  const saleRefs = new Set();
  const ref = (entry) => fields.referenceKey(entry.type, entry.party, entry.reference);
  function remember(entry) {
    const key = fingerprint(entry);
    ids.set(entry.id, key);
    if (entry.sourceId) ids.set(entry.sourceId, key);
    else withoutSource.add(key);
    seen.add(key);
    if (entry.reference) {
      const id = ref(entry);
      if (saleIds.has(entry.id)) saleRefs.add(id);
      if (!amounts.has(id)) amounts.set(id, new Set());
      amounts.get(id).add(entry.amount);
    }
  }
  for (const entry of book.entries) remember(entry);
  function matches(entry) {
    const key = fingerprint(entry);
    const source = entry.sourceId;
    if (source && ids.has(source)) {
      if (ids.get(source) !== key)
        throw Error('This CSV ID has different details. Check the original entry before importing.');
      return true;
    }
    // A cashier sale is linked to its receipt number. Reusing it for
    // unrelated income would invalidate the sale when the book is saved.
    const reference = entry.reference && ref(entry);
    const uniqueReference = entry.type === 'invoice' || entry.type === 'bill' || saleRefs.has(reference);
    const comparable = !source || uniqueReference ? seen : withoutSource;
    if (comparable.has(key)) {
      if (source) ids.set(source, key);
      return true;
    }
    const previous = reference && amounts.get(reference);
    if (previous && (uniqueReference || !previous.has(entry.amount))) {
      throw Error(
        'This reference has different details. Review the original entry or use a new reference for a distinct transaction.',
      );
    }
    return false;
  }
  return { matches, remember };
}

function preview(book, text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error('Choose a UTF-8 CSV file up to 2 MiB.');
  }
  if (/[\0\uFFFD]/.test(text)) throw new Error('Save the file as UTF-8 CSV and try again.');

  const add = createAppender(book);
  const duplicates = duplicateCheck(book);
  const result = { rows: [], valid: 0, duplicates: 0, invalid: 0 };
  let header,
    fromExport,
    line = 1,
    cursor = 0;
  const source = text.replace(/^\uFEFF/, '');

  Papa.parse(source, {
    delimiter: ',',
    dynamicTyping: false,
    step({ data, errors, meta }) {
      const start = line;
      line += (source.slice(cursor, meta.cursor).match(/\r\n|\r|\n/g) || []).length;
      cursor = meta.cursor;
      if (errors.length) throw new Error('Check quotation marks in the CSV near line ' + start + '.');
      if (data.length === 1 && !data[0].trim()) return;
      if (!header) {
        header = readHeader(data);
        fromExport = extra.every((name) => header.includes(name));
        return;
      }
      if (result.rows.length >= maxRows) throw new Error('Import up to 2,000 rows at a time.');
      const input = Object.fromEntries(
        header.map((name, i) => {
          const text = data[i] || '';
          return [name, fromExport ? unescapeCell(text) : text.trim()];
        }),
      );
      const entry = {
        id: randomUUID(),
        type: input.type.toLowerCase(),
        date: input.date,
        amount: 0,
        party: input.party || '',
        description: input.description || '',
        category: input.category || '',
        reference: input.reference || '',
        due: input.due || '',
        against: '',
        items: [],
      };
      const row = { line: start, entry, issue: '', duplicate: false };
      result.rows.push(row);
      try {
        if (data.length !== header.length)
          throw new Error('Column count differs from the headings. Check commas and quotes.');
        entry.amount = parseMoney(input.amount);
        if (input.currency && input.currency.toUpperCase() !== book.currency) {
          throw new Error('Currency must match this book (' + book.currency + ').');
        }
        if (!supported.has(entry.type) || input.against) {
          throw new Error(
            'Use income, expense, invoice, bill or opening. Restore a backup for linked entries.',
          );
        }
        let items = [];
        if (input.items) {
          try {
            items = JSON.parse(input.items);
          } catch {
            throw new Error('Invalid line items. Use the items column from an unchanged export.');
          }
          if (!Array.isArray(items)) throw new Error('Line items must be an array.');
        }
        const sourceId = fields.text(input.id, 'CSV source ID', 200).normalize('NFC');
        const document = entry.type === 'invoice' || entry.type === 'bill';
        const candidate = { ...entry, sourceId, items: fields.lineItems(items, document, entry.amount) };
        if (duplicates.matches(candidate)) {
          row.duplicate = true;
          row.issue = 'Possible duplicate in this book or file.';
          result.duplicates++;
          return;
        }
        // Only validated rows may reserve references or IDs for later rows.
        row.entry = add(candidate);
        duplicates.remember(row.entry);
        result.valid++;
      } catch (error) {
        row.issue = error.message || 'Invalid record.';
        result.invalid++;
      }
    },
  });
  if (!result.rows.length) throw new Error('No entries found. Add rows under the CSV headings.');
  return result;
}

function exportCsv(book, kind, from = '', to = '') {
  const { entries, currency } = book;
  const data = report(book, from, to);
  const inRange = (e) => (!from || e.date >= from) && (!to || e.date <= to);
  const money = cell(currency);
  // Keep the same CSV identity across multiple export/import cycles, including
  // references to an imported document on payments and reversals.
  const publicId = (entry) => entry.sourceId || entry.id;
  if (
    [
      'quotes',
      'salesorders',
      'purchaseorders',
      'goods',
      'recurring',
      'recurringbills',
      'purchaserequests',
    ].includes(kind)
  ) {
    const { columns: cols, rows } = require('./documents').csvRows(book, kind);
    return encode(
      cols,
      rows.map((row) => row.map(cell)),
    );
  }
  switch (kind) {
    case 'transactions': {
      const ids = new Map(entries.map((entry) => [entry.id, publicId(entry)]));
      return encode(
        [...columns, ...extra],
        entries
          .filter(inRange)
          .map((e) => [
            cell(e.date),
            cell(e.type),
            cell(e.party),
            cell(e.description),
            cell(e.category),
            decimal(e.amount),
            cell(e.reference),
            cell(e.due),
            money,
            cell(publicId(e)),
            cell(ids.get(e.against) || ''),
            e.items?.length ? JSON.stringify(e.items) : '',
          ]),
      );
    }
    case 'journal': {
      const lookup = new Map(entries.map((e) => [e.id, e]));
      return encode(
        ['date', 'account', 'debit', 'credit', 'currency', 'type', 'reference', 'party', 'description', 'id'],
        data.lines.map((line) => {
          const e = lookup.get(line.id);
          return [
            cell(line.date),
            cell(line.account),
            decimal(line.debit),
            decimal(line.credit),
            money,
            cell(e.type),
            cell(e.reference),
            cell(e.party),
            cell(e.description),
            cell(publicId(e)),
          ];
        }),
      );
    }
    case 'trial':
      return encode(
        ['account', 'debit', 'credit', 'currency', 'through'],
        data.trial.map((row) => [
          cell(row.account),
          decimal(row.debit),
          decimal(row.credit),
          money,
          cell(to),
        ]),
      );
    case 'outstanding':
      return encode(
        ['date', 'type', 'party', 'reference', 'due', 'total', 'outstanding', 'currency', 'through', 'id'],
        entries
          .filter((e) => data.open[e.id] > 0)
          .map((e) => [
            cell(e.date),
            cell(e.type),
            cell(e.party),
            cell(e.reference),
            cell(e.due),
            decimal(e.amount),
            decimal(data.open[e.id]),
            money,
            cell(to),
            cell(publicId(e)),
          ]),
      );
    case 'balance':
      return encode(
        ['account', 'amount', 'currency', 'through'],
        [
          ['Cash & bank', data.cash],
          ['Accounts receivable', data.receivable],
          ...data.assets,
          ['Total assets', data.totalAssets],
          ...data.debts,
          ['Accounts payable', data.payable],
          ['Equity including earnings', data.equity],
          ['Total liabilities and equity', data.totalDebts + data.equity],
        ].map(([account, value]) => [account, decimal(value), money, cell(to)]),
      );
    case 'profit':
      return encode(
        ['measure', 'amount', 'currency', 'from', 'through'],
        ['income', 'expense', 'profit'].map((name) => [
          name,
          decimal(data[name]),
          money,
          cell(from),
          cell(to),
        ]),
      );
    default:
      throw new Error('Unknown CSV export.');
  }
}

module.exports = { template, preview, exportCsv };
