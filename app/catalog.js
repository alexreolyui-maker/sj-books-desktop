'use strict';

// The same unit conversions and local checklist run in Node and in the renderer.
// No service, external validation or automatic financial posting is involved.
const catalogTools = (() => {
  const labels = {
    activity: 'Activity',
    project: 'Project',
    agent: 'Agent',
    area: 'Area',
    term: 'Payment term',
    tax: 'Tax code',
    currency: 'Currency rate',
  };
  const kinds = Object.keys(labels);
  const check = (ok, message) => {
    if (!ok) throw Error(message);
  };
  const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const key = (s) => s.trim().normalize('NFC').replace(/\s+/g, ' ').toUpperCase();
  const documents = (book) => [...book.entries, ...(book.orders || []), ...(book.documents || [])];
  const empty = () => ({ enabled: false, records: [], links: [] });

  // Store decimal strings, use scaled integers and round exactly once, to
  // the nearest cent, with halves rounded up in either direction.
  function scaled(input, digits, label) {
    check(typeof input === 'string' && input.length <= 32, 'Enter a valid ' + label + '.');
    const s = input.trim();
    check(/^(?:\d+|\d*\.\d+)$/.test(s), 'Use a non-negative decimal for ' + label + '.');
    const [whole, fraction = ''] = s.split('.');
    check(fraction.length <= digits, 'Use at most ' + digits + ' decimal places for ' + label + '.');
    return BigInt((whole || '0') + fraction.padEnd(digits, '0'));
  }
  const base = 100000000n;
  function rateValue(value) {
    const rate = scaled(value, 8, 'exchange rate');
    check(rate > 0n && rate <= 999999999999999999n, 'Enter a positive exchange rate below 10 billion.');
    return rate;
  }
  function convert(value, rate, direction = 'toBase') {
    const cents = scaled(value, 2, 'amount');
    const r = rateValue(rate);
    check(['toBase', 'fromBase'].includes(direction), 'Choose the conversion direction.');
    const [a, b] = direction === 'toBase' ? [r, base] : [base, r];
    const result = (cents * a + b / 2n) / b;
    check(
      cents <= 99999999999999n && result <= 99999999999999n,
      'Amount exceeds the transaction limit.',
    );
    return Number(result);
  }
  function due(date, days) {
    const d = new Date(date + 'T00:00:00Z');
    if (
      !Number.isFinite(d.getTime()) ||
      d.toISOString().slice(0, 10) !== date ||
      !Number.isInteger(days) ||
      days < 0 ||
      days > 3650
    )
      return '';
    d.setUTCDate(d.getUTCDate() + days);
    return d.getUTCFullYear() <= 9999 ? d.toISOString().slice(0, 10) : '';
  }
  function normalize(book) {
    if (book.catalog === undefined) return empty();
    const { text, identifier, day } = require('./ledger').fields;
    const c = book.catalog;
    check(
      object(c) && typeof c.enabled === 'boolean' && Array.isArray(c.records) && Array.isArray(c.links),
      'Invalid business register.',
    );
    const ids = new Map(),
      keys = new Set();
    const records = c.records.map((r) => {
      check(
        object(r) && kinds.includes(r.kind) && typeof r.archived === 'boolean',
        'Choose a valid register entry.',
      );
      const { kind, archived } = r;
      const id = identifier(r.id, 'Register ID');
      check(!ids.has(id), 'Duplicate register ID.');
      ids.set(id, kind);
      let label = text(r.label, labels[kind], 120, true);
      check(!/[\t\r\n]/.test(label), 'Use one line for the name.');
      const row = { id, kind, label, archived, detail: text(r.detail, 'Notes', 500) };
      if (kind === 'tax') {
        check(
          scaled(r.rate, 4, 'tax percentage') <= 1000000n,
          'Choose a tax percentage from 0 to 100.',
        );
        row.rate = r.rate.trim();
      }
      if (kind === 'term') {
        check(
          Number.isInteger(r.days) && r.days >= 0 && r.days <= 3650,
          'Choose 0 to 3650 days for the payment term.',
        );
        row.days = r.days;
      }
      if (kind === 'currency') {
        row.label = label = label.toUpperCase();
        check(
          /^[A-Z]{3}$/.test(label) && label !== book.currency,
          'Choose a three-letter currency different from the base currency.',
        );
        rateValue(r.rate);
        row.rate = r.rate.trim();
        row.date = day(r.date, 'Rate date');
      }
      const name = JSON.stringify([kind, key(label), row.date || '']);
      check(
        !keys.has(name),
        kind === 'currency'
          ? 'A rate for this currency and date already exists.'
          : 'This name already exists in the register.',
      );
      keys.add(name);
      return row;
    });
    const docs = new Set(c.links.length ? documents(book).map((e) => e.id) : []);
    const linked = new Set();
    const links = c.links.map((link) => {
      check(object(link) && object(link.tags), 'Invalid document tags.');
      const entryId = identifier(link.entryId, 'Document ID');
      check(docs.has(entryId) && !linked.has(entryId), 'Select a unique document in this business.');
      linked.add(entryId);
      const tags = {};
      for (const [kind, id] of Object.entries(link.tags)) {
        check(
          kinds.includes(kind) && ids.get(id) === kind,
          'Select a matching tag from this business.',
        );
        tags[kind] = id;
      }
      check(Object.keys(tags).length > 0, 'Empty document tags.');
      return { entryId, tags };
    });
    return { enabled: c.enabled, records, links };
  }
  function apply(book, data) {
    check(object(data), 'Choose a register action.');
    const { randomUUID } = require('node:crypto');
    const catalog = normalize(book);
    const result = { ...book, catalog };
    const { action, recordId, entryId } = data;
    if (action === 'toggle') {
      check(typeof data.enabled === 'boolean', 'Choose whether to show the local checklist.');
      catalog.enabled = data.enabled;
    } else if (action === 'defaults') {
      const nature = require('./ledger').fields.text(data.nature, 'Business activity', 160);
      check(
        ['number', 'string'].includes(typeof data.terms) &&
          /^\d{1,4}$/.test(String(data.terms)) &&
          Number(data.terms) <= 3650,
        'Choose 0 to 3650 days for the default payment term.',
      );
      result.controls = {
        ...book.controls,
        settings: { ...book.controls.settings, nature, terms: Number(data.terms) },
      };
    } else if (action === 'save') {
      const { kind, label, detail, rate, date } = data;
      const row = { id: recordId || randomUUID(), kind, label, detail, rate, date, archived: false };
      if (kind === 'term') {
        check(
          ['string', 'number'].includes(typeof data.days) && /^\d{1,4}$/.test(String(data.days)),
          'Use a whole number of days.',
        );
        row.days = Number(data.days);
      }
      if (recordId) {
        const idx = catalog.records.findIndex((r) => r.id === recordId && r.kind === kind);
        check(idx >= 0, 'Choose a register entry in this business.');
        check(
          !catalog.links.some((l) => Object.values(l.tags).includes(recordId)),
          'A tagged record is in use. Archive it and add a new one.',
        );
        row.archived = catalog.records[idx].archived;
        catalog.records[idx] = row;
      } else catalog.records.push(row);
    } else if (action === 'archive') {
      const r = catalog.records.find((r) => r.id === recordId);
      check(r, 'Choose a register entry in this business.');
      r.archived = !r.archived;
    } else if (action === 'tag') {
      const target = documents(book).find((d) => d.id === entryId);
      check(target && object(data.tags), 'Choose a document in this business.');
      const lock = book.controls?.locked;
      check(!lock || target.date > lock, 'The document is in a locked period.');
      const current = catalog.links.find((l) => l.entryId === entryId);
      const tags = {};
      for (const [kind, id] of Object.entries(data.tags)) {
        check(kinds.includes(kind), 'Choose a valid tag type.');
        if (id === '') continue;
        const r = catalog.records.find((r) => r.id === id && r.kind === kind);
        check(
          r && (!r.archived || current?.tags[kind] === id),
          'Choose an active tag in this business.',
        );
        tags[kind] = id;
      }
      catalog.links = catalog.links.filter((l) => l.entryId !== entryId);
      if (Object.keys(tags).length) catalog.links.push({ entryId, tags });
    } else throw Error('Unknown register action.');
    result.catalog = normalize(result);
    return result;
  }

  // Optional local completeness reminders. Never infer eligibility or tax
  // compliance from these fields. Hide reversed sales and all other books.
  function readiness(book) {
    if (!book.catalog?.enabled) return [];
    const reversed = new Set(book.entries.filter((e) => e.type === 'reversal').map((e) => e.against));
    const contacts = new Map((book.directory?.contacts || []).map((c) => [key(c.name), c]));
    const links = new Map(book.catalog.links.map((l) => [l.entryId, l.tags]));
    return book.entries
      .filter((e) => e.type === 'invoice' && !reversed.has(e.id))
      .map((invoice) => {
        const missing = [];
        if (!book.registration) missing.push('Business registration');
        if (!book.address) missing.push('Business address');
        if (!book.controls?.settings?.nature && !links.get(invoice.id)?.activity)
          missing.push('Business activity');
        if (!contacts.get(key(invoice.party))?.address) missing.push('Customer address');
        if (!invoice.items?.length) missing.push('Itemized lines');
        if (!links.get(invoice.id)?.tax) missing.push('Tax code tag');
        return { invoice, missing };
      })
      .sort((a, b) => b.invoice.date.localeCompare(a.invoice.date));
  }
  return { labels, kinds, documents, normalize, apply, convert, due, readiness };
})();
if (typeof module === 'object') module.exports = catalogTools;
