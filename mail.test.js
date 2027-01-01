'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./app/mail');
const D = require('./app/directory');
const docs = require('./app/documents');
const { Store, newBook, makeBackup, readBackup } = require('./app/store');
const ledger = require('./app/ledger');
const name = 'Berry & Co';
const invoice = { kind: 'invoice', recordId: 'i' };
const reminder = { ...invoice, kind: 'reminder' };
const template = {
  action: 'template',
  kind: 'invoice',
  subject: 'For {contact} · {reference}',
  body: 'Dear {contact},\n{details}\n{email}',
};
const item = { description: 'Boxes', qty: 2, price: 1250 };

function sample() {
  const book = newBook({ name: 'Météore 茶', email: 'books@example.org', currency: 'MYR' });
  const b = D.apply(book, {
    action: 'contact',
    role: 'both',
    name,
    email: 'billing@example.org',
    notes: 'Private contact notes',
  });
  return ledger.appendMany(b, [
    {
      type: 'invoice',
      id: 'i',
      date: '2022-04-01',
      due: '2022-04-30',
      reference: 'INV-001',
      party: name,
      items: [item],
      amount: 2500,
      description: 'Private memo',
    },
    { type: 'receipt', id: 'r', date: '2022-04-11', reference: 'RC7', against: 'i', amount: 600 },
    {
      type: 'credit',
      id: 'c',
      date: '2022-04-12',
      against: 'i',
      amount: 311,
      reference: 'CN-1',
      description: 'Internal reason',
    },
    { type: 'bill', id: 'b', date: '2022-04-03', reference: 'SUP-1', party: name, amount: 9001 },
    {
      type: 'invoice',
      id: 'other',
      date: '2022-04-03',
      reference: 'PRIVATE2',
      party: 'Another contact',
      amount: 9002,
    },
  ]);
}
function decode(raw) {
  const [headers, data] = raw.split('\r\n\r\n');
  const subject = headers
    .match(/^Subject: (.*(?:\r\n .*)*)/m)[1]
    .split('\r\n ')
    .map((w) => Buffer.from(w.slice(10, -2), 'base64').toString('utf8'))
    .join('');
  return { headers, subject, body: Buffer.from(data, 'base64').toString('utf8').replaceAll('\r\n', '\n') };
}

test('invoice, payment receipt and reminder include precise balances without private notes', () => {
  const b = sample();
  const first = M.prepare(b, invoice);
  assert.equal(first.recipient, 'billing@example.org');
  assert.match(first.subject, /Invoice INV-001 · Météore 茶/);
  assert.match(first.body, /Boxes · 2 × MYR 12.50 = MYR 25.00/);
  assert.match(first.body, /Credit note · CN-1 · MYR 3.11/);
  assert.match(first.body, /Payment · RC7 · MYR 6.00/);
  assert.match(first.body, /adjustments: MYR 15.89/);
  assert.doesNotMatch(first.body, /Private|SUP-1|PRIVATE2|Internal/);
  const receipt = M.prepare(b, { kind: 'receipt', recordId: 'r' });
  assert.match(receipt.body, /Invoice: INV-001\nPayment received: MYR 6.00/);
  const note = M.prepare(b, reminder);
  assert.match(note.body, /Due: 2022-04-30/);
  assert.match(note.body, /15.89/);
  assert.doesNotMatch(note.body, /Boxes/);
  assert.throws(() => M.draft(b, { kind: 'receipt', recordId: 'b' }));
  assert.throws(() => M.draft(b, { kind: 'missing', recordId: 'i' }));
});

test('settled, cancelled, reversed or future invoices cannot trigger reminders', () => {
  const b = sample();
  const paid = ledger.append(b, {
    type: 'receipt',
    id: 'last',
    date: '2022-04-19',
    against: 'i',
    amount: 1589,
  });
  assert.throws(() => M.draft(paid, reminder));
  const undo = ledger.append(paid, { type: 'reversal', id: 'undo', against: 'last', date: '2022-04-20' });
  assert.match(M.prepare(undo, reminder).body, /MYR 15.89/);
  assert.throws(() => M.draft(undo, { kind: 'receipt', recordId: 'last' }));
  const reversed = ledger.append(b, { type: 'reversal', id: 'undo', against: 'other', date: '2022-04-20' });
  assert.throws(() => M.prepare(reversed, { kind: 'invoice', recordId: 'other' }));
  const next = ledger.append(b, {
    type: 'invoice',
    id: 'future',
    date: '9999-04-01',
    amount: 100,
    reference: 'Future',
    party: name,
  });
  assert.throws(() => M.draft(next, { kind: 'reminder', recordId: 'future' }));
});

test('individual statements use the correct side, opening, cutoff, movements and closing', () => {
  const b = sample();
  const opts = { kind: 'customer', party: 'berry  & CO', from: '2022-04-02', to: '2022-04-11' };
  const s = M.prepare(b, opts);
  assert.match(s.body, /Opening balance: MYR 25.00/);
  assert.match(s.body, /INV-001 · RC7/);
  assert.match(s.body, /Due from you: MYR 19.00/);
  assert.doesNotMatch(s.body, /CN-1|SUP-1|PRIVATE2/);
  const payable = M.prepare(b, { ...opts, kind: 'supplier' });
  assert.match(payable.body, /SUP-1/);
  assert.match(payable.body, /Due to you: MYR 90.01/);
  assert.doesNotMatch(payable.body, /INV-001/);
  for (const part of [{ party: 'Missing' }, { from: '2022-04-20' }, { to: '2022-02-29' }, { to: '' }])
    assert.throws(() => M.draft(b, { ...opts, ...part }));
});

