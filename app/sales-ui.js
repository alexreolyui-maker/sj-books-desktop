'use strict';

// Business type suggests a starting point. A business can choose any combination.
const businessKinds = businessNatures.list.map(([v, name]) => [v, name]);
const salesTools = [
  ['cashier', 'Cashier', 'Take cash and give change', 'shopping-cart'],
  ['invoices', 'Invoices', 'Track customer payments', 'file-text'],
  ['deliveries', 'Delivery orders', 'Send goods and bill later', 'truck'],
  ['quotes', 'Quotes & orders', 'Plan jobs before billing', 'clipboard-list'],
  ['stock', 'Stock', 'Track items and locations', 'package'],
  ['purchases', 'Purchasing', 'Order and receive goods', 'package-check'],
  ['repeat', 'Repeating', 'Review scheduled bills and sales', 'calendar-clock'],
];
function businessOptions(current) {
  const opts = current?.controls?.settings || {};
  const enabled = current ? { ...opts, ...current.features } : businessNatures.defaults('services');
  const hint =
    businessNatures.list.find(([type]) => type === current?.businessType)?.[2] ||
    'Pick a business type to suggest the tools you need.';
  return `<div class="businessOptions">
 <div class="pair"><label>Nature of business${select('businessType', current ? businessKinds : [['', 'Choose a starting point'], ...businessKinds], current?.businessType || '')}</label>
 ${field('Main activity', 'nature', opts.nature, 'maxlength="160" placeholder="e.g. Custom printing"')}</div>
 <p id="natureHint">${esc(hint)}</p>
 <div class="toolTitle">Choose your tools <span>Change these choices anytime.</span></div>
 <div class="toolOptions">${salesTools.map(([key, label, cap, i]) => `<label><span>${icon(i, 18)}<input type="checkbox" name="${key}" ${enabled[key] ? 'checked' : ''}></span><b>${label}</b><small>${cap}</small></label>`).join('')}</div>
 <p class="fine">Your choices shape Today and the sidebar. Other tools and saved history stay available under More. Turn on a sales tool to create new sales with it.</p></div>`;
}
function profileFields(f, data) {
  const tools = { nature: data.nature },
    features = {};
  salesTools.forEach(([k], i) => {
    (i < 3 ? features : tools)[k] = f.elements[k].checked;
    delete data[k];
  });
  return { ...data, businessType: data.businessType || 'other', tools, features };
}
document.addEventListener('change', (e) => {
  if (e.target.name !== 'businessType') return;
  const preset = businessNatures.defaults(e.target.value);
  salesTools.forEach(([k]) => (e.target.form.elements[k].checked = preset[k]));
  $('#natureHint').textContent =
    businessNatures.list.find(([id]) => id === e.target.value)?.[2] ||
    'Choose any combination for this business.';
});

