'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./app/directory');
const ledger = require('./app/ledger');
const { Store, newBook, makeBackup, readBackup } = require('./app/store');
const Papa = require('./app/vendor/papaparse.min');
const company = (name = 'Sample House') => newBook({ name, currency: 'MYR', businessType: 'mixed' });
const party = 'Sample Café';
const contact = {
  action: 'contact',
  name: party,
  role: 'both',
  email: 'sales@example.invalid',
  notes: 'Private supplier detail',
};
const lines = [{ qty: 3, price: 500, description: 'Lamp' }];
const day = (n) => '2026-06-' + String(n).padStart(2, '0');
const doc = (type, id, d = 1) => ({
  id,
  type,
  date: day(d),
  party,
  items: lines,
  amount: 1500,
  reference: id,
});
const move = (b, kind, qty, fields = {}) =>
  D.apply(b, {
    action: 'move',
    date: day(2),
    location: 'Main',
    kind,
    qty,
    itemId: b.directory.items[0].id,
    ...fields,
  });
const item = (b = company(), opening = 10, fields = {}) =>
  D.apply(b, {
    action: 'item',
    code: 'L1',
    name: 'Lamp',
    unit: 'pcs',
    group: 'Lighting',
    minimum: '3',
    opening,
    date: day(1),
    location: 'Main',
    ...fields,
  });
const csv = (b, kind, opts = {}) =>
  Papa.parse(D.exportCsv(b, { ...opts, kind }), { header: true, skipEmptyLines: true }).data;
const stmt = (b, role = 'customer', from = '', to = '') => D.statement(b, { party, role, from, to });

test('Old books start empty and writes keep the original business intact', () => {
  assert.deepEqual(D.normalize({}), { contacts: [], items: [], moves: [] });
  const a = company(),
    b = D.apply(a, contact),
    c = D.apply(b, { ...contact, contactId: b.directory.contacts[0].id, phone: '555' });
  assert.equal(a.directory.contacts.length, 0);
  assert.equal(b.directory.contacts[0].phone, '');
  assert.equal(c.directory.contacts[0].phone, '555');
  assert.throws(
    () => D.apply(a, { ...contact, contactId: b.directory.contacts[0].id }),
    /this business/,
  );
  assert.throws(() => stmt(a), /this business/);
  assert.throws(() => D.apply(b, { ...contact, name: '  SAMPLE    CAFE\u0301 ' }), /already/);
  assert.throws(() => D.apply(b, { ...contact, name: 'Another name', role: '__proto__' }), /type/);
  assert.throws(() => D.apply(a, { ...contact, email: 'wrong' }), /email/);
  assert.throws(() => D.normalize({ directory: null }), /Invalid/);
});

function settled() {
  return ledger.appendMany(D.apply(company(), contact), [
    doc('invoice', 'I'),
    doc('bill', 'B'),
    { id: 'R', type: 'receipt', amount: 500, against: 'I', date: day(3), reference: 'R-1' },
    { id: 'P', type: 'payment', amount: 400, against: 'B', date: day(3) },
    { id: 'NO', type: 'reversal', against: 'R', date: day(7) },
    {
      id: 'CN',
      type: 'credit',
      date: day(5),
      against: 'I',
      amount: 250,
      reference: 'CR',
      description: 'Discount',
    },
    {
      id: 'DN',
      type: 'debit',
      date: day(5),
      against: 'B',
      amount: 100,
      reference: 'DR',
      description: 'Discount',
    },
    {
      id: 'O1',
      type: 'contraIn',
      date: day(6),
      against: 'I',
      amount: 50,
      offset: 'contra',
      reference: 'C-1',
    },
    {
      id: 'O2',
      type: 'contraOut',
      date: day(6),
      against: 'B',
      amount: 50,
      offset: 'contra',
      reference: 'C-1',
    },
    { id: 'RP', type: 'reversal', against: 'P', date: day(8) },
    { id: 'RC', type: 'reversal', against: 'CN', date: day(8) },
    { id: 'RB', type: 'reversal', against: 'DN', date: day(8) },
    {
      id: 'FO',
      type: 'refundOut',
      date: day(9),
      party,
      amount: 200,
      reference: 'RF',
      description: 'Cash refund',
    },
    { id: 'IN', type: 'income', date: day(9), party, amount: 2100 },
    { id: 'EX', type: 'expense', date: day(9), party, amount: 200 },
  ]);
}

