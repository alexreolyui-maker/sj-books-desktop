'use strict';
const { randomUUID } = require('node:crypto');
const nature = require('./nature');
const check = (ok, message) => {
  if (!ok) throw Error(message);
};
const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const kinds = [
  'note',
  'cheque',
  'project',
  'agent',
  'area',
  'team',
  'tax',
  'currency',
  'term',
  'template',
  'transfer',
];
function normalize(book) {
  const { text, day, identifier, MAX_AMOUNT, journalAccount } = require('./ledger').fields;
  const { controls: c = {} } = book;
  check(obj(c), 'Invalid company controls.');
  const settings = c.settings === undefined ? {} : c.settings;
  check(obj(settings), 'Invalid company settings.');
  const preset = nature.defaults(book.businessType);
  const tools = {};
  for (const name of nature.names.slice(3)) {
    const value = settings[name] === undefined ? preset[name] : settings[name];
    check(typeof value === 'boolean', 'Choose your business tools.');
    tools[name] = value;
  }
  const options = {
    ...tools,
    nature: text(settings.nature, 'Business activity', 160),
    terms: settings.terms === undefined ? 30 : settings.terms,
    footer: text(settings.footer, 'Footer', 500),
  };
  check(
    Number.isInteger(options.terms) && options.terms >= 0 && options.terms <= 3650,
    'Use 0 to 3650 days for payment terms.',
  );
  for (const [k, value] of Object.entries({ invoice: 'INV-', bill: 'BILL-', delivery: 'DO-', cash: 'CS-' })) {
    options[k] = text(settings[k] === undefined ? value : settings[k], 'Document prefix', 20, true);
    check(
      /^[\p{L}\p{N}][\p{L}\p{N}._ /-]*$/u.test(options[k]),
      'Start document prefixes with a letter or number.',
    );
  }
  const { audit = [], records = [], files = [] } = c;
  check([audit, records, files].every(Array.isArray), 'Invalid business history.');
  const seen = new Set(),
    entries = new Set(book.entries.map((e) => e.id));
  const unique = (r) => {
    check(obj(r), 'Invalid record.');
    const id = identifier(r.id, 'Record ID');
    check(!seen.has(id), 'Duplicate record.');
    seen.add(id);
    return id;
  };
  return {
    settings: options,
    locked: day(c.locked, 'Locked date', false),
    audit: audit.map((a) => {
      check(
        obj(a) &&
          typeof a.at === 'string' &&
          Number.isFinite(Date.parse(a.at)) &&
          new Date(a.at).toISOString() === a.at,
        'Invalid audit date.',
      );
      return {
        at: a.at,
        event: text(a.event, 'Event', 200, true),
        detail: text(a.detail, 'Change', 1000),
        ref: text(a.ref, 'Linked ID', 128),
      };
    }),
    records: records.map((r) => {
      const id = unique(r);
      check(kinds.includes(r.kind) && typeof r.done === 'boolean', 'Invalid register entry.');
      check(
        Number.isSafeInteger(r.amount) && r.amount >= 0 && r.amount <= MAX_AMOUNT,
        'Invalid register amount.',
      );
      const item = {
        id,
        kind: r.kind,
        date: day(r.date, 'Date'),
        label: text(r.label, 'Name', 180, true),
        detail: text(r.detail, 'Description', 1000),
        amount: r.amount,
        done: r.done,
      };
      if (r.kind === 'template') {
        item.dr = text(r.dr, 'Debit', 140, true);
        item.cr = text(r.cr, 'Credit', 140, true);
        item.anchor = r.anchor;
        check(
          Number.isInteger(item.anchor) && item.anchor >= 1 && item.anchor <= 31,
          'Invalid schedule day.',
        );
        check(
          item.amount && journalAccount(item.dr) && journalAccount(item.cr) && item.dr !== item.cr,
          'Check the repeating journal accounts and amount.',
        );
      }
      return item;
    }),
    files: files.map((r) => {
      const id = unique(r),
        name = text(r.name, 'File', 140, true);
      check(
        /^[^\\/:*?"<>|\r\n]+\.(pdf|jpe?g|png)$/i.test(name),
        'Use a PDF, PNG or JPEG with a simple file name.',
      );
      check(
        typeof r.content === 'string' &&
          r.content.length <= 2796204 &&
          /^[a-zA-Z0-9+/]+={0,2}$/.test(r.content),
        'Invalid attachment.',
      );
      const raw = Buffer.from(r.content, 'base64');
      const header = /\.pdf$/i.test(name)
        ? '255044462d'
        : /\.png$/i.test(name)
          ? '89504e470d0a1a0a'
          : 'ffd8ff';
      check(
        raw.length <= 2097152 && raw.toString('hex', 0, 8).startsWith(header),
        'Choose a PDF, PNG or JPEG up to 2 MiB.',
      );
      check(r.entryId === '' || entries.has(r.entryId), 'Attachment link is invalid.');
      return { id, name, content: r.content, entryId: r.entryId, date: day(r.date, 'Date') };
    }),
  };
}
function apply(book, data) {
  const ledger = require('./ledger'),
    { day, text, identifier } = ledger.fields;
  const c = normalize(book),
    id = randomUUID();
  const b = { ...book, controls: c };
  switch (data.action) {
    case 'lock': {
      const date = day(data.date, 'Lock date', false);
      check(date !== c.locked, 'Choose a different lock date.');
      text(data.reason, 'Reason', 500, true);
      c.locked = date;
      break;
    }
    case 'settings': {
      const { terms, invoice, bill, delivery, cash, footer } = data;
      check(/^\d{1,4}$/.test(terms), 'Enter the number of days.');
      Object.assign(c.settings, { terms: Number(terms), invoice, bill, delivery, cash, footer });
      break;
    }
    case 'contra': {
      const common = {
        date: data.date,
        amount: ledger.parseMoney(data.amount),
        offset: id,
        description: text(data.description, 'Reason', 500, true),
        reference: text(data.reference, 'Reference', 120, true),
      };
      return ledger.appendMany(b, [
        { ...common, type: 'contraIn', id: randomUUID(), against: data.invoice },
        { ...common, type: 'contraOut', id: randomUUID(), against: data.bill },
      ]);
    }
    case 'record': {
      const { label, detail, kind, date, dr, cr } = data;
      const amount = ledger.parseMoney(data.amount || '0');
      if (['transfer', 'cheque', 'template'].includes(kind)) check(amount > 0, 'Enter a positive amount.');
      c.records.push({
        id,
        label,
        detail,
        kind,
        date,
        amount,
        done: false,
        dr,
        cr,
        anchor: kind === 'template' ? Number(day(date, 'First posting date').slice(-2)) : undefined,
      });
      break;
    }
    case 'toggle': {
      const item = c.records.find((r) => r.id === data.recordId);
      check(item, 'Record not found.');
      item.done = !item.done;
      break;
    }
    case 'repeat': {
      const item = c.records.find((r) => r.id === data.recordId && r.kind === 'template' && !r.done);
      check(item, 'Select an active schedule.');
      const { dr, cr, date, label, amount } = item;
      check(data.date === date, 'Review the next date again.');
      const t = new Date(date + 'T12:00:00Z');
      const next = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 2, 0, 12));
      const d = item.anchor;
      next.setUTCDate(Math.min(d, next.getUTCDate()));
      item.date = next.toISOString().slice(0, 10);
      return ledger.append(b, {
        id,
        type: 'journal',
        date,
        dr,
        cr,
        amount,
        description: label,
        reference: data.reference,
      });
    }
    case 'link': {
      const file = c.files.find((f) => f.id === data.fileId);
      check(file, 'Attachment not found.');
      file.entryId = data.entryId;
      break;
    }
    default:
      throw Error('Unknown accountant action.');
  }
  return b;
}
// Locks cover financial postings and stock changes. Existing source documents can
// still be settled or converted using a new, open accounting date.
function inspectChanges(old, next) {
  const date = old.controls.locked;
  if (!date) return;
  const allowed = (r) =>
    check(
      !r.date || r.date > date,
      'Books are locked through ' + date + '. Choose a later date or reopen the period in Accountant.',
    );
  next.entries.slice(old.entries.length).forEach(allowed);
  for (const key of ['orders', 'documents']) {
    const prev = new Map(old[key].map((r) => [r.id, r]));
    for (const r of next[key]) if (!prev.has(r.id) || prev.get(r.id).cancelled !== r.cancelled) allowed(r);
  }
  next.directory.moves.slice(old.directory.moves.length).forEach(allowed);
}
module.exports = { normalize, apply, inspectChanges };
