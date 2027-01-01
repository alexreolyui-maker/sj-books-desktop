'use strict';
const $ = (s) => document.querySelector(s);
const el = (s, root = document) => [...root.querySelectorAll(s)];
const root = $('#root'),
  dialog = $('#dialog');
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
  );
const icon = (name, size = 18) =>
  `<svg aria-hidden="true" class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ''}</svg>`;
const btn = (action, label, i = '', cl = '', attr = '') =>
  `<button type="button" data-do="${esc(action)}" class="${cl}" ${attr}>${i ? icon(i, 17) : ''}${label}</button>`;
const primary = (action, label, i = '', attr = '') => btn(action, label, i, 'primary', attr);
const submit = (label, i = 'check') =>
  `<button type="submit" class="primary">${icon(i, 16)}${label}</button>`;
const select = (name, choices, value, other = '') =>
  `<select name="${name}" ${other}>${choices.map((c) => `<option value="${esc(c[0])}" ${value === c[0] ? 'selected' : ''}>${esc(c[1])}</option>`).join('')}</select>`;
const field = (label, name, value = '', attr = '', type = 'text') =>
  `<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${attr}></label>`;
const localDate = (d) =>
  [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join(
    '-',
  );
const today = (days = 0) => {
  let d = new Date();
  d.setDate(d.getDate() + days);
  return localDate(d);
};
const when = (s, short = false) =>
  s
    ? new Date(s + 'T12:00:00').toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: short ? undefined : 'numeric',
      })
    : '—';
const number = (n, commas = true) => {
  const t = String(Math.abs(n)).padStart(3, '0'),
    whole = t.slice(0, -2);
  return (
    (n < 0 ? '−' : '') + (commas ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole) + '.' + t.slice(-2)
  );
};
const money = (n) => `<span class="money"><small>${esc(book.currency)}</small> ${number(n)}</span>`;
const mark = `<div class="brand"><img src="mark.svg" alt="">SJ Books</div>`;
const nav = [
  ...workspace.routes,
  ['home', 'Today', 'house'],
  ['cashier', 'Cashier', 'shopping-cart'],
  ['orders', 'Delivery orders', 'truck'],
  ['entries', 'Transactions', 'arrow-left-right'],
  ['invoice', 'Invoices', 'file-text'],
  ['bill', 'Bills', 'receipt-text'],
  ['reports', 'Reports', 'chart-column'],
  ['data', 'Import & export', 'arrow-right-left'],
  ['assistant', 'Assistant', 'sparkles'],
  ['learn', 'Tutorials', 'book-open'],
  ['settings', 'Settings', 'settings'],
];
const nouns = {
  credit: 'Credit note',
  debit: 'Debit note',
  contraIn: 'Customer offset',
  contraOut: 'Supplier offset',
  refundIn: 'Supplier refund',
  refundOut: 'Customer refund',
  journal: 'Journal entry',
  income: 'Income',
  expense: 'Expense',
  opening: 'Opening balance',
  invoice: 'Invoice',
  bill: 'Bill',
  receipt: 'Receipt',
  payment: 'Payment',
  reversal: 'Reversal',
};
const syms = {
  credit: 'file-minus',
  debit: 'file-minus',
  contraIn: 'scale',
  contraOut: 'scale',
  refundIn: 'arrow-down-left',
  refundOut: 'arrow-up-right',
  journal: 'book-open',
  income: 'arrow-down-left',
  expense: 'arrow-up-right',
  opening: 'landmark',
  invoice: 'file-text',
  bill: 'receipt-text',
  receipt: 'hand-coins',
  payment: 'banknote',
  reversal: 'undo-2',
};
const currencies = [
  ['MYR', 'MYR · Malaysian ringgit'],
  ['USD', 'USD · US dollar'],
  ['SGD', 'SGD · Singapore dollar'],
  ['AUD', 'AUD · Australian dollar'],
  ['GBP', 'GBP · British pound'],
  ['EUR', 'EUR · Euro'],
  ['CAD', 'CAD · Canadian dollar'],
  ['INR', 'INR · Indian rupee'],
  ['CNY', 'CNY · Chinese yuan'],
  ['HKD', 'HKD · Hong Kong dollar'],
  ['NZD', 'NZD · New Zealand dollar'],
  ['PHP', 'PHP · Philippine peso'],
  ['THB', 'THB · Thai baht'],
  ['ZAR', 'ZAR · South African rand'],
];
let state = {},
  book,
  R,
  version,
  view = 'home',
  filter = '',
  query = '',
  limit = 60,
  modalData,
  notice,
  available = '',
  rep = 'profit',
  range = { from: '', to: '' },
  period,
  lesson = 0;