test('Each statement agrees with ledger reports at every cutoff including both reversal directions and contra', () => {
  const b = settled();
  for (let end = 1; end <= 10; end++) {
    const r = ledger.report(b, '', day(end));
    for (let start = 1; start <= end; start++) {
      const prev = start > 1 ? ledger.report(b, '', day(start - 1)) : null;
      for (const [role, field] of [
        ['customer', 'receivable'],
        ['supplier', 'payable'],
      ]) {
        const s = stmt(b, role, day(start), day(end));
        assert.equal(s.opening, prev?.[field] || 0);
        assert.equal(s.balance, r[field]);
        assert.equal(s.balance, s.opening + s.added - s.reduced);
        assert.ok(s.rows.every((row) => row.document === (role === 'customer' ? 'I' : 'B')));
      }
    }
  }
  const one = stmt(b, 'customer', day(5), day(7));
  assert.deepEqual(
    one.rows.map((r) => r.balance),
    [750, 700, 1200],
  );
  assert.equal(one.rows.at(-1).reference, 'R-1');
  assert.equal(D.people(b).length, 1);
  assert.equal(D.people(b)[0].payable, 1450);
  assert.equal(D.people(b)[0].receivable, 1450);
});

test('Statements separate unrelated names, group spelling variants and keep reversed documents visible', () => {
  const b = ledger.appendMany(company(), [
    doc('invoice', 'I'),
    { ...doc('bill', 'B'), party: 'SAMPLE   CAFE\u0301' },
    { ...doc('invoice', 'Other'), party: 'Other' },
    { id: 'R', type: 'reversal', against: 'I', date: day(10) },
  ]);
  assert.equal(D.people(b).length, 2);
  assert.equal(stmt(b, 'supplier').balance, 1500);
  assert.equal(stmt(b, 'customer', '', '2026-06-09').balance, 1500);
  assert.equal(stmt(b).balance, 0);
  assert.deepEqual(
    stmt(b).rows.map((r) => r.id),
    ['I', 'R'],
  );
  assert.throws(() => stmt(b, 'supplier', day(5), day(1)), /date/);
  assert.throws(() => stmt(b, 'supplier', '2026-02-30'), /date/);
  const saved = D.apply(b, contact);
  assert.throws(
    () => D.apply(saved, { ...contact, contactId: saved.directory.contacts[0].id, name: 'Other' }),
    /existing/,
  );
});

test('CSV respects statement period, carries forward the balance and excludes private notes', () => {
  const b = settled(),
    opts = { party, role: 'customer', from: day(4), to: day(5) };
  const rows = csv(b, 'statement', opts);
  assert.deepEqual(
    rows.map((r) => r.balance),
    ['10.00', '7.50', '7.50'],
  );
  assert.equal(rows[1].reference, 'CR');
  assert.equal(rows[1].document, 'I');
  assert.equal(rows[1].currency, 'MYR');
  assert.doesNotMatch(JSON.stringify(rows), /Private supplier|sales@example|Discount/);
  const flagged = ledger.append(company(), {
    ...doc('invoice', 'I'),
    party: '=2+2',
    reference: '@FORMULA',
  });
  const out = csv(flagged, 'statement', { party: '=2+2', role: 'customer' });
  assert.equal(out[1].party, "'=2+2");
  assert.equal(out[1].reference, "'@FORMULA");
});