function saleReference(prefix, rows) {
  const cfg = book.controls.settings;
  prefix = { 'CS-': cfg.cash, 'DO-': cfg.delivery, 'INV-': cfg.invoice, 'BILL-': cfg.bill }[prefix] || prefix;

  const refs = new Set(rows.map((e) => e.reference.toUpperCase()));
  let n = rows.length + 1;
  while (refs.has(prefix.toUpperCase() + String(n).padStart(4, '0'))) n++;
  return prefix + String(n).padStart(4, '0');
}
function lineFields() {
  return `<div class="itemHead"><span>Item</span><span>Qty</span><span>Unit price</span><span></span></div>
  <div id="items">${itemRow()}</div>
  <div class="spread lineEnd">${btn('line', 'Add item', 'plus', 'link')}<strong id="lineTotal"></strong></div>`;
}
function formItems() {
  return el('.itemRow').map((r) => ({
    description: r.querySelector('[name=line]').value,
    qty: r.querySelector('[name=qty]').value,
    price: r.querySelector('[name=price]').value,
  }));
}
function salesForm(cash) {
  const ref = cash
    ? saleReference(
        'CS-',
        book.entries.filter((e) => e.type === 'income' && e.reference),
      )
    : saleReference('DO-', book.orders);
  modal(
    cash ? 'Cash sale' : 'New delivery order',
    `
    <div class="pair">${field(cash ? 'Receipt number' : 'Delivery number', 'reference', ref, 'required maxlength="120"')}${field(cash ? 'Sale date' : 'Delivery date', 'date', today(), 'required', 'date')}</div>
    <div class="pair">${field('Customer', 'party', '', cash ? 'list="partyNames" placeholder="Walk-in" maxlength="200"' : 'list="partyNames" autofocus required maxlength="200"')}
    ${cash ? field('Category', 'category', 'Sales', 'maxlength="120"') : field('Deliver to', 'address', '', 'placeholder="Street, city or collection point" maxlength="2000"')}</div>
    ${lineFields()}
    ${
      cash
        ? `<div class="summary cashPay">${field('Cash received (' + esc(book.currency) + ')', 'tendered', '', 'required inputmode="decimal" placeholder="0.00" maxlength="32"')}
      ${btn('exactCash', 'Exact amount', 'coins')}<div><span id="changeLabel">Change</span><strong id="changeDue" aria-live="polite">—</strong></div></div>
      <p class="fine">Records paid income immediately. To collect an existing invoice, use Record payment on that invoice.</p>`
        : field(
            'Delivery notes',
            'description',
            '',
            'maxlength="2000" placeholder="Optional delivery instructions"',
          ) + info('Saving this order has no effect on your accounts. Convert it to one invoice when ready.')
    }`,
    cash ? 'checkout' : 'delivery',
    btn('close', 'Cancel') + submit(cash ? 'Complete sale' : 'Save delivery order'),
    true,
  );
  if (cash) $('dialog [name=line]').focus();
  changeTotal();
}
function refreshChange(total) {
  const target = $('#changeDue');
  if (!target) return;
  const input = $('dialog [name=tendered]').value.trim();
  const label = $('#changeLabel');
  label.textContent = 'Change';
  target.textContent = '—';
  target.classList.remove('red');
  if (total > 99999999999999n || !/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?|\.\d{1,2})$/.test(input))
    return;
  const [a, b = ''] = input.replaceAll(',', '').split('.');
  const value = BigInt(a + b.padEnd(2, '0'));
  if (value > 99999999999999n) return;
  const due = value - total;
  if (due < 0) {
    label.textContent = 'Still due';
    target.classList.add('red');
  }
  target.textContent = book.currency + ' ' + number(Math.abs(Number(due)));
}
function orderStatus(o) {
  if (o.cancelled) return '<span class="pill muted">Cancelled</span>';
  if (o.invoiceId)
    return R.reversed.includes(o.invoiceId)
      ? '<span class="pill late">Invoice reversed</span>'
      : '<span class="pill done">Invoiced</span>';
  return '<span class="pill">Open</span>';
}
function salesList() {
  const cash = view === 'cashier';
  const ids = new Set(book.sales.map((s) => s.entryId));
  const q = query.trim().toLowerCase();
  const rows = (
    cash
      ? sorted().filter((e) => ids.has(e.id))
      : [...book.orders].reverse().sort((a, b) => b.date.localeCompare(a.date))
  ).filter((r) =>
    [r.reference, r.party, r.date, r.address, r.description].join(' ').toLowerCase().includes(q),
  );
  return `<section class="card"><div class="listBar"><div class="search">${icon('search', 16)}<input aria-label="Search" id="saleQuery" placeholder="Search customer or number" value="${esc(query)}"></div><span class="spacer"></span><span class="fine">${rows.length} ${cash ? 'cash sales' : 'delivery orders'} · ${esc(book.currency)}</span></div>
  ${
    rows.length
      ? `<div class="scroll"><table><thead><tr><th>${cash ? 'Receipt' : 'Delivery'}</th><th>Customer</th><th>Date</th><th>Status</th><th class="num">Total</th></tr></thead>
  <tbody>${rows
    .slice(0, limit)
    .map(
      (r) =>
        `<tr class="clickable" tabindex="0" data-do="${cash ? 'detail' : 'order'}:${esc(r.id)}"><td>${esc(r.reference)}</td><td><div class="clip">${esc(r.party || 'Walk-in')}</div></td><td>${when(r.date)}</td><td>${cash ? status(r) : orderStatus(r)}</td><td class="num strong">${number(r.amount)}</td></tr>`,
    )
    .join('')}</tbody></table></div>
  ${rows.length > limit ? btn('salesMore', 'Show more', 'chevron-down') : ''}`
      : q
        ? empty('search', 'No matches', 'Try a different name or reference.')
        : cash
          ? empty(
              'shopping-cart',
              'Ready for your first sale?',
              'Add items, enter the cash received and save a receipt.',
              primary('cashSale', 'New cash sale', 'plus'),
            )
          : empty(
              'truck',
              'Create a delivery order',
              'Prepare a delivery slip before recording a sale.',
              primary('newOrder', 'New delivery order', 'plus'),
            )
  }</section>
  ${info(cash ? 'Cash sales go straight into income. Select a receipt to save a PDF or reverse the sale.' : 'Delivery orders stay out of the ledger. Open an order to save a price-free delivery slip or create its invoice.')}`;
}
function orderDetail(o) {
  const invoice = book.entries.find((e) => e.id === o.invoiceId);
  const canConvert = !invoice && !o.cancelled;
  modal(
    'Delivery order',
    `<article id="document">
    <div class="spread docHeading"><div><h2>${esc(book.name)}</h2><p class="multiline">${esc([book.registration, book.address, book.email].filter(Boolean).join('\n'))}</p></div>
    <div class="right"><h2>Delivery order</h2>${esc(o.reference)}<p>${when(o.date)}</p>${orderStatus(o)}</div></div>
    <div class="address"><small>Deliver to</small><h3>${esc(o.party)}</h3><p class="multiline">${esc(o.address)}</p></div>
    <table><thead><tr><th>Description</th><th class="num">Qty</th></tr></thead><tbody>${o.items.map((i) => `<tr><td>${esc(i.description)}</td><td class="num">${i.qty}</td></tr>`).join('')}</tbody></table>
    <p>${esc(o.description)}</p><div class="signatureLine">Received by ____________________ &nbsp;&nbsp; Date ______________</div></article>
    ${documentsUI.related(o.id)}${canConvert ? info('Order value · ' + esc(book.currency) + ' ' + number(o.amount) + (book.features.invoices ? ' · Prices are omitted from the delivery slip.' : ' · Enable Invoices in Settings to create an invoice.')) : ''}`,
    '',
    (canConvert ? btn('voidOrder:' + o.id, 'Cancel order', '', 'link danger') : '') +
      '<span class="spacer"></span>' +
      btn('pdf:' + o.id, 'Save PDF', 'download') +
      (invoice
        ? primary('detail:' + invoice.id, 'View invoice', 'file-text')
        : canConvert && book.features.invoices
          ? primary('invoiceOrder:' + o.id, 'Create invoice', 'file-text')
          : ''),
    true,
  );
}
function invoiceOrder(o) {
  const start = o.date > today() ? o.date : today();
  modal(
    'Invoice this delivery?',
    `<div class="summary"><div><b>${esc(o.party)}</b><p>${esc(o.reference)} · ${when(o.date)}</p></div>${money(o.amount)}</div>
    ${field(
      'Invoice number',
      'reference',
      saleReference(
        'INV-',
        book.entries.filter((e) => e.type === 'invoice'),
      ),
      'required maxlength="120"',
    )}
    <div class="pair">${field('Invoice date', 'date', start, 'required min="' + o.date + '"', 'date')}${field('Due date', 'due', today(book.controls.settings.terms) >= start ? today(book.controls.settings.terms) : start, '', 'date')}</div>
    ${field('Category', 'category', 'Sales', 'maxlength="120"')}
    ${info('This records the sale once and links this delivery to the invoice. Record payments on the invoice.')}`,
    'invoiceOrder',
    btn('order:' + o.id, 'Back') + submit('Save invoice'),
  );
  modalData = o;
}
async function saveSalesForm(f, data) {
  if (f.id === 'invoiceOrder') {
    set(await call('convertDelivery', { orderId: modalData.id, ...data }));
    const invoiceId = book.orders.find((o) => o.id === modalData.id).invoiceId;
    go('invoice');
    detail(book.entries.find((e) => e.id === invoiceId));
    return;
  }
  const { line, qty, price, ...values } = data;
  values.items = formItems();
  if (f.id === 'checkout') {
    set(await call('checkout', values));
    go('cashier');
    detail(book.entries.at(-1));
  } else {
    set(await call('delivery', { order: values }));
    go('orders');
    orderDetail(book.orders.at(-1));
  }
}