let busy = false;
async function call(action, data = {}) {
  const result = await window.sj.invoke(action, { id: book?.id, rev: state.rev, ...data });
  if (result.error) throw Error(result.error);
  return result.value;
}
function set(s) {
  state = s;
  book = s.book;
  R = s.report;
  if (s.version) version = s.version;
  period = R;
  range = { from: '', to: '' };
}
function toast(message, bad = false) {
  clearTimeout(notice);
  const n = $('#toast');
  if (dialog.open) dialog.append(n);
  else document.body.append(n);
  n.textContent = message;
  n.hidden = false;
  n.className = bad ? 'bad' : '';
  notice = setTimeout(() => (n.hidden = true), bad ? 6500 : 3800);
}
function close() {
  const n = $('#toast');
  if (n) {
    document.body.append(n);
    n.hidden = true;
  }
  dialog.close();
  dialog.innerHTML = '';
  modalData = null;
}
function modal(title, html, form = '', footer = '', wide = false) {
  const n = $('#toast');
  if (n) {
    document.body.append(n);
    n.hidden = true;
  }
  dialog.className = wide ? 'wide' : '';
  dialog.innerHTML = `<div class="modalTop"><h2>${title}</h2>${btn('close', '', 'x', 'iconbtn', 'aria-label="Close"')}</div>${form ? `<form id="${form}">` : ''}<div class="modalBody">${html}<div class="form-error" role="alert"></div></div>${footer ? `<footer>${footer}</footer>` : ''}${form ? '</form>' : ''}`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  $('dialog [autofocus]')?.focus();
}
function go(key, assistantTab) {
  helpDesk.destroy();
  close();
  workspace.reset();
  view = key;
  query = '';
  filter = '';
  limit = 60;
  render(assistantTab);
}
function start(s) {
  set(s);
  go('home');
}
function empty(i, title, description, actions = '') {
  return `<div class="empty"><span class="tile">${icon(i, 24)}</span><h3>${title}</h3><p>${description}</p>${actions}</div>`;
}
const info = (s, i = 'info') => `<div class="info">${icon(i, 17)}<div>${s}</div></div>`;
function welcome() {
  root.innerHTML = `<section class="welcome"><div class="setup">
    <div class="welcomeMain">${mark}<div class="welcomeBody">
    <h1>Let’s set up<br>your books.</h1><p>Choose the sales tools you need. Test with sample data only. No account required.</p>
    <div class="welcomeActions">${primary('create', 'Set up a business', 'plus')}${btn('demo', 'Try a practice company', 'circle-play')}</div>
    ${btn('restore', 'Restore from a backup', 'archive-restore', 'link')}</div>
    <div id="update"></div><span class="footnote">Preview ${esc(version)} · Checks GitHub for updates when online</span></div>
    <div class="setupArt"><div class="artwork">
    <div class="paperBack"></div>
    <div class="paperArt"><div class="spread"><img src="mark.svg" width="40" alt=""><span class="miniTag">PAID</span></div><h3>Invoice</h3>
    <span>INV-0001</span><hr><div class="mockline"></div><div class="mockline short"></div><hr>
    <div class="spread"><span>Total</span><strong>1,280.00</strong></div></div>
    <div class="artChart"><div class="bars">${[38, 59, 48, 82, 67, 100].map((n) => `<b style="height:${n}%"></b>`).join('')}</div></div>
    <span class="artOK">${icon('check', 38)}</span></div>
    <div class="artCaption">${icon('lock-keyhole', 17)} Your records stay on your device</div>
    </div></div></section>`;
}
function setup() {
  modal(
    'Set up a business',
    `<p class="hint">Create separate books for one business. Use fictional data for this preview.</p>
    <div class="pair">${field('Business name', 'name', '', 'required autofocus maxlength="200" placeholder="Example Studio"')}
    <label>Base currency ${select('currency', currencies, 'MYR')}</label></div>${businessOptions()}
    <section class="connectBox"><div class="flex">${icon('sparkles', 18)}<b>Would you like help getting started?</b><small>Optional</small></div>
    <div class="providerPicks">${[
      ['local', 'Offline guide'],
      ['chatgpt', 'ChatGPT'],
      ['claude', 'Claude'],
    ]
      .map(
        ([key, name]) =>
          `<label><input type="radio" name="startHelp" value="${key}" ${key === 'local' ? 'checked' : ''}>${name}</label>`,
      )
      .join('')}</div>
    <p id="connectHint" class="fine">No account needed. Open Assistant anytime for help. Your business uses one base currency.</p></section>
    <div class="pair">${field('Opening cash & bank', 'start', '', 'inputmode="decimal" placeholder="0.00"')}${field('Opening date', 'date', today().slice(0, 4) + '-01-01', 'required', 'date')}</div>
    <p class="fine">Leave blank to start at zero. Use a date on or before your first transaction.</p>
    ${info('Preview · This computer account can access all local books. Keep a backup.', 'hard-drive')}`,
    'create',
    btn('close', 'Cancel') + submit('Create business', 'arrow-right'),
    true,
  );
}
function switcher() {
  modal(
    'Your businesses',
    `<div class="switcher">${state.books.map((b) => `<button data-do="switch:${b.id}"><span class="avatar">${esc(b.name[0])}</span><span class="cut">${esc(b.name)}</span>${b.demo ? '<span class="pill">Practice</span>' : ''}${b.id === book.id ? icon('check') : ''}</button>`).join('')}</div>
  ${info('These books are separate and stored under this computer account.')}`,
    '',
    btn('restore', 'Restore', 'archive-restore') + primary('create', 'Add business', 'plus'),
  );
}
function render(assistantTab) {
  if (!book) {
    welcome();
    updateBanner();
    return;
  }
  const item = nav.find((n) => n[0] === view);
  root.innerHTML = workspace.shell(
    item,
    headNote(),
    headAction(),
    (
      {
        assistant: helpDesk.template,
        home: workspace.todayPage,
        numbers: overview,
        cashier: salesList,
        orders: salesList,
        entries: listing,
        invoice: listing,
        bill: listing,
        reports: reports,
        data: dataTools,
        learn: tutorial,
        settings: settings,
      }[view] || (() => workspace.body(view))
    )(),
  );
  if (view === 'assistant') helpDesk.mount(assistantTab);
  if (view === 'data') refreshFolders();
  if (['entries', 'invoice', 'bill'].includes(view)) fillRows();
  updateBanner();
}
function headNote() {
  return {
    home: new Date().toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
    numbers: 'All transactions · ' + esc(book.currency),
    cashier: 'Cash sales and itemized receipts · ' + esc(book.currency),
    orders: 'Delivery slips and linked invoices',
    entries: 'All posted entries, including corrections',
    invoice: 'Track customer sales and payments',
    bill: 'Track supplier bills and payments',
    reports: 'Accrual basis · ' + esc(book.currency),
    data: 'Move records and keep a recovery copy',
    assistant: 'Get step-by-step help or ask about your totals',
    learn: 'Practice everyday tasks with step-by-step guidance',
    settings: 'Business details and desktop preferences',
  }[view];
}
async function saveModule(module, payload) {
  set(await call('workspace', { module, payload }));
  close();
  render();
}
function headAction() {
  if (view === 'home') return workspace.homeAction();
  if (workspace.routes.some((n) => n[0] === view)) return workspace.headAction(view);
  if (view === 'assistant') return btn('nav:learn', 'Tutorials', 'book-open');
  if ((view === 'orders' && !book.features.deliveries) || (view === 'cashier' && !book.features.cashier))
    return btn('nav:settings', 'Enable in Settings', 'settings');
  if (view === 'orders') return primary('newOrder', 'New delivery order', 'plus');
  if (view === 'cashier') return primary('cashSale', 'New cash sale', 'plus');
  if (view === 'entries')
    return (
      btn('export:transactions', 'Export all', 'download') + primary('choose', 'Add transaction', 'plus')
    );
  if (view === 'invoice' && !book.features.invoices)
    return btn('nav:settings', 'Enable invoices', 'settings');
  if (view === 'invoice' || view === 'bill') return primary('add:' + view, 'New ' + view, 'plus');
  if (view === 'reports')
    return btn('pdf:report', 'Save PDF', 'file-down') + primary('export:' + rep, 'Export CSV', 'download');
  if (view === 'data') return primary('backup', 'Back up now', 'database-backup');
  if (view === 'learn')
    return state.demo
      ? btn('leave', 'Use my own books', 'arrow-right')
      : primary('demo', 'Open practice company', 'graduation-cap');
  return '';
}
const total = (rows, key) => rows.reduce((s, row) => s + row[key], 0);
function tile(i, cl = '') {
  return `<span class="tile ${cl}">${icon(i, 19)}</span>`;
}
function metric(key, label, i, cl) {
  return `<section class="card metric"><div>${tile(i, cl)}${label}</div><strong>${money(R[key])}</strong></section>`;
}
function chart() {
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() + i - 5, 1);
    return {
      label: d.toLocaleDateString('en', { month: 'short' }),
      month: localDate(d).slice(0, 7),
      income: 0,
      expense: 0,
    };
  });
  for (const l of R.lines) {
    const m = months.find((m) => m.month === l.date.slice(0, 7));
    if (!m) continue;
    if (l.account.startsWith('Income · ')) m.income += l.credit - l.debit;
    if (l.account.startsWith('Expense · ')) m.expense += l.debit - l.credit;
  }
  const values = months.flatMap((m) => [m.income, m.expense]);
  const high = Math.max(0, ...values),
    low = Math.min(0, ...values),
    step = Math.pow(10, Math.max(0, Math.floor(Math.log10((high - low || 400) / 4))));
  const tick = Math.ceil((high - low || 400) / (4 * step)) * step;
  const min = Math.floor(low / tick) * tick,
    max = Math.max(min + 4 * tick, Math.ceil(high / tick) * tick);
  const y = (n) => (100 * (n - min)) / (max - min);
  const nums = Array.from({ length: Math.round((max - min) / tick) + 1 }, (_, j) => min + j * tick);
  return `<div class="card graph"><div class="spread"><h3>Income & expenses</h3><div class="legend"><b></b>Income<b></b>Expenses</div></div>
    <div class="plot">${nums.map((n) => `<div class="rule" style="bottom:${y(n)}%"><span>${Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(n / 100)}</span></div>`).join('')}
    ${months.map((m) => `<div class="barset"><span>${m.label}</span>${['income', 'expense'].map((k) => `<div title="${m.label} · ${nouns[k]} · ${number(m[k])}" style="bottom:${Math.min(y(0), y(m[k]))}%;height:${Math.abs(y(0) - y(m[k]))}%"></div>`).join('')}</div>`).join('')}</div></div>`;
}
function overview() {
  const open = book.entries
    .filter((e) => R.open[e.id] > 0)
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const rows = sorted();
  return `${!rows.length ? `<div class="welcomeTip">${tile('book-open')}<div><h3>Ready for your first entry?</h3><p>Follow a tutorial or bring in a spreadsheet.</p></div><div class="spacer"></div>${btn('nav:learn', 'Tutorials', 'book-open')}${btn('nav:data', 'Import CSV', 'upload')}</div>` : ''}
  <div class="metrics">${metric('cash', 'Cash & bank', 'wallet', 'purple')}${metric('receivable', 'To receive', 'arrow-down-left', 'green')}${metric('payable', 'To pay', 'arrow-up-right', 'orange')}${metric('profit', 'Net profit', 'trending-up', 'blue')}</div>
  <div class="dash">${chart()}<div class="card duelist"><div class="spread"><h3>Outstanding</h3>${btn('openReport', 'View all', '', 'link')}</div>
    ${
      open.length
        ? open
            .slice(0, 4)
            .map(
              (e) =>
                `<button data-do="detail:${e.id}" class="dueRow"><span class="cut">${esc(e.party)}<small class="${overdue(e) ? 'red' : ''}">${e.type === 'invoice' ? 'Invoice' : 'Bill'} · ${e.due ? (overdue(e) ? 'Overdue ' : 'Due ') + when(e.due, true) : 'No due date'}</small></span><strong>${number(R.open[e.id])}</strong></button>`,
            )
            .join('')
        : empty('circle-check', 'All caught up', 'No open invoices or bills.')
    }</div></div>
  <section class="card activity"><div class="spread"><h3>Recent transactions</h3>${btn('nav:entries', 'View all', '', 'link')}</div>${rows.length ? table(rows.slice(0, 5), 'entries') : empty('notebook-pen', 'No transactions yet', 'New entries will appear here.')}</section>`;
}
function overdue(e) {
  return !!e.due && e.due < today() && R.open[e.id] > 0;
}
function sorted() {
  return [...book.entries].reverse().sort((a, b) => b.date.localeCompare(a.date));
}
function status(e) {
  if (R.reversed.includes(e.id)) return '<span class="pill muted">Reversed</span>';
  if (e.type === 'reversal') return '<span class="pill muted">Correction</span>';
  if (!(e.id in R.open)) return '<span class="pill done">Posted</span>';
  if (!R.open[e.id]) return '<span class="pill done">Paid</span>';
  if (overdue(e)) return '<span class="pill late">Overdue</span>';
  return `<span class="pill">${R.open[e.id] === e.amount ? 'Open' : 'Part paid'}</span>`;
}
function table(rows, mode) {
  const docs = mode !== 'entries';
  return `<div class="scroll"><table><thead><tr><th>${docs ? 'Reference' : 'Type'}</th><th>${docs ? (mode === 'invoice' ? 'Customer' : 'Supplier') : 'Details'}</th><th>${docs ? 'Due date' : 'Date'}</th><th>Status</th><th class="num">Amount</th>${docs ? '<th class="num">Balance</th>' : ''}</tr></thead><tbody>
  ${rows.map((e) => `<tr class="clickable" tabindex="0" data-do="detail:${e.id}"><td>${docs ? esc(e.reference) : `<div class="flex">${tile(syms[e.type], ['receipt', 'income'].includes(e.type) ? 'green' : ['expense', 'payment'].includes(e.type) ? 'orange' : '')}${nouns[e.type]}</div>`}</td><td><div class="clip">${esc(e.party || e.description || e.category || '—')}<small>${esc(docs ? when(e.date) : e.reference || e.category || e.description)}</small></div></td><td>${when(docs ? e.due : e.date)}</td><td>${status(e)}</td><td class="num strong">${number(e.amount)}</td>${docs ? `<td class="num">${number(R.open[e.id])}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}
function listing() {
  const docs = view !== 'entries';
  const choices = docs
    ? [
        ['', 'All statuses'],
        ['unpaid', 'Outstanding'],
        ['overdue', 'Overdue'],
        ['paid', 'Paid'],
        ['reversed', 'Reversed'],
      ]
    : [['', 'All types'], ...Object.entries(nouns)];
  return `<section class="card"><div class="listBar"><div class="search">${icon('search', 16)}<input aria-label="Search" placeholder="Search names, references or notes" id="query" value="${esc(query)}"></div>${select('filter', choices, filter, 'aria-label="Filter transactions"')}<span class="spacer"></span><span class="fine" id="count"></span></div><div id="rows"></div></section>`;
}
function fillRows() {
  const docs = view !== 'entries';
  const list = sorted().filter(
    (e) =>
      (!docs || e.type === view) &&
      (!filter ||
        (!docs
          ? filter === e.type
          : filter === 'reversed'
            ? R.reversed.includes(e.id)
            : filter === 'overdue'
              ? overdue(e)
              : filter === 'unpaid'
                ? R.open[e.id] > 0
                : !R.open[e.id] && !R.reversed.includes(e.id))) &&
      [e.party, e.category, e.reference, e.description, ...e.items.map((i) => i.description)]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  $('#count').textContent = list.length + (list.length === 1 ? ' record · ' : ' records · ') + book.currency;
  $('#rows').innerHTML = list.length
    ? table(list.slice(0, limit), view) +
      (list.length > limit ? `<div class="more">${btn('more', 'Show more', 'chevron-down')}</div>` : '')
    : empty(
        docs ? syms[view] : 'search',
        query || filter ? 'No matching entries' : 'No entries yet',
        query || filter ? 'Try another name or filter.' : 'Add a new entry to get started.',
        view === 'invoice' && !book.features.invoices
          ? btn('nav:settings', 'Enable invoices', 'settings')
          : docs
            ? primary('add:' + view, 'New ' + view, 'plus')
            : primary('choose', 'Add transaction', 'plus'),
      );
}

function choose() {
  const choices = [
    ['income', 'Money received immediately'],
    ['expense', 'Money paid immediately'],
    ['invoice', 'Your customer will pay later'],
    ['bill', 'You will pay a supplier later'],
    ['opening', 'Starting cash and bank balance'],
  ];
  modal(
    'Add transaction',
    `<div class="choices">${book.features.cashier ? `<button data-do="cashSale">${tile('shopping-cart')}<div><b>Cash sale</b><p>Sell items and calculate change</p></div>${icon('chevron-right')}</button>` : ''}${choices
      .filter(([k]) => k !== 'invoice' || book.features.invoices)
      .filter(
        ([k]) =>
          k !== 'opening' || !book.entries.some((e) => e.type === 'opening' && !R.reversed.includes(e.id)),
      )
      .map(
        ([k, s]) =>
          `<button data-do="add:${k}">${tile(syms[k])}<div><b>${nouns[k]}</b><p>${s}</p></div>${icon('chevron-right')}</button>`,
      )
      .join(
        '',
      )}</div>${info('For payments against an invoice or bill, open the document and select Record payment.')}`,
  );
}
function itemRow(item = {}) {
  return `<div class="itemRow"><input aria-label="Item description" name="line" list="stockNames" required placeholder="Product or service" maxlength="2000" value="${esc(item.description)}"><input aria-label="Quantity" required type="number" name="qty" min="1" step="1" value="${esc(item.qty ?? 1)}"><input aria-label="Unit price" name="price" required inputmode="decimal" placeholder="0.00" value="${item.price != null ? number(item.price, false) : ''}">${btn('removeLine', '', 'trash-2', 'iconbtn', 'aria-label="Remove line"')}</div>`;
}
function changeTotal() {
  if (!$('#lineTotal')) return;
  delete $('#lineTotal').dataset.cents;
  if ($('#changeDue')) $('#changeDue').textContent = '—';
  let total = 0n;
  for (const r of el('.itemRow')) {
    const q = r.querySelector('[name=qty]').value,
      value = r.querySelector('[name=price]').value.trim(),
      p = value.replaceAll(',', '');
    if (value.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(value))
      return ($('#lineTotal').textContent = 'Check amounts');
    if (!/^\d{1,15}$/.test(q) || !/^(\d{0,12})(\.\d{0,2})?$/.test(p))
      return ($('#lineTotal').textContent = 'Check amounts');
    const [a, b = ''] = p.split('.');
    total += BigInt(q) * BigInt(a + b.padEnd(2, '0'));
  }
  if (total <= 99999999999999n) $('#lineTotal').dataset.cents = String(total);
  refreshChange(total);
  $('#lineTotal').textContent =
    total > 99999999999999n ? 'Amount too large' : book.currency + ' ' + number(Number(total));
}
function edit(type, target = null, practice = false) {
  const doc = ['invoice', 'bill'].includes(type),
    paid = ['receipt', 'payment'].includes(type),
    rev = type === 'reversal',
    linked = paid || rev,
    opening = type === 'opening';
  const sale = ['income', 'invoice'].includes(type);
  const entries = book.entries.filter((e) => e.type === type);
  const refs = new Set(entries.map((e) => e.reference.toUpperCase()));
  let ref = '',
    i = entries.length;
  if (doc)
    do {
      ref =
        (sale ? book.controls.settings.invoice : book.controls.settings.bill) + String(++i).padStart(4, '0');
    } while (refs.has(ref.toUpperCase()));
  const suggestions = (id, values) =>
    `<datalist id="${id}">${[...new Set(values)]
      .filter(Boolean)
      .map((x) => `<option value="${esc(x)}"></option>`)
      .join('')}</datalist>`;
  const undoOpening = rev && target.type === 'opening';
  const openingIds = new Set(book.entries.filter((e) => e.type === 'opening').map((e) => e.id));
  const priorDate =
    opening && book.entries.findLast((e) => e.type === 'reversal' && openingIds.has(e.against))?.date;
  const start = priorDate || (undoOpening || (target && target.date > today()) ? target.date : today());
  modal(
    rev ? 'Reverse entry' : paid ? 'Record payment' : opening ? 'Opening balance' : 'New ' + type,
    `
  ${practice ? info('Practice invoice · The customer and item are filled in. Review them, then save your invoice.', 'graduation-cap') : ''}
  ${linked ? `<div class="summary"><div><h3>${esc(target.party || target.description || nouns[target.type])}</h3><p>${esc(target.reference)} · ${when(target.date)}</p></div><div>${money(rev ? target.amount : R.open[target.id])}<p>${rev ? 'To reverse' : 'Outstanding'}</p></div></div>` : ''}
  ${
    !linked && !opening
      ? `<div class="pair">${field(sale ? 'Customer' : 'Supplier', 'party', practice ? 'Willow Books' : '', `list="parties" maxlength="200" autofocus ${doc ? 'required' : 'placeholder="Optional"'}`)}
  ${field(doc ? (sale ? 'Invoice number' : 'Bill reference') : 'Reference', 'reference', ref, doc ? 'required maxlength="120"' : 'placeholder="Optional" maxlength="120"')}</div>
  ${suggestions('parties', directoryUI.parties())}`
      : ''
  }
  <div class="pair">${field(doc ? (sale ? 'Invoice date' : 'Bill date') : 'Date', 'date', start, `required ${undoOpening ? 'readonly' : linked ? 'min="' + target.date + '"' : ''}`, 'date')}
  ${doc ? field('Due date', 'due', today(book.controls.settings.terms), '', 'date') : rev ? '' : field('Amount (' + book.currency + ')', 'amount', paid ? number(R.open[target.id], false) : '', 'required inputmode="decimal" placeholder="0.00" maxlength="32"')}</div>
  ${
    doc
      ? `<div class="itemHead"><span>Item</span><span>Qty</span><span>Unit price</span><span></span></div><div id="items">${itemRow(practice ? { description: 'Cover design', qty: 1, price: 35000 } : {})}</div>
  <div class="spread lineEnd">${btn('line', 'Add item', 'plus', 'link')}<strong id="lineTotal"></strong></div>`
      : ''
  }
  ${!linked && !opening ? field('Category', 'category', sale ? 'Sales' : 'General expenses', 'list="categories" maxlength="120"') + suggestions('categories', entries.map((e) => e.category).concat(sale ? ['Sales', 'Services', 'Other income'] : ['Supplies', 'Rent', 'Travel', 'Marketing', 'Utilities', 'General expenses'])) : ''}
  ${field(rev ? (target.offset ? 'Reason for reversing both sides of this contra' : 'Reason for reversal') : 'Notes', 'description', opening ? 'Opening balance' : '', rev ? 'required autofocus maxlength="2000"' : 'placeholder="Optional" maxlength="2000"')}
  ${rev ? info(undoOpening ? 'This reverses the opening on its original date. Then use Add transaction → Opening balance to enter a replacement.' : 'This adds an opposite entry. Both records remain in your history.', 'rotate-ccw') : `<p class="fine">Posts immediately to ${esc(book.name)}. To correct it, reverse the entry.</p>`}`,
    'entry',
    btn('close', 'Cancel') +
      submit(rev ? 'Reverse entry' : paid ? 'Record payment' : doc ? 'Save ' + type : 'Save entry'),
    doc,
  );
  modalData = { type, target, practice };
  changeTotal();
}
function detail(e) {
  const rev = R.reversed.includes(e.id);
  const doc = ['invoice', 'bill'].includes(e.type);
  const link = book.entries.find((x) => x.id === e.against);
  const related = book.entries.filter((x) => x.against === e.id);
  const sale = book.sales.find((s) => s.entryId === e.id);
  const delivery = book.orders.find((o) => o.invoiceId === e.id);
  const title = sale ? 'Cash receipt' : nouns[e.type];
  const lines = sale
    ? sale.items
    : e.items.length
      ? e.items
      : [{ description: e.description || e.category, qty: 1, price: e.amount }];
  const h = `<article id="document">
  <div class="spread docHeading"><div><h2>${esc(book.name)}</h2><p class="multiline">${esc([book.registration, book.address, book.email].filter(Boolean).join('\n'))}</p></div><div class="right"><h2>${title}</h2>${esc(e.reference)}<p>${when(e.date)}</p>${status(e)}</div></div>
  <div class="spread address"><div>${e.party ? `<small>${e.type === 'invoice' ? 'Bill to' : e.type === 'bill' ? 'Supplier' : 'Contact'}</small><h3>${esc(e.party)}</h3>` : ''}</div>${e.due ? `<div class="right"><small>Due date</small><b>${when(e.due)}</b></div>` : ''}</div>
  <table><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Total</th></tr></thead>
  <tbody>${lines.map((l) => `<tr><td>${esc(l.description || nouns[e.type])}</td><td class="num">${l.qty}</td><td class="num">${number(l.price)}</td><td class="num">${number(l.price * l.qty)}</td></tr>`).join('')}</tbody></table>
  <div class="docTotal"><div class="spread">Total ${money(e.amount)}</div>${sale ? `<div class="spread">Cash received ${money(sale.tendered)}</div><div class="spread strong">Change ${money(sale.tendered - e.amount)}</div>` : ''}${doc && !rev ? `<div class="spread">Settled ${money(e.amount - R.open[e.id])}</div><div class="spread strong">Balance due ${money(R.open[e.id])}</div>` : ''}</div>
  ${delivery ? `<p>Delivery order · ${esc(delivery.reference)}</p>` : ''}${e.items.length && e.description ? `<p>${esc(e.description)}</p>` : ''}${link ? `<p>Linked to ${esc(link.reference || nouns[link.type])} · ${when(link.date)}</p>` : ''}${e.type === 'journal' ? `<p>Debit ${esc(e.dr)} · Credit ${esc(e.cr)}</p>` : ''}<p class="multiline">${esc(book.controls.settings.footer)}</p></article>`;
  const rel = [...(link ? [link] : []), ...related];
  modal(
    sale ? 'Cash receipt' : title + ' details',
    h +
      documentsUI.related(e.id) +
      officeUI.related(e) +
      catalogUI.related(e) +
      mailUI.related(e) +
      (rel.length
        ? `<h4>Related entries</h4>${rel.map((r) => btn('detail:' + r.id, esc(r.reference || nouns[r.type]) + ' · ' + when(r.date) + ' · ' + number(r.amount), 'chevron-right', 'link')).join(' ')}`
        : ''),
    '',
    (!rev && e.type !== 'reversal' ? btn('reverse:' + e.id, 'Reverse', 'rotate-ccw', 'link danger') : '') +
      '<span class="spacer"></span>' +
      btn('pdf:' + e.id, 'Save PDF', 'download') +
      (sale && book.features.cashier ? primary('cashSale', 'Next sale', 'plus') : '') +
      (R.open[e.id] > 0 ? primary('pay:' + e.id, 'Record payment', 'check') : ''),
    true,
  );
}
const repTypes = [
  ['profit', 'Profit & loss'],
  ['balance', 'Balance sheet'],
  ['trial', 'Trial balance'],
  ['journal', 'Journal'],
  ['outstanding', 'Outstanding'],
];
function reports() {
  const cumulative = ['trial', 'outstanding', 'balance'].includes(rep);
  return `<section class="card"><div class="tabs">${repTypes.map(([k, t]) => btn('rep:' + k, t, '', rep === k ? 'selected' : '')).join('')}</div>
  <form id="dates" class="listBar dates">${cumulative ? '' : field('From', 'from', range.from, '', 'date')}${field(cumulative ? 'As of' : 'To', 'to', range.to, '', 'date')}${submit('Apply', 'list-filter')}${btn('reset', 'All dates', '', 'link')}</form>
  <article id="report" class="report"><div class="spread"><div><h2>${repTypes.find((r) => r[0] === rep)[1]}</h2><p>${esc(book.name)} · ${esc(book.currency)}</p></div><div class="fine">${!cumulative && range.from ? when(range.from) + ' to ' : range.to ? 'Through ' : ''}${range.to ? when(range.to) : range.from && !cumulative ? 'latest' : 'All dates'}</div></div>
  ${reportTable()}</article></section>`;
}
function reportTable() {
  const rows = (headers, lines) =>
    `<table><thead><tr>${headers.map((s) => `<th class="${s.startsWith('#') ? 'num' : ''}">${s.replace(/^#/, '')}</th>`).join('')}</tr></thead><tbody>${lines.map((r) => `<tr>${r.map((x) => (typeof x === 'number' ? `<td class="num">${number(x)}</td>` : `<td>${esc(x)}</td>`)).join('')}</tr>`).join('')}</tbody></table>`;
  const r = period;
  if (rep === 'profit') {
    const totals = new Map();
    for (let l of r.lines) {
      if (/^(Income|Expense) · /.test(l.account))
        totals.set(
          l.account,
          (totals.get(l.account) || 0) +
            (l.account.startsWith('Income') ? l.credit - l.debit : l.debit - l.credit),
        );
    }
    const block = (key, t, label) =>
      `<h4>${label}</h4>${[...totals]
        .filter(([k]) => k.startsWith(key + ' · '))
        .map(
          ([k, v]) =>
            `<div class="spread reportLine">${esc(k.slice(key.length + 3))}<span>${number(v)}</span></div>`,
        )
        .join(
          '',
        )}<div class="spread reportLine strong">Total ${label.toLowerCase()}<span>${number(t)}</span></div>`;
    return (
      block('Income', r.income, 'Income') +
      block('Expense', r.expense, 'Expenses') +
      `<div class="reportNet spread"><h3>Net profit</h3>${money(r.profit)}</div>`
    );
  }
  if (rep === 'balance')
    return rows(
      ['Account', '#Amount'],
      [
        ['Cash & bank', r.cash],
        ['Accounts receivable', r.receivable],
        ...r.assets,
        ['Total assets', r.totalAssets],
        ...r.debts,
        ['Accounts payable', r.payable],
        ['Equity including earnings', r.equity],
        ['Total liabilities and equity', r.totalDebts + r.equity],
      ],
    );
  if (rep === 'trial')
    return rows(
      ['Account', '#Debit', '#Credit'],
      [
        ...r.trial.map((l) => [l.account, l.debit, l.credit]),
        ['Total', total(r.trial, 'debit'), total(r.trial, 'credit')],
      ],
    );
  if (rep === 'outstanding')
    return (
      rows(
        ['Reference', 'Contact', 'Due date', '#Balance'],
        book.entries
          .filter((e) => r.open[e.id] > 0)
          .map((e) => [nouns[e.type] + ' · ' + e.reference, e.party, when(e.due), r.open[e.id]]),
      ) +
      `<div class="spread reportNet"><b>To receive ${number(r.receivable)}</b><b>To pay ${number(r.payable)}</b></div>`
    );
  const ref = new Map(book.entries.map((e) => [e.id, e.reference || e.party || nouns[e.type]]));
  return rows(
    ['Date', 'Reference', 'Account', '#Debit', '#Credit'],
    r.lines.map((l) => [when(l.date), ref.get(l.id), l.account, l.debit, l.credit]),
  );
}
function toolCard(i, title, p, actions) {
  return `<section class="card tool">${tile(i)}<h3>${title}</h3><p>${p}</p><div class="actions">${actions}</div></section>`;
}
function dataTools() {
  return `<div class="grid">
    ${toolCard('file-up', 'Import a CSV', 'Add cash income, expenses, invoices, bills or an opening balance. Review each row before saving. Up to 2,000 rows or 2 MiB.', primary('preview', 'Choose CSV', 'upload') + btn('template', 'Sample CSV', 'download', 'link'))}
    ${toolCard('file-down', 'Export a spreadsheet', 'Choose a CSV for all dates. Use Reports for date filters or a printable PDF.', select('exportKind', [['transactions', 'All transactions'], ...repTypes], 'transactions', 'aria-label="Export format"') + btn('exportChoice', 'Export', 'download'))}
    ${toolCard('database-backup', 'Back up this business', `Save every entry and payment link to a .sjbooks file. ${state.backup ? 'Last backup on ' + new Date(state.backup).toLocaleDateString('en-GB') + (state.backed ? '.' : '. You have newer changes.') : 'No backup saved yet.'}`, btn('backup', 'Save backup', 'download'))}
    ${toolCard('archive-restore', 'Restore a business', 'Check a .sjbooks file and open it as a separate copy. Your existing books stay untouched.', btn('restore', 'Choose backup', 'folder-open'))}${mappingUI.button()}<section class="card tool" id="folderInfo">${tile('folder-open')}<h3>Daily backup folder</h3><p>Checking settings…</p></section></div>
    ${info('CSV is for spreadsheets. Use a backup to move a whole business, including payments and reversals. Backups and exports are unencrypted. Store them securely.', 'lock-keyhole')}`;
}
async function refreshFolders() {
  const el = $('#folderInfo');
  try {
    const status = await call('folderState');
    if (!el?.isConnected) return;
    el.innerHTML = `${tile('folder-open')}<h3>Daily backup folder</h3><p>${status.folder ? esc(status.folder) + '<br>Latest copy · ' + (status.last ? esc(new Date(status.last).toLocaleString()) : 'Pending') : 'Optional. Save a daily copy of this business after changes. Choose a private folder, including one synced by your own drive app.'}</p>${status.error ? `<p class="red">${esc(status.error)}</p>` : ''}<div class="actions">${btn('folderIntro', status.folder ? 'Change folder' : 'Choose folder', 'folder-open')}${status.folder ? btn('folderDisable', 'Turn off', '', 'link danger') : ''}</div>`;
  } catch (e) {
    if (el?.isConnected) el.textContent = e.message;
  }
}
function preview(p) {
  modal(
    'Review CSV import',
    `<p>${esc(p.filename)} → <b>${esc(book.name)}</b> · ${esc(book.currency)}</p>
  <div class="summary"><b>${p.valid} ready</b><b>${p.duplicates} ${p.duplicates === 1 ? 'duplicate' : 'duplicates'}</b><b class="${p.invalid ? 'red' : ''}">${p.invalid} invalid</b></div>
  <div class="preview"><table><thead><tr><th>Row</th><th>Type & date</th><th>Contact</th><th class="num">Amount</th><th>Check</th></tr></thead><tbody>
  ${p.rows.map(({ entry: e, line, issue, duplicate }) => `<tr><td>${line}</td><td>${esc(e?.type)}<small>${esc(e?.date)}</small></td><td>${esc(e?.party)}<small>${esc(e?.reference)}</small></td><td class="num">${Number.isSafeInteger(e?.amount) ? number(e.amount) : '—'}</td><td class="${issue && !duplicate ? 'red' : ''}">${esc(duplicate ? 'Skip duplicate' : issue || 'Ready')}</td></tr>`).join('')}</tbody></table></div>
  ${info(p.invalid ? 'Fix invalid rows in the original spreadsheet and choose the file again. No rows have been posted.' : 'Duplicates will be skipped. Import posts the remaining rows immediately.')}`,
    '',
    btn('close', 'Cancel') +
      (p.invalid || !p.valid
        ? btn('preview', 'Choose CSV', 'upload')
        : primary('apply', 'Import ' + p.valid + (p.valid === 1 ? ' entry' : ' entries'), 'check')),
    true,
  );
  modalData = p;
}

const lessons = [
  [
    'building-2',
    'Set up your books',
    'Start with a name and one currency.',
    'Choose your business name in the sidebar, then Add business. Pick a type and adjust the suggested sales tools. Set the opening cash and bank total before your first entry. Use Settings for the address and registration number that appear on invoices.',
    'Set up a business',
    'create',
  ],
  [
    'file-text',
    'Create your first invoice',
    'Record a sale that will be paid later.',
    'Choose New invoice. Add a customer, reference and dates. Enter an item, quantity and price. Save the invoice, then use Save PDF to give the customer a copy. The unpaid amount appears in To receive.',
    'Practice an invoice',
    'practiceInvoice',
  ],
  [
    'hand-coins',
    'Record a payment',
    'Keep each payment linked to its invoice.',
    'In Invoices, open an unpaid sale. Select Record payment, check the date and enter the amount received. A partial payment leaves the rest open. For a supplier, use the same steps under Bills.',
    'Open invoices',
    'nav:invoice',
  ],
  [
    'receipt-text',
    'Record a cost',
    'Choose between an expense and a bill.',
    'For a purchase you paid for straight away, use Add transaction and Expense. Add the amount and category. If you owe the supplier, choose Bill and pay it later. Record the purchase once.',
    'Record an expense',
    'add:expense',
  ],
  [
    'chart-column',
    'Check the results',
    'Review income, costs and unpaid balances.',
    'Open Reports and pick a date range. Profit & loss includes invoiced sales and bills when recorded. The balance sheet shows what is held and owed through the end date. Use the journal to trace both sides of each entry.',
    'Open reports',
    'nav:reports',
  ],
  [
    'rotate-ccw',
    'Correct an entry',
    'Keep a record of every correction.',
    'Open the entry in Transactions, choose Reverse, set a date and provide a reason. Then post a corrected entry with a new reference. To reverse a paid invoice or bill, reverse its linked payments first.',
    'Find an entry',
    'nav:entries',
  ],
  [
    'file-spreadsheet',
    'Bring in a spreadsheet',
    'Use the sample CSV to match the columns.',
    'Use fictional rows. Give identical purchases different IDs. A conflicting ID or reference can block import. Use YYYY-MM-DD dates and positive amounts such as 125.50. Save a comma-separated UTF-8 file. Choose CSV, check the business and amounts, and fix invalid rows before importing. Existing matches are skipped.',
    'Open import tools',
    'nav:data',
  ],
  [
    'database-backup',
    'Back up and move',
    'Take a complete copy to another computer.',
    'Choose Back up now in Import & export. Keep the .sjbooks file in secure storage. On the other computer, select Restore and review its name and entry count. It opens as a new copy. Changes on the two computers do not sync.',
    'Open backup tools',
    'nav:data',
  ],
  [
    'shopping-cart',
    'Take a cash sale',
    'Give the correct change.',
    'In Settings, turn on Cashier and save. Choose Cashier → New cash sale. Sell two mugs for 12.50 each. Enter 30.00 received and check for 5.00 change. Complete the sale and save the receipt as a PDF. Income increases by 25.00.',
    'Choose sales tools',
    'nav:settings',
  ],
  [
    'truck',
    'Deliver before billing',
    'Keep the delivery separate from the sale.',
    'Enable Delivery orders and Invoices in Settings. Open Delivery orders, add a customer and items, then save the delivery slip. The slip hides prices. Use Create invoice to record the sale once. Collect payment from the invoice.',
    'Choose sales tools',
    'nav:settings',
  ],
];
function tutorial() {
  const [i, title, subtitle, body, action, key] = lessons[lesson];
  return `<section class="card course"><div class="lessonList">${lessons.map(([ic, t], j) => btn('lesson:' + j, `<span>${j + 1}</span>${t}`, '', j === lesson ? 'active' : '')).join('')}</div><div class="lesson">
  ${tile(i)}<h6>Lesson ${lesson + 1} of ${lessons.length}</h6><h2>${title}</h2><h3>${subtitle}</h3><p>${body}</p>
  <div>${primary(key, action, 'arrow-right')}</div>
  <div class="nextLesson">${lesson ? btn('lesson:' + (lesson - 1), 'Previous', 'chevron-left', 'link') : ''}<div class="spacer"></div>${lesson === lessons.length - 1 ? btn('nav:home', 'Finish', 'check') : btn('lesson:' + (lesson + 1), 'Next lesson', 'chevron-right')}</div></div></section>
  ${info(state.demo ? 'You’re using practice books. Return to your own business from the sidebar.' : 'Use the practice company to try these tasks without affecting your business. Practice an invoice opens the separate sample business.', 'graduation-cap')}`;
}
function settings() {
  return `<div class="grid settings"><section class="card"><h3>Business profile</h3><p>These details appear on your documents.</p>
  <form id="profile">${field('Business name', 'name', book.name, 'required maxlength="200"')}${field('Registration number', 'registration', book.registration, 'maxlength="200"')}${field('Contact email', 'email', book.email, 'maxlength="320"', 'email')}
  <label>Business address<textarea name="address" maxlength="2000" rows="3">${esc(book.address)}</textarea></label><p class="fine">Base currency · ${esc(book.currency)}</p>${businessOptions(book)}${submit('Save details')}</form></section>
  <div><section class="card"><h3>Document preferences</h3><p>Change payment terms, prefixes and the printed footer.</p>${btn('nav:preferences', 'Print & numbering', 'printer')}</section><section class="card"><h3>SJ Books Desktop</h3><p>Preview · v${esc(version)} · MIT license</p>
  <label class="check"><input type="checkbox" name="auto" ${state.updates ? 'checked' : ''}> Check GitHub for updates automatically</label><p class="fine">When online, check for newer signed releases at launch, on reconnect and every 12 hours. Your books stay here. You choose when to install and restart.</p>
  <div class="actions">${btn('check', 'Check for updates', 'rotate-ccw')}${btn('source', 'GitHub', 'external-link', 'link')}</div><p id="updateStatus" role="status"></p></section>
  <section class="card"><h3>Optional AI help</h3><p>Connect ChatGPT or Claude in Assistant. Review each question before sending. Local guides work without an account.</p>${btn('nav:assistant', 'Open Assistant', 'sparkles')}</section>
  <section class="card"><h3>Help improve SJ Books</h3><p>Share what worked and where you got stuck. Feedback is public on GitHub. Leave out personal information, company records and backups.</p>${btn('feedback', 'Share feedback', 'external-link')}</section>
  <section class="card"><h3>Local data</h3><p>One computer account can access all businesses here. Data is stored locally without app-level encryption. Keep a backup in a secure location.</p>${btn('backup', 'Back up this business', 'database-backup')}</section></div></div>`;
}
function updateBanner() {
  const n = $('#update');
  if (n && !book) {
    n.innerHTML = available ? btn('upgrade', 'Review update to v' + esc(available), 'download', 'link') : '';
    return;
  }
  if (n)
    n.innerHTML = available
      ? `<div class="welcomeTip">${icon('download')}<b>Version ${esc(available)} is available.</b><span class="spacer"></span>${btn('upgrade', 'Review update')}</div>`
      : '';
}
let checking = false;
async function check(auto = false) {
  if (checking || (auto && !navigator.onLine)) return;
  checking = true;
  const note = $('#updateStatus');
  if (note) note.textContent = 'Checking GitHub…';
  try {
    const result = await call('check');
    available = result.available ? result.version : '';
    updateBanner();
    if (note) note.textContent = available ? 'Update available.' : 'You have the latest version.';
  } catch (e) {
    if (note) note.textContent = navigator.onLine ? e.message : 'Offline. You can keep working.';
    else if (!auto) throw e;
  } finally {
    checking = false;
  }
}
async function exportPDF(key) {
  const area = key === 'report' ? $('#report') : $('#document');
  const p = $('#paper');
  p.innerHTML = `<div class="printed">${state.demo ? '<h4>Practice company · Sample data</h4>' : ''}${area.outerHTML}</div>`;
  try {
    await document.fonts.ready;
    const f = await call('pdf', {
      label:
        key === 'report'
          ? rep
          : book.entries.find((e) => e.id === key)?.reference ||
            book.orders.find((o) => o.id === key)?.reference ||
            book.documents.find((d) => d.id === key)?.reference ||
            'entry',
    });
    if (f) toast('Saved ' + f);
  } finally {
    p.innerHTML = '';
  }
}
async function act(node) {
  const [k, arg, ...parts] = node.dataset.do.split(':');
  if (k === 'mail') return mailUI.action(arg, ...parts);
  if (k === 'map') return mappingUI.action(arg, ...parts);
  if (k === 'cat') return catalogUI.action(arg, ...parts);
  if (k === 'rev') return reviewUI.action(arg, ...parts);
  if (k === 'docs') return documentsUI.action(arg, ...parts);
  if (k === 'dir') return directoryUI.action(arg, ...parts);
  if (k === 'fin') return financeUI.action(arg, ...parts);
  if (k === 'desk') return workspace.action(arg, ...parts);
  if (k === 'office') return officeUI.action(arg, ...parts);
  const target = book?.entries.find((x) => x.id === arg);
  const order = book?.orders.find((o) => o.id === arg);
  switch (k) {
    case 'cashSale':
      salesForm(true);
      break;
    case 'newOrder':
      salesForm(false);
      break;
    case 'order':
      orderDetail(order);
      break;
    case 'invoiceOrder':
      invoiceOrder(order);
      break;
    case 'voidOrder':
      modal(
        'Cancel delivery?',
        `<p>Cancel ${esc(order.reference)} for ${esc(order.party)}? The order will remain in your history and cannot be invoiced.</p>`,
        '',
        btn('order:' + arg, 'Keep order') + primary('confirmVoid:' + arg, 'Cancel order'),
      );
      break;
    case 'confirmVoid':
      set(await call('cancelDelivery', { orderId: arg }));
      go('orders');
      toast('Delivery cancelled.');
      break;
    case 'exactCash': {
      const cents = $('#lineTotal').dataset.cents;
      if (!cents || cents === '0') throw Error('Enter the items and prices first.');
      $('dialog [name=tendered]').value = number(Number(cents), false);
      changeTotal();
      break;
    }
    case 'salesMore':
      limit += 100;
      render();
      break;
    case 'nav':
      go(arg);
      break;
    case 'create':
      setup();
      break;
    case 'demo': {
      const wasLearning = view === 'learn';
      start(await call('demo'));
      if (wasLearning) go('learn');
      break;
    }
    case 'leave':
      state.books.some((x) => !x.demo) ? switcher() : setup();
      break;
    case 'switcher':
      switcher();
      break;
    case 'switch':
      start(await call('select', { id: arg }));
      break;
    case 'choose':
      choose();
      break;
    case 'add':
      edit(arg);
      break;
    case 'detail':
      detail(target);
      break;
    case 'pay':
      edit(target.type === 'invoice' ? 'receipt' : 'payment', target);
      break;
    case 'reverse':
      edit('reversal', target);
      break;
    case 'line':
      $('#items').insertAdjacentHTML('beforeend', itemRow());
      el('[name=line]').at(-1).focus();
      changeTotal();
      break;
    case 'removeLine':
      if (el('.itemRow').length > 1) node.closest('.itemRow').remove();
      else throw Error('Keep at least one item.');
      changeTotal();
      break;
    case 'close':
      close();
      break;
    case 'more':
      limit += 100;
      fillRows();
      break;
    case 'lesson':
      lesson = Number(arg);
      render();
      break;
    case 'practiceInvoice':
      if (!state.demo) start(await call('demo'));
      if (!book.features.invoices) {
        go('settings');
        toast('Turn on Invoices and save, then return to Tutorials.');
        break;
      }
      edit('invoice', null, true);
      break;
    case 'openReport':
      rep = 'outstanding';
      range = { from: '', to: '' };
      period = R;
      go('reports');
      break;
    case 'rep':
      rep = arg;
      render();
      break;
    case 'reset':
      range = { from: '', to: '' };
      period = R;
      render();
      break;
    case 'feedback':
    case 'source':
      await call(k);
      break;
    case 'check':
      await check();
      break;
    case 'upgrade':
      modal(
        'Install update?',
        `<p>Download the signed v${esc(available)} update from GitHub and restart SJ Books. Save any changes and back up your business first.</p>`,
        '',
        btn('close', 'Cancel') + primary('install', 'Install and restart', 'download'),
      );
      break;
    case 'install':
      node.textContent = 'Verifying update…';
      try {
        await call('install');
      } finally {
        node.textContent = 'Install and restart';
      }
      break;
    case 'folderIntro':
      modal(
        'Set up daily backups?',
        `<p>Choose a folder for <b>${esc(book.name)}</b>. A copy will be saved now. While the app is running it checks the active business every 15 minutes and saves changed books at most once each day.</p>
      ${info('Backups contain unencrypted records and attachments. Anyone with access to the folder can read them. A cloud-synced folder may upload copies through your sync app.')}<p>Copies stay in the folder until you remove them. Keep an eye on disk space. Use Save backup for a fresh copy before making important changes.</p>`,
        '',
        btn('close', 'Cancel') + primary('folderChoose', 'Choose folder & save', 'folder-open'),
      );
      break;
    case 'folderChoose':
    case 'folderDisable': {
      const result = await call(k);
      if (result) {
        close();
        set(await call('init'));
        render();
        toast(
          k === 'folderDisable' ? 'Daily backups off. Existing copies kept.' : 'Daily backup folder saved.',
        );
      }
      break;
    }
    case 'backup': {
      const result = await call('backup');
      if (result) {
        state = result.state;
        if (view === 'data') render();
        toast('Backup saved · ' + result.file);
      }
      break;
    }
    case 'restore': {
      const b = await call('inspect');
      if (b) {
        modal(
          'Restore backup?',
          `<h3>${esc(b.name)}</h3><p>${b.count} entries · ${b.orders} delivery orders · ${b.sales} cash sales · ${esc(b.currency)}</p>${info('This creates a separate business. No existing records will be replaced.')}`,
          '',
          btn('close', 'Cancel') + primary('confirmRestore', 'Restore copy', 'archive-restore'),
        );
        modalData = b;
      }
      break;
    }
    case 'confirmRestore':
      start(await call('restore', { token: modalData.token }));
      toast('Restored as a separate business.');
      break;
    case 'template':
    case 'export':
    case 'exportChoice': {
      const kind = k === 'exportChoice' ? $('[name=exportKind]').value : arg;
      const f = await call(k === 'template' ? 'template' : 'export', {
        kind,
        ...(view === 'reports' ? range : {}),
      });
      if (f) toast('Saved ' + f);
      break;
    }
    case 'pdf':
      await exportPDF(arg);
      break;
    case 'preview': {
      const p = await call('preview');
      if (p) preview(p);
      break;
    }
    case 'apply': {
      const n = modalData.valid;
      set(await call('import', { token: modalData.token }));
      go('entries');
      toast('Imported ' + n + (n === 1 ? ' entry.' : ' entries.'));
      break;
    }
  }
}
async function form(f) {
  const data = Object.fromEntries(new FormData(f));
  if (f.id.startsWith('mail')) return mailUI.form(f, data);
  if (f.id.startsWith('map')) return mappingUI.form(f, data);
  if (f.id.startsWith('cat')) return catalogUI.form(f, data);
  if (f.id.startsWith('rev')) return reviewUI.form(f, data);
  if (f.id.startsWith('docs')) return documentsUI.form(f, data);
  if (f.id.startsWith('dir')) return directoryUI.form(f, data);
  if (f.id.startsWith('fin')) return financeUI.form(f, data);
  if (f.id.startsWith('office')) return officeUI.form(f, data);
  switch (f.id) {
    case 'checkout':
    case 'delivery':
    case 'invoiceOrder':
      await saveSalesForm(f, data);
      break;
    case 'create': {
      const { startHelp, ...profile } = data;
      const result = await call('new', profileFields(f, profile));
      if (['chatgpt', 'claude'].includes(startHelp)) {
        set(result);
        go('assistant', startHelp);
        toast('Business created. Connect when ready or choose Today.');
      } else {
        start(result);
        toast('Your books are ready. Open Assistant for the local guide.');
      }
      break;
    }
    case 'profile':
      set(await call('profile', { profile: profileFields(f, data) }));
      render();
      toast('Business details saved.');
      break;
    case 'dates': {
      const values = { from: data.from || '', to: data.to || '' };
      period = await call('report', values);
      range = values;
      render();
      break;
    }
    case 'entry': {
      const { type, target, practice } = modalData;
      const entry = { ...data, type, against: target?.id || '' };
      if ($('#items'))
        entry.items = el('.itemRow').map((r) => ({
          description: r.querySelector('[name=line]').value,
          qty: r.querySelector('[name=qty]').value,
          price: r.querySelector('[name=price]').value,
        }));
      set(await call('post', { entry }));
      close();
      render();
      if (type === 'invoice' || type === 'bill') detail(book.entries.at(-1));
      else toast('Saved ' + nouns[type].toLowerCase() + '.');
      if (practice) lesson = 2;
      break;
    }
  }
}
async function runTask(fn, button) {
  if (busy) return;
  busy = true;
  if (button) button.disabled = true;
  const err = $('.form-error');
  if (err) err.textContent = '';
  try {
    await fn();
  } catch (e) {
    const box = $('.form-error');
    if (box) {
      box.textContent = e.message;
      box.scrollIntoView({ block: 'nearest' });
    } else toast(e.message, true);
  } finally {
    busy = false;
    if (button) button.disabled = false;
  }
}
document.addEventListener('click', (e) => {
  const node = e.target.closest('[data-do]');
  if (node) runTask(() => act(node), node.tagName === 'BUTTON' ? node : null);
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  runTask(() => form(e.target), e.submitter);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('tr[data-do]')) e.target.click();
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'query') {
    query = e.target.value;
    limit = 60;
    fillRows();
  }
  if (e.target.id === 'saleQuery') {
    query = e.target.value;
    limit = 60;
    const pos = e.target.selectionStart;
    $('#content').innerHTML = salesList();
    $('#saleQuery').focus();
    $('#saleQuery').setSelectionRange(pos, pos);
  }
  if (e.target.closest('.itemRow') || e.target.name === 'tendered') changeTotal();
});
document.addEventListener('change', (e) => {
  if (e.target.name === 'startHelp') {
    $('#connectHint').textContent =
      {
        local: 'No account needed. Open Assistant anytime for help.',
        chatgpt:
          'After setup, continue in your browser to connect an eligible ChatGPT plan. Usage limits apply.',
        claude: 'After setup, use your own separately billed Anthropic API key or ask in your browser.',
      }[e.target.value] + ' Connections are shared across businesses under this computer account.';
    $('#create [type=submit]').innerHTML =
      (e.target.value === 'local' ? 'Create business' : 'Create & open Assistant') + icon('arrow-right', 16);
  }
  if (e.target.name === 'filter') {
    filter = e.target.value;
    limit = 60;
    fillRows();
  }
  if (e.target.name === 'auto')
    runTask(async () => {
      state.updates = await call('auto', { on: e.target.checked });
      if (state.updates) check(true);
      toast('Update preference saved.');
    });
});
dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  if (!busy) close();
});
(async () => {
  try {
    set(await call('init'));
    render();
    const checkWhenOnline = () => {
      if (state.updates) check(true);
    };
    window.addEventListener('online', checkWhenOnline);
    setInterval(checkWhenOnline, 12 * 60 * 60 * 1000);
    checkWhenOnline();
  } catch (e) {
    root.innerHTML = `<div class="empty"><h2>Could not open SJ Books</h2><p>${esc(e.message)}</p></div>`;
  }
})();
