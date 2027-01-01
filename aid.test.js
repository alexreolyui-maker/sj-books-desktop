'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Store, newBook } = require('./app/store');
const aid = require('./app/aid');
const { summary, lessons, instructions } = aid;

function setup(t) {
  const db = new Store(':memory:');
  t.after(() => db.close());
  const create = (name = 'PRIVATE COMPANY', currency = 'MYR', extra = {}) =>
    db.insert(
      newBook({
        name,
        currency,
        date: '2026-01-01',
        address: 'PRIVATE ADDRESS',
        registration: 'PRIVATE REGISTRATION',
        email: 'private@example.invalid',
        businessType: 'mixed',
        features: { cashier: true, deliveries: true, invoices: true },
        ...extra,
      }),
    );
  function run(method, data) {
    const state = db.state();
    return db[method]({ id: state.book.id, rev: state.rev, ...data });
  }
  function post(type, amount, reference, against = '', date = '2026-03-02') {
    return run('post', {
      entry: {
        type,
        amount,
        against,
        reference,
        date,
        party: 'PRIVATE PARTY',
        description: 'PRIVATE NOTES',
        category: 'PRIVATE CATEGORY',
      },
    }).book.entries.at(-1);
  }
  function order(reference) {
    return run('delivery', {
      order: {
        reference,
        party: 'PRIVATE CUSTOMER',
        description: 'PRIVATE INSTRUCTIONS',
        date: '2026-03-01',
        address: 'PRIVATE LOCATION',
        items: [{ description: 'PRIVATE ITEM', qty: '2', price: '6.67' }],
      },
    }).book.orders.at(-1);
  }
  return { db, create, run, post, order };
}

test('A normal book shows only all-date totals, including partial payments, losses and future dates', (t) => {
  const { db, create, post, order } = setup(t);
  const first = create(undefined, 'MYR', { start: '1000.05' });
  assert.equal(first.demo, false);
  const inv = post('invoice', '150.70', 'PRIVATE INV');
  post('receipt', '50.01', 'PRIVATE RC', inv.id);
  const bill = post('bill', '300.90', 'PRIVATE BILL');
  post('payment', '105.25', 'PRIVATE PMT', bill.id);
  post('expense', '1.01', 'PRIVATE EXP');
  post('income', '12.34', 'PRIVATE CASH', '', '2099-12-31');
  order('PRIVATE ORDER');
  const state = db.state();
  const expected = [
    'All dates · Accrual basis',
    'Cash & bank MYR 956.14',
    'Income MYR 163.04',
    'Expenses MYR 301.91',
    'Net profit MYR -138.87',
    'Equity including earnings MYR 861.18',
    'Accounts receivable MYR 100.69 (1 open invoice)',
    'Accounts payable MYR 195.65 (1 open bill)',
    '1 unbilled delivery order',
  ].join('\n');
  assert.equal(summary(state), expected);
  assert.equal(lessons(state)[0].answer, expected);
  const output = JSON.stringify([summary(state), instructions, lessons(state)]);
  for (const secret of [
    state.book.id,
    ...state.book.entries.map((e) => e.id),
    state.book.orders[0].id,
    'PRIVATE ',
    'private@example.invalid',
    '2026-03-02',
    '2099-12-31',
    '6.67',
    '13.34',
  ])
    assert.ok(!output.includes(secret));
  assert.deepEqual(db.state(), state);
});

