'use strict';
const { DatabaseSync } = require('node:sqlite');
const { randomUUID, createHash } = require('node:crypto');
const ledger = require('./ledger');
const csv = require('./csv');
const day = (d = new Date()) =>
  [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join(
    '-',
  );
const iso = () => new Date().toISOString();
const digest = (obj) => createHash('sha256').update(JSON.stringify(obj)).digest('hex');
function makeBackup(book) {
  const data = { format: 'SJ Books Desktop', schema: 1, saved: iso(), book: ledger.validate(book) };
  return JSON.stringify({ ...data, sha256: digest(data) });
}
function readBackup(str) {
  let data;
  try {
    data = JSON.parse(str);
  } catch {
    throw Error('This file is not a valid SJ Books backup.');
  }
  if (data?.format !== 'SJ Books Desktop' || data.schema !== 1)
    throw Error('Choose a version 1 SJ Books Desktop backup.');
  const { sha256, ...body } = data;
  if (sha256 !== digest(body)) throw Error('Backup check failed. Please use an intact copy.');
  const { id, name, currency, address, registration, email, created, entries } = data.book;
  return ledger.validate({ id, name, currency, address, registration, email, created, entries });
}
function newBook(p) {
  const { name, currency, address, registration, email } = p;
  let b = ledger.validate({
    id: randomUUID(),
    name,
    currency,
    address,
    registration,
    email,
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
    return { ...row, book: JSON.parse(row.payload) };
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
      updates: this.pref('updates') === 'yes',
      report: a ? ledger.report(a.book) : null,
    };
  }
  insert(book, demo = false) {
    const b = ledger.validate(book),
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
    return this.insert({ ...book, id: randomUUID(), name });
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
    this.set('active', id);
    this.pending = null;
    return this.state();
  }
  save(row, b) {
    const book = ledger.validate(b),
      payload = JSON.stringify(book);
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
      .prepare('UPDATE books SET name=?,payload=?,rev=rev+1 WHERE id=? AND rev=?')
      .run(book.name, payload, row.id, row.rev);
    if (result.changes !== 1) throw Error('Book changed. Please reload.');
    this.pending = null;
    return this.state();
  }
  update(data) {
    const row = this.current(data);
    const { name, address, registration, email } = data.profile;
    return this.save(row, { ...row.book, name, address, registration, email });
  }
  post(data) {
    const row = this.current(data);
    const e = { ...data.entry, id: randomUUID() };
    if (e.type === 'reversal') {
      if (!e.description?.trim()) throw Error('Enter a reason for the reversal.');
      delete e.amount;
    } else if (e.items?.length) {
      if (e.items.some((i) => !['string', 'number'].includes(typeof i.qty) || !/^\d+$/.test(String(i.qty))))
        throw Error('Use whole numbers for quantities.');
      e.items = e.items.map((i) => ({
        description: i.description,
        qty: Number(i.qty),
        price: ledger.parseMoney(i.price),
      }));
      if (e.items.some((i) => !Number.isSafeInteger(i.qty) || i.qty < 1))
        throw Error('Use whole numbers of at least 1 for quantities.');
      e.amount = Number(e.items.reduce((s, i) => s + BigInt(i.qty) * BigInt(i.price), 0n));
    } else e.amount = ledger.parseMoney(e.amount);
    return this.save(row, ledger.append(row.book, e));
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
    return this.save(row, ledger.appendMany(row.book, p.entries));
  }
  backed(row) {
    this.db.prepare('UPDATE books SET backup=?,backrev=? WHERE id=?').run(iso(), row.rev, row.id);
    return this.state();
  }
}
module.exports = { Store, makeBackup, readBackup, newBook, day, example };
