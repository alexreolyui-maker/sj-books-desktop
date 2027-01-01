'use strict';
const { DatabaseSync } = require('node:sqlite');
const { randomUUID, createHash } = require('node:crypto');
const ledger = require('./ledger');
const csv = require('./csv');
const { fromItems, pendingOrder, requireFeature } = require('./workflows');
const day = (d = new Date()) =>
  [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join(
    '-',
  );
const iso = () => new Date().toISOString();
const digest = (obj) => createHash('sha256').update(JSON.stringify(obj)).digest('hex');
function makeBackup(book) {
  // Older readers ignore additional fields and could silently drop delivery
  // orders and receipt details. Make them reject the new format instead.
  const data = { format: 'SJ Books Desktop', schema: 3, saved: iso(), book: ledger.validate(book) };
  return JSON.stringify({ ...data, sha256: digest(data) });
}
function readBackup(str) {
  let data;
  try {
    data = JSON.parse(str);
  } catch {
    throw Error('This file is not a valid SJ Books backup.');
  }
  if (data?.format !== 'SJ Books Desktop' || ![1, 2, 3].includes(data.schema))
    throw Error('Choose a version 1, 2 or 3 SJ Books Desktop backup.');
  const { sha256, ...body } = data;
  if (sha256 !== digest(body)) throw Error('Backup check failed. Please use an intact copy.');
  if (!data.book || !Array.isArray(data.book.entries)) throw Error('Invalid backup contents.');
  const {
    id,
    name,
    currency,
    address,
    registration,
    email,
    created,
    entries,
    businessType,
    features,
    orders,
    sales,
    demo,
  } = data.book;
  const additions = ['directory', 'documents', 'finance', 'controls', 'catalog', 'mail'];
  if (data.schema === 3 && additions.some((k) => !Object.hasOwn(data.book, k)))
    throw Error('Missing workspace data in this backup.');
  if (data.schema >= 2 && [businessType, features, orders, sales, demo].includes(undefined))
    throw Error('This backup is missing business information.');
  return ledger.validate({
    ...(data.schema === 3 ? Object.fromEntries(additions.map((k) => [k, data.book[k]])) : {}),
    id,
    name,
    currency,
    address,
    registration,
    email,
    created,
    entries,
    businessType,
    features,
    orders,
    sales,
    demo,
  });
}
function newBook(p) {
  const { name, currency, address, registration, email, businessType, features } = p;
  let b = ledger.validate({
    id: randomUUID(),
    name,
    currency,
    address,
    registration,
    email,
    businessType,
    features,
    controls: { settings: p.tools },
    created: iso(),
    entries: [],
  });
  if (p.start && ledger.parseMoney(p.start) > 0)
    b = ledger.append(b, {
      type: 'opening',
      date: p.date,
      description: 'Opening balance',
      amount: ledger.parseMoney(p.start),
      id: randomUUID(),
    });
  return b;
}
function example() {
  const d = new Date();
  const at = (month, dt) => day(new Date(d.getFullYear(), d.getMonth() + month, dt));
  const ago = (n) => at(0, d.getDate() - n);
  const b = newBook({
    name: 'Maple Studio',
    currency: 'MYR',
    email: 'hello@example.com',
    address: '18 Orchard Walk\nExample City',
    date: at(-6, 1),
    start: '2400',
  });
  let rows = [];
  const push = (type, date, party, category, description, amount, reference = '', due = '', against = '') => {
    const id = randomUUID();
    rows.push({ type, date, party, category, description, amount, reference, due, against, id });
    return id;
  };
  for (let i = 0; i < 6; i++) {
    push(
      'income',
      at(i - 6, 5),
      'Sunny Paper Co.',
      'Design',
      'Seasonal packaging',
      [315000, 468000, 400000, 549000, 483000, 669000][i],
    );
    push('expense', at(i - 6, 11), 'Orchard Works', 'Rent', 'Shared studio', 85000);
    push(
      'expense',
      at(i - 6, 20),
      'Eastside Print',
      'Supplies',
      'Paper and printing',
      [68000, 132000, 91000, 237000, 121000, 186000][i],
    );
  }
  push('invoice', ago(24), 'Cloudline Coffee', 'Design', 'Menu illustrations', 124000, 'INV-0001', ago(3));
  const ref = push(
    'invoice',
    ago(10),
    'Fern & Finch',
    'Design',
    'Brand identity',
    275000,
    'INV-0002',
    ago(-12),
  );
  push('bill', ago(5), 'Lake Paper Co.', 'Supplies', 'Stationery', 45650, 'BILL-0001', ago(-6));
  push('receipt', ago(4), 'Fern & Finch', '', 'Deposit', 100000, 'RC-0001', '', ref);
  push('expense', ago(2), 'City Couriers', 'Delivery', 'Sample delivery', 6820);
  push('invoice', ago(1), 'Daylight Market', 'Design', 'Window graphics', 68000, 'INV-0003', ago(-13));
  push('income', ago(0), 'Moss Design', 'Design', 'Consultation', 96000);
  return ledger.appendMany(b, rows);
}
class Store {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS books(id TEXT PRIMARY KEY, name TEXT NOT NULL, payload TEXT NOT NULL,rev INTEGER NOT NULL, demo INTEGER NOT NULL,backup TEXT,backrev INTEGER);
      CREATE TABLE IF NOT EXISTS prefs(k TEXT PRIMARY KEY,v TEXT NOT NULL);`);
  }
  close() {
    this.db.close();
  }
  pref(k) {
    return this.db.prepare('SELECT v FROM prefs WHERE k=?').get(k)?.v;
  }
  set(k, v) {
    this.db.prepare('INSERT OR REPLACE INTO prefs VALUES (?,?)').run(k, v);
  }
  active() {
    const row = this.db.prepare('SELECT * FROM books WHERE id=?').get(this.pref('active') || '');
    if (!row) return null;
    // Version 1 kept the practice flag only in SQLite. Use that authoritative
    // flag and add defaults on read without changing the stored revision.
    const book = JSON.parse(row.payload);
    if (book?.id !== row.id || !Array.isArray(book.entries)) throw Error('Invalid stored book.');
    return { ...row, book: ledger.validate({ ...book, demo: !!row.demo }) };
  }
  current(data) {
    const r = this.active();
    if (!r || r.id !== data.id || r.rev !== data.rev)
      throw Error('This book changed. Refresh the page and try again.');
    return r;
  }
  state() {
    const a = this.active();
    const books = this.db.prepare('SELECT id,name,demo FROM books ORDER BY demo, name COLLATE NOCASE').all();
    return {
      books,
      book: a?.book,
      rev: a?.rev,
      demo: !!a?.demo,
      backup: a?.backup,
      backed: !!a && a.rev === a.backrev,
      updates: this.pref('updates') !== 'no',
      report: a ? ledger.report(a.book) : null,
    };
  }
  insert(book, demo = false) {
    const b = ledger.validate({ ...book, demo }),
      payload = JSON.stringify(b);
    if (Buffer.byteLength(payload) > 48 * 1024 * 1024)
      throw Error('This book exceeds the 48 MiB limit for this edition.');
    const taken = new Set(
      this.db
        .prepare('SELECT name FROM books')
        .all()
        .map((x) => x.name.toUpperCase()),
    );
    if (taken.has(b.name.toUpperCase()))
      throw Error('A business with that name already exists. Choose another name.');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('INSERT INTO books (id,name,payload,rev,demo) VALUES(?,?,?,1,?)')
        .run(b.id, b.name, payload, Number(demo));
      this.set('active', b.id);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return this.state();
  }
  restore(book) {
    const names = new Set(
      this.db
        .prepare('SELECT name FROM books')
        .all()
        .map((x) => x.name.toUpperCase()),
    );
    let name = book.name,
      i = 1;
    while (names.has(name.toUpperCase())) name = book.name.slice(0, 176) + ' (restored ' + i++ + ')';
    return this.insert({ ...book, id: randomUUID(), name }, book.demo);
  }
  demo() {
    const r = this.db.prepare('SELECT id FROM books WHERE demo=1').get();
    if (r) return this.select(r.id);
    let b = example();
    while (this.db.prepare('SELECT 1 FROM books WHERE name=? COLLATE NOCASE').get(b.name)) b.name += ' •';
    return this.insert(b, true);
  }
  select(id) {
    if (!this.db.prepare('SELECT id FROM books WHERE id=?').get(id)) throw Error('Business not found.');
    // A damaged payload must not replace the last usable startup selection.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.set('active', id);
      const selected = this.state();
      this.db.exec('COMMIT');
      this.pending = null;
      return selected;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  save(row, b, event = 'Saved changes', detail = '') {
    if (b.id !== row.id || b.demo !== !!row.demo) throw Error('Cannot change book identity.');
    const before = ledger.validate({ ...JSON.parse(row.payload), demo: !!row.demo });
    const book = ledger.validate(b);
    require('./controls').inspectChanges(before, book);
    const added = book.entries.slice(before.entries.length);
    const source = added[0] || book.documents[before.documents.length] || book.orders[before.orders.length];
    if (added.length && event === 'Saved changes')
      event = added.length > 1 ? 'Posted ' + added.length + ' entries' : 'Posted ' + source.type;
    const summary = [detail, source?.reference, source?.date, source?.description]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 950);
    book.controls.audit = [
      ...before.controls.audit,
      { at: iso(), event, detail: summary, ref: source?.id || '' },
    ];
    book.controls = require('./controls').normalize(book);
    const payload = JSON.stringify(book);
    if (Buffer.byteLength(payload) > 48 * 1024 * 1024)
      throw Error('This book exceeds the 48 MiB limit for this edition.');
    if (
      this.db
        .prepare('SELECT id,name FROM books WHERE id<>?')
        .all(book.id)
        .some((r) => r.name.toUpperCase() === book.name.toUpperCase())
    )
      throw Error('That business name is already taken.');
    const result = this.db
      .prepare(
        "UPDATE books SET name=?,payload=?,rev=rev+1 WHERE id=? AND rev=? AND id=(SELECT v FROM prefs WHERE k='active')",
      )
      .run(book.name, payload, row.id, row.rev);
    if (result.changes !== 1) throw Error('Book changed. Please reload.');
    this.pending = null;
    return this.state();
  }
  update(data) {
    const row = this.current(data);
    const book = { ...row.book };
    for (const key of ['name', 'address', 'registration', 'email', 'businessType', 'features']) {
      if (Object.hasOwn(data.profile, key)) book[key] = data.profile[key];
    }
    if (data.profile.tools) {
      const opts = book.controls.settings;
      for (const key of ['quotes', 'stock', 'purchases', 'repeat', 'nature'])
        if (Object.hasOwn(data.profile.tools, key)) opts[key] = data.profile.tools[key];
    }
    return this.save(row, book, 'Business settings', book.businessType);
  }
  change(data) {
    const row = this.current(data);
    if (!['documents', 'finance', 'directory', 'controls', 'catalog', 'mail'].includes(data.module))
      throw Error('Unknown workspace.');
    const p = data.payload;
    if (!p || typeof p.action !== 'string' || !/^[A-Za-z0-9_-]{1,50}$/.test(p.action))
      throw Error('Select a valid action.');
    const changed = require('./' + data.module).apply(row.book, p);
    const description =
      p.action === 'lock'
        ? (p.date ? 'Through ' + p.date : 'Reopened') + ' · ' + p.reason
        : [p.kind, p.label, p.name, p.reference].filter((t) => typeof t === 'string').join(' · ');
    return this.save(row, changed, data.module + ' · ' + p.action, description);
  }
  attach(data, file) {
    const row = this.current(data);
    row.book.controls.files.push({ id: randomUUID(), entryId: data.entryId || '', date: day(), ...file });
    return this.save(row, row.book, 'Attachment added', file.name);
  }
  post(data) {
    const row = this.current(data);
    const e = { ...data.entry, id: randomUUID() };
    e.type = ledger.fields.text(e.type, 'Type', 20, true);
    if (e.type === 'contraIn' || e.type === 'contraOut') throw Error('Use Contra to offset two documents.');
    if (e.type === 'invoice') requireFeature(row.book, 'invoices');
    if (e.type === 'reversal') {
      if (!e.description?.trim()) throw Error('Enter a reason for the reversal.');
      delete e.amount;
      const original = row.book.entries.find((r) => r.id === e.against);
      if (original?.offset) {
        const peer = row.book.entries.find((r) => r.offset === original.offset && r.id !== original.id);
        return this.save(
          row,
          ledger.appendMany(row.book, [e, { ...e, id: randomUUID(), against: peer.id }]),
          'Reversed contra',
        );
      }
    } else if (e.items?.length) {
      Object.assign(e, fromItems(e.items));
    } else e.amount = ledger.parseMoney(e.amount);
    return this.save(row, ledger.append(row.book, e));
  }
  delivery(data) {
    const row = this.current(data);
    requireFeature(row.book, 'deliveries');
    const { date, reference, party, address, description, items } = data.order;
    row.book.orders.push({
      id: randomUUID(),
      date,
      reference,
      party,
      address,
      description,
      ...fromItems(items),
      invoiceId: '',
      cancelled: false,
    });
    return this.save(row, row.book, 'Delivery created');
  }
  cancelDelivery(data) {
    const row = this.current(data);
    pendingOrder(row.book, data.orderId).cancelled = true;
    return this.save(
      row,
      row.book,
      'Delivery cancelled',
      row.book.orders.find((r) => r.id === data.orderId).reference,
    );
  }
  convertDelivery(data) {
    const row = this.current(data);
    const order = pendingOrder(row.book, data.orderId);
    requireFeature(row.book, 'invoices');
    const { date, due, reference, category } = data;
    const { party, items, amount, description } = order;
    const id = randomUUID();
    const book = ledger.append(row.book, {
      id,
      type: 'invoice',
      date,
      due,
      reference,
      category,
      party,
      items,
      amount,
      description,
    });
    // Save the link and invoice together in a single revision-checked UPDATE.
    book.orders.find((item) => item.id === order.id).invoiceId = id;
    return this.save(row, book);
  }
  checkout(data) {
    const row = this.current(data);
    requireFeature(row.book, 'cashier');
    const { date, reference, category, party } = data;
    const { items, amount } = fromItems(data.items);
    const tendered = ledger.parseMoney(data.tendered);
    const entryId = randomUUID();
    const book = ledger.append(row.book, {
      id: entryId,
      type: 'income',
      date,
      reference,
      category,
      party,
      description: 'Cash sale',
      amount,
    });
    book.sales.push({ entryId, items, tendered });
    return this.save(row, book);
  }
  preview(data, str) {
    this.pending = null;
    const row = this.current(data);
    const p = csv.preview(row.book, str);
    const token = randomUUID();
    this.pending = {
      id: row.id,
      rev: row.rev,
      token,
      entries: p.invalid ? [] : p.rows.filter((r) => !r.issue && !r.duplicate).map((r) => r.entry),
    };
    return { ...p, token };
  }
  apply(data) {
    const row = this.current(data),
      p = this.pending;
    if (!p || data.token !== p.token || p.id !== row.id || p.rev !== row.rev || !p.entries.length)
      throw Error('Preview a valid CSV again before importing.');
    return this.save(
      row,
      ledger.appendMany(row.book, p.entries),
      'CSV import',
      p.entries.length + ' entries',
    );
  }
  backed(row) {
    this.db
      .prepare('UPDATE books SET backup=?,backrev=? WHERE id=? AND rev=?')
      .run(iso(), row.rev, row.id, row.rev);
    return this.state();
  }
}
module.exports = { Store, makeBackup, readBackup, newBook, day, example };