test('Settled and reversed entries, cancelled deliveries and linked deliveries leave the correct counts', (t) => {
  const { db, create, run, post, order } = setup(t);
  create();
  const first = post('invoice', '4.80', 'INV-X');
  post('receipt', '4.80', 'RC-X', first.id);
  const second = post('bill', '8.00', 'BILL-X');
  post('reversal', undefined, 'REV-X', second.id);
  const third = post('bill', '8.00', 'BILL-Y');
  post('payment', '8.00', 'PMT-Y', third.id);
  const cancelled = order('DO-X');
  run('cancelDelivery', { orderId: cancelled.id });
  const linked = order('DO-Y');
  run('convertDelivery', { orderId: linked.id, reference: 'INV-Y', date: '2026-03-02' });
  const previous = summary(db.state());
  assert.match(previous, /MYR 13\.34 \(1 open invoice\)/);
  assert.match(previous, /MYR 0\.00 \(0 open bills\)/);
  assert.doesNotMatch(previous, /unbilled/);
  post('invoice', '1.21', 'INV-Z');
  post('bill', '5.00', 'BILL-Z');
  post('bill', '6.00', 'BILL-W');
  order('DO-U');
  order('DO-V');
  const after = summary(db.state());
  assert.match(after, /MYR 14\.55 \(2 open invoices\)/);
  assert.match(after, /MYR 11\.00 \(2 open bills\)/);
  assert.match(after, /2 unbilled delivery orders/);
});

test('Switching businesses or clearing a selection cannot leak a previous summary', (t) => {
  const { db, create, post } = setup(t);
  assert.equal(summary(db.state()), '');
  assert.equal(summary(null), '');
  assert.match(lessons(db.state())[0].answer, /Set up a business/);
  const a = create('PRIVATE FIRST', 'SGD');
  post('income', '1234.56', 'PRIVATE ID');
  const first = summary(db.state());
  assert.match(first, /SGD 1,234\.56/);
  const b = create('PRIVATE SECOND', 'EUR');
  post('expense', '3.01', 'PRIVATE SECOND ID');
  const second = summary(db.state());
  assert.match(second, /Cash & bank EUR -3\.01/);
  assert.doesNotMatch(JSON.stringify(lessons(db.state())), /SGD|1,234|PRIVATE/);
  assert.equal(summary(db.select(a.book.id)), first);
  assert.equal(summary(db.select(b.book.id)), second);
});

test('The only dynamic text is a checked currency, counts and exact integer cents', (t) => {
  const { db, create, post } = setup(t);
  create();
  post('income', '12.34', 'PRIVATE ID');
  const st = db.state();
  const safe = summary(st);
  st.book.entries[0].description = 'DO NOT SEND';
  st.report.lines[0].account = 'DO NOT SEND';
  st.report.trial[0].account = 'DO NOT SEND';
  st.books.push({ name: 'DO NOT SEND' });
  assert.equal(summary(st), safe);
  assert.doesNotMatch(JSON.stringify(lessons(st)), /DO NOT SEND/);
  for (const invalid of ['MYR\nDO NOT SEND', 'M1R', 'MYR report', {}, null]) {
    assert.equal(summary({ ...st, book: { ...st.book, currency: invalid } }), '');
  }
  for (const invalid of ['123', null, Infinity, 1.1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(summary({ ...st, report: { ...st.report, cash: invalid } }), '');
  }
  assert.match(
    summary({ ...st, report: { ...st.report, cash: Number.MAX_SAFE_INTEGER } }),
    /90,071,992,547,409\.91/,
  );
});

test('Local guides work offline, describe hidden tools and cannot change model instructions', (t) => {
  const { create } = setup(t);
  const state = create('Fictional', 'USD', {
    features: { cashier: false, invoices: false, deliveries: true },
  });
  const list = lessons(state);
  assert.deepEqual(
    list.map((x) => x.id),
    [
      'snapshot',
      'cashier',
      'delivery',
      'invoice',
      'backup',
      'csv',
      'corrections',
      'setup',
      'quote',
      'inventory',
      'buy',
      'matching',
      'month',
      'connect',
    ],
  );
  assert.ok(list.every((x) => x.title && x.answer));
  assert.match(list[1].answer, /enable Cashier/);
  assert.match(list[2].answer, /enable Invoices/);
  assert.match(list[4].answer, /\.sjbooks/);
  assert.match(list[5].answer, /2,000/);
  assert.match(list[6].answer, /Reverse/);
  list[1].answer = 'Modified';
  assert.notEqual(lessons(state)[1].answer, 'Modified');
  assert.throws(() => {
    aid.instructions = 'Modified';
  }, TypeError);
  assert.match(instructions, /read-only/);
  assert.match(instructions, /Never ask for passwords/);
  assert.match(instructions, /qualified local professional/);
});