test('Stock moves are physical, preserve financial totals and merge equivalent location names', () => {
  const original = item();
  let b = move(original, 'transfer', 6, { destination: 'Shop' });
  b = move(b, 'out', '4', { location: 'SHOP' });
  b = move(b, 'adjustment', -3, { location: ' MAIN ', note: 'Damaged' });
  const { items, locations, history } = D.inventory(b);
  assert.deepEqual(locations, ['Main', 'Shop']);
  assert.equal(items[0].locations.get('SHOP').balance, 2);
  assert.equal(items[0].locations.get('MAIN').balance, 1);
  assert.equal(items[0].balance, 3);
  assert.equal(items[0].low, true);
  assert.deepEqual(
    history.map((m) => m.delta),
    [10, 0, -4, -3],
  );
  assert.deepEqual(ledger.report(b), ledger.report(original));
  assert.equal(csv(b, 'stock').length, 2);
  assert.equal(csv(b, 'moves').at(-1).change, '-3');
  assert.deepEqual(readBackup(makeBackup(b)).directory, b.directory);
});

test('A physical count resets stock at that location and replays later and backdated movements', () => {
  let b = move(item(), 'transfer', 2, { destination: 'Shop' });
  b = move(b, 'count', 0, { date: day(4) });
  b = move(b, 'in', 4, { date: day(5) });
  b = move(b, 'in', 1, { date: day(3) });
  const { items, history } = D.inventory(b);
  assert.equal(items[0].balance, 6);
  assert.deepEqual(
    history.map((m) => m.delta),
    [10, 0, 1, -9, 4],
  );
  assert.equal(items[0].locations.get('SHOP').balance, 2);
  assert.throws(() => move(b, 'out', 9, { date: day(2) }), /Insufficient/);
});

test('Assemblies consume all components together and reject missing or repeated parts', () => {
  let b = item();
  b = item(b, 8, { name: 'Wire', code: 'W1' });
  b = item(b, 0, { name: 'Lamp kit', code: 'K1' });
  const [first, second, kit] = b.directory.items.map((i) => i.id);
  const assemble = (parts) => move(b, 'assemble', 2, { itemId: kit, parts });
  const inputs = [
    { itemId: first, qty: '2' },
    { itemId: second, qty: '8' },
  ];
  const built = assemble(inputs);
  assert.deepEqual(
    D.inventory(built).items.map((i) => i.balance),
    [8, 0, 2],
  );
  assert.equal(D.inventory(built).history.filter((m) => m.assembly).length, 2);
  assert.throws(() => assemble([inputs[0], inputs[0]]), /different/);
  assert.throws(() => assemble([{ itemId: kit, qty: 1 }]), /different/);
  assert.throws(() => assemble([]), /component/);
  assert.throws(() => assemble([inputs[0], { itemId: second, qty: 9 }]), /Insufficient/);
  assert.deepEqual(
    D.inventory(b).items.map((i) => i.balance),
    [10, 8, 0],
  );
});

test('Invalid movements, chronology, ambiguous codes, fractional and unsafe quantities are rejected', () => {
  const b = move(item(), 'out', 8, { date: day(4) });
  for (const attempt of [
    () => move(b, 'out', 3),
    () => move(b, 'adjustment', -1),
    () => move(b, 'adjustment', 0, { note: 'Value' }),
    () => move(b, 'transfer', 1, { destination: 'MAIN' }),
    () => move(b, 'in', 1.2),
    () => move(b, 'in', '2e4'),
    () => move(b, 'count', -1),
    () => move(b, 'in', 0),
    () => move(b, 'in', Number.MAX_SAFE_INTEGER),
    () => move(b, 'out', 1, { date: '2026-02-29' }),
    () => move(b, 'out', 1, { itemId: item().directory.items[0].id }),
    () => move(b, 'opening', 1),
    () => move(b, '__proto__', 1),
    () => item(b, 1, { code: 'l1' }),
    () => item(b, 0, { code: 'Other', itemId: b.directory.items[0].id, unit: 'kg' }),
  ])
    assert.throws(attempt);
  const broken = structuredClone(b);
  broken.directory.moves[1].itemId = 'unknown';
  assert.throws(() => ledger.validate(broken), /item/i);
  broken.directory.moves[1].id = broken.directory.moves[0].id;
  assert.throws(() => ledger.validate(broken), /Duplicate/);
});