test('quotes and orders expose line details, omit internal notes and reject cancelled records', () => {
  let b = sample();
  for (const kind of ['quotes', 'salesorders', 'purchaseorders']) {
    b = docs.apply(b, {
      action: 'create',
      kind,
      reference: kind,
      date: '2022-05-01',
      party: name,
      items: [{ ...item, price: '12.50' }],
      description: 'Private note',
    });
    const recordId = b.documents.at(-1).id;
    const draft = M.prepare(b, { kind, recordId });
    assert.match(draft.body, /Boxes · 2 × MYR 12.50/);
    assert.doesNotMatch(draft.body, /Private/);
    const cancelled = docs.apply(b, { action: 'cancel', docId: recordId });
    assert.throws(() => M.prepare(cancelled, { kind, recordId }));
  }
  b.orders = [
    {
      id: 'order-1',
      reference: 'D-1',
      date: '2022-05-01',
      party: name,
      address: 'Store room',
      description: 'Private note',
      items: [item],
      amount: 2500,
      invoiceId: '',
      cancelled: false,
    },
  ];
  const delivery = M.prepare(ledger.validate(b), { kind: 'orders', recordId: 'order-1' });
  assert.match(delivery.body, /Store room/);
  assert.match(delivery.body, /Boxes · 2 units/);
  assert.doesNotMatch(delivery.body, /Private|MYR|12.50|25.00/);
});

test('templates validate placeholders and stay local to one business, including across backup restore', () => {
  const b = sample();
  const custom = M.apply(b, template);
  assert.deepEqual(b.mail, { templates: {} });
  assert.deepEqual(readBackup(makeBackup(custom)).mail, custom.mail);
  assert.equal(M.prepare(custom, invoice).subject, 'For Berry & Co · INV-001');
  assert.match(M.prepare(custom, invoice).body, /^Dear Berry & Co,/);
  assert.deepEqual(M.apply(custom, { action: 'reset', kind: 'invoice' }).mail, b.mail);
  for (const part of [
    { subject: '{details}' },
    { body: 'missing' },
    { body: '{details}{details}' },
    { body: '{notes}\n{details}' },
    { subject: 'Subject\nBcc: bad' },
    { kind: 'constructor' },
    { kind: '__proto__' },
  ])
    assert.throws(() => M.apply(b, { ...template, ...part }));
  assert.throws(() => ledger.validate({ ...b, mail: { templates: { invoice: null } } }));
  assert.deepEqual(M.normalize({}), { templates: {} });
});

test('UTF-8 EML is unsent, folded safely and round-trips edited body as plain text', () => {
  const b = sample();
  const subject = 'Invoice · 你好 😀 '.repeat(20).trim();
  const body = 'Review me\nBcc: fake@example.org\n<img src=x>\n' + '测试'.repeat(80);
  const raw = M.draft(b, { ...invoice, recipient: 'new+copy@example.org', subject, body });
  const parsed = decode(raw);
  assert.match(parsed.headers, /^X-Unsent: 1/);
  assert.match(parsed.headers, /To: new\+copy@example.org/);
  assert.match(parsed.headers, /text\/plain; charset=UTF-8/);
  assert.doesNotMatch(parsed.headers, /Bcc:|text\/html|multipart|attachment/i);
  assert.equal(parsed.subject, subject);
  assert.equal(parsed.body, body);
  assert.ok(raw.split('\r\n').every((line) => line.length <= 78));
  assert.equal(raw.replaceAll('\r\n', '').includes('\n'), false);
});

test('header injection, multiple recipients and oversize drafts are rejected before save', () => {
  const b = sample();
  for (const part of [
    { recipient: 'a@b.com\r\nBcc: bad@example.org' },
    { recipient: 'a@b.com,b@example.org' },
    { recipient: 'x@host' },
    { recipient: 'Name <name@example.org>' },
    { recipient: 'x@.com' },
    { recipient: 'a..b@example.org' },
    { subject: 'abc\nFrom: bad' },
    { subject: 'x\u2028Bad' },
    { body: 'x'.repeat(100001) },
    { body: '\0' },
  ])
    assert.throws(() => M.draft(b, { ...invoice, ...part }));
  b.entries[0].reference = 'REF\r\nBcc: injected@example.org';
  const output = decode(M.draft(b, invoice));
  assert.doesNotMatch(output.headers, /Bcc:/);
  assert.match(output.subject, /REF Bcc/);
});

test('only template changes update the store; stale edits are refused', () => {
  const s = new Store(':memory:');
  try {
    const original = s.insert(sample());
    const rw = { id: original.book.id, rev: original.rev, module: 'mail', payload: template };
    const after = s.change(rw);
    assert.throws(() => s.change(rw), /changed/);
    assert.deepEqual(after.report, original.report);
    M.draft(after.book, invoice);
    assert.equal(s.state().rev, after.rev);
    assert.equal(M.prepare(s.state().book, invoice).subject, 'For Berry & Co · INV-001');
  } finally {
    s.close();
  }
});