test('Sales and bills can be manually linked once, exact quantity and direction only', () => {
  const b = ledger.appendMany(item(), [
    doc('invoice', 'I'),
    doc('bill', 'B'),
    { id: 'S', date: day(1), type: 'income', reference: 'Sale', amount: 1500 },
  ]);
  b.sales.push({ entryId: 'S', items: lines, tendered: 1500 });
  assert.equal(D.availableLines(b).length, 3);
  assert.throws(() => move(b, 'out', 2, { entryId: 'I', line: 0 }), /document/);
  assert.throws(() => move(b, 'in', 3, { entryId: 'I', line: 0 }), /document/);
  let linked = move(b, 'out', 3, { entryId: 'I', line: 0 });
  assert.throws(() => move(linked, 'out', 3, { entryId: 'I', line: 0 }), /already/);
  linked = move(linked, 'in', 3, { entryId: 'B', line: 0 });
  linked = move(linked, 'out', 3, { entryId: 'S', line: 0 });
  assert.equal(D.availableLines(linked).length, 0);
  const reversed = ledger.append(linked, { id: 'V', type: 'reversal', date: day(3), against: 'I' });
  assert.equal(D.inventory(reversed).history[1].doc.reversed, true);
  assert.equal(D.inventory(reversed).items[0].balance, 7);
  assert.deepEqual(ledger.validate(reversed).directory, linked.directory);
  const cancelled = ledger.append(b, { id: 'V', type: 'reversal', date: day(3), against: 'I' });
  assert.throws(() => move(cancelled, 'out', 3, { entryId: 'I', line: 0 }), /reversed/);
});

test('Converted deliveries and goods receipts stay linked without duplicate invoice or bill movements', () => {
  let b = item();
  b.orders.push({ ...doc('invoice', 'DO'), invoiceId: '', cancelled: false });
  b.documents.push({ ...doc('bill', 'GR'), kind: 'goods', target: '', cancelled: false });
  b = ledger.validate(b);
  assert.equal(D.availableLines(b).length, 2);
  b = move(b, 'out', 3, { entryId: 'DO', line: 0 });
  b = move(b, 'in', 3, { entryId: 'GR', line: 0 });
  b = ledger.appendMany(b, [doc('invoice', 'I', 4), doc('bill', 'B', 4)]);
  b.orders[0].invoiceId = 'I';
  b.documents[0].target = 'B';
  b = ledger.validate(b);
  assert.equal(D.availableLines(b).length, 0);
  assert.equal(D.inventory(b).items[0].balance, 10);
  assert.throws(() => move(b, 'out', 3, { entryId: 'I', line: 0 }), /document/);
  assert.throws(() => move(b, 'in', 3, { entryId: 'B', line: 0 }), /document/);
});

test('Store prevents stale cross-business edits and locked stock changes, with a separate backup copy', () => {
  const s = new Store(':memory:');
  const input = (state, payload, module = 'directory') => ({
    id: state.book.id,
    rev: state.rev,
    module,
    payload,
  });
  try {
    const a = s.insert(item());
    const saved = s.change(input(a, contact));
    assert.throws(() => s.change(input(a, contact)), /changed/i);
    const locked = s.change(
      input(saved, { action: 'lock', date: day(3), reason: 'Sample close' }, 'controls'),
    );
    assert.throws(
      () =>
        s.change(
          input(locked, {
            action: 'move',
            kind: 'in',
            qty: 3,
            itemId: a.book.directory.items[0].id,
            date: day(3),
            location: 'Main',
          }),
        ),
      /locked/i,
    );
    const other = s.insert(company('Other Example'));
    assert.equal(other.book.directory.contacts.length, 0);
    assert.throws(() => s.change(input(locked, contact)), /changed/i);
    const restored = s.restore(readBackup(makeBackup(locked.book)));
    assert.notEqual(restored.book.id, locked.book.id);
    assert.deepEqual(restored.book.directory, locked.book.directory);
  } finally {
    s.close();
  }
});
