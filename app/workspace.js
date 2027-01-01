'use strict';
const workspace = (() => {
  const routes = [
    ['quotes', 'Quotations', 'file-text'],
    ['salesorders', 'Sales orders', 'clipboard-list'],
    ['recurring', 'Repeating invoices', 'repeat-2'],
    ['purchaserequests', 'Purchase requests', 'file-plus-2'],
    ['purchaseorders', 'Purchase orders', 'file-text'],
    ['goods', 'Goods received', 'package-check'],
    ['recurringbills', 'Repeating bills', 'calendar-days'],
    ['contacts', 'Contacts', 'users'],
    ['stock', 'Stock', 'package'],
    ['moves', 'Stock movements', 'arrow-right-left'],
    ['bank', 'Bank', 'landmark'],
    ['budgets', 'Budgets', 'chart-column'],
    ['assets', 'Fixed assets', 'building-2'],
    ['ageing', 'Collect', 'receipt-text'],
    ['accounts', 'Chart of accounts', 'book-open'],
    ['numbers', 'Numbers', 'trending-up'],
    ['moretools', 'More', 'ellipsis'],
    ['accountant', 'Accountant', 'shield'],
    ['adjustments', 'Credit & debit notes', 'receipt-text'],
    ['returns', 'Refunds', 'undo-2'],
    ['contra', 'Contra', 'scale'],
    ['journal', 'Journal entries', 'notebook-pen'],
    ['audit', 'Audit trail', 'history'],
    ['closebooks', 'Month end & lock', 'lock-keyhole'],
    ['notes', 'Accountant notes', 'notebook-tabs'],
    ['inbox', 'Bills inbox & attachments', 'paperclip'],
    ['preferences', 'Print & numbering', 'printer'],
    ['einvoice', 'e-Invoice readiness', 'file-check-2'],
    ['mail', 'Email drafts', 'mail'],
    ['team', 'Team directory', 'users'],
    ['registers', 'Business registers', 'library-big'],
    ['transfers', 'Transfers & cheques', 'arrow-right-left'],
    ['pack', 'Auditor pack', 'archive'],
    ['receipts', 'Receipts & payments', 'hand-coins'],
  ];
  const docs = routes.slice(0, 7).map((x) => x[0]),
    dir = ['contacts', 'stock', 'moves'],
    fin = ['bank', 'budgets', 'assets', 'ageing', 'accounts'];
  const baskets = {
    Orders: ['quotes', 'salesorders', 'orders', 'invoice', 'cashier', 'adjustments', 'recurring'],
    'Stock & contacts': ['stock', 'moves', 'contacts'],
    Collect: ['ageing', 'receipts', 'returns', 'contra', 'mail'],
    'Bills to pay': ['inbox', 'bill', 'purchaserequests', 'purchaseorders', 'goods', 'recurringbills'],
    'Bank & numbers': ['bank', 'transfers', 'entries', 'numbers', 'reports'],
    Accountant: [
      'accountant',
      'journal',
      'accounts',
      'assets',
      'budgets',
      'closebooks',
      'notes',
      'audit',
      'pack',
    ],
    'Business & tools': [
      'settings',
      'team',
      'preferences',
      'registers',
      'einvoice',
      'data',
      'assistant',
      'learn',
    ],
  };
  const lookup = (k) => nav.find((n) => n[0] === k);
  const options = () => book.controls.settings;
  const todayMoney = (v) => (book.currency === 'MYR' ? 'RM' : esc(book.currency)) + ' ' + number(v);
  let tab = 'all';
  function reset() {
    tab = 'all';
  }
  function side() {
    const f = book.features,
      t = options();
    const main = [
      [
        'Workspace',
        [
          'home',
          f.cashier && 'cashier',
          (t.quotes || f.deliveries || f.invoices) && 'sales',
          t.stock && 'stock',
          'contacts',
        ],
      ],
      ['Finance', ['ageing', 'bill', 'bank', 'numbers', 'reports']],
      ['Manage', ['accountant', 'moretools']],
      [
        'Shortcuts',
        [
          t.quotes && 'quotes',
          t.quotes && 'salesorders',
          f.deliveries && 'orders',
          f.invoices && 'invoice',
          t.purchases && 'purchaseorders',
          t.repeat && 'recurring',
          'entries',
          'data',
          'assistant',
          'learn',
          'settings',
        ],
      ],
    ];
    return main
      .map(
        ([name, group]) =>
          `<h6>${name}</h6>${group
            .filter(Boolean)
            .map((k) => {
              if (k === 'sales')
                return btn(
                  'desk:sales',
                  'Orders',
                  'file-text',
                  ['quotes', 'salesorders', 'orders', 'invoice'].includes(view) ? 'active' : '',
                );
              const [, name, i] = lookup(k);
              return btn('nav:' + k, k === 'bill' ? 'Bills to pay' : name, i, view === k ? 'active' : '');
            })
            .join('')}`,
      )
      .join('');
  }
  function switchLinks(keys) {
    return `<div class="subLinks">${keys.map((k) => btn('nav:' + k, lookup(k)[1], '', view === k ? 'chosen' : '')).join('')}</div>`;
  }
  function shell(item, note, actions, content) {
    const f = book.features,
      t = options(),
      sales = [
        'quotes',
        'salesorders',
        f.deliveries && 'orders',
        f.invoices && 'invoice',
        f.cashier && 'cashier',
        'adjustments',
        'recurring',
      ].filter(Boolean);
    const group = [
      sales,
      baskets['Bills to pay'],
      ['accountant', 'accounts', 'journal', 'closebooks', 'audit', 'notes', 'pack'],
      ['bank', 'transfers', 'receipts'],
      ['ageing', 'returns', 'contra'],
    ].find((ks) => ks.includes(view));
    const dataList = (id, list) =>
      `<datalist id="${id}">${list.map((name) => `<option value="${esc(name)}"></option>`).join('')}</datalist>`;
    const initial = book.name
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
    return `<div class="layout"><aside><div class="brand"><img src="mark.svg" alt="">SJ Books <span>Desktop</span></div><nav>${side()}</nav><div class="spacer"></div>
 ${state.demo ? `<div class="practice"><b>${icon('graduation-cap')} Practice mode</b>${btn('leave', 'Use my own books', 'arrow-right', 'link')}</div>` : ''}
 <div class="asideEnd">${icon('hard-drive', 14)} Preview <span>v${esc(version)}</span></div></aside>
 <div class="stage"><div class="mast">
 ${btn('switcher', `<span class="cut">${esc(book.name)}</span>`, 'building-2', 'companySwitch')}
 <div class="globalSearch">${icon('search', 17)}<input type="search" id="finder" autocomplete="off" aria-label="Search all tools and records" placeholder="Search contacts, items, invoices…"><div id="results" hidden></div></div>
 <span class="spacer"></span>
 ${state.demo ? btn('leave', 'Practice', '', 'practiceBadge') : ''}
 ${btn('desk:theme', '', document.documentElement.classList.contains('night') ? 'sun' : 'moon', 'iconbtn', 'aria-label="Toggle light or dark appearance" title="Appearance"')}
 ${btn('nav:assistant', '', 'sparkles', 'iconbtn', 'aria-label="Assistant" title="Assistant"')}
 ${btn('nav:settings', `<span class="avatar">${esc(initial)}</span><span class="cut">${esc(t.nature || book.name)}</span>`, '', 'profileLink', 'title="Business settings"')}
 </div>
 <main><div class="container"><header><div><h1>${item[1]}</h1><p>${note || esc(t.nature || businessNatures.list.find((r) => r[0] === book.businessType)?.[1] || book.name) + ' · ' + esc(book.currency)}</p></div><div class="actions">${actions}</div></header>
 <div id="update"></div>${group ? switchLinks(group) : ''}
 <div id="content">${content}</div>${dataList('partyNames', directoryUI.parties())}${dataList('stockNames', directoryUI.items())}</div></main></div></div>`;
  }
  function headAction(k) {
    if (docs.includes(k)) return documentsUI.headAction(k);
    if (fin.includes(k)) return financeUI.headAction(k);
    if (k === 'mail') return mailUI.headAction(k);
    if (['accountant', 'pack'].includes(k)) return reviewUI.headAction(k);
    if (['registers', 'einvoice'].includes(k)) return catalogUI.headAction(k);
    if (k === 'numbers') return primary('choose', 'Add transaction', 'plus');
    if (dir.includes(k)) {
      const [action, label] = {
        contacts: ['contact', 'New contact'],
        stock: ['item', 'New item'],
        moves: ['move', 'Record movement'],
      }[k];
      return primary('dir:' + action, label, 'plus');
    }
    return k === 'moretools' ? btn('nav:settings', 'Settings', 'settings') : officeUI.headAction(k);
  }
  function body(k) {
    if (docs.includes(k)) return documentsUI.render(k);
    if (dir.includes(k)) return directoryUI.render(k);
    if (fin.includes(k)) return financeUI.render(k);
    if (k === 'mail') return mailUI.render(k);
    if (['accountant', 'pack'].includes(k)) return reviewUI.render(k);
    if (['registers', 'einvoice'].includes(k)) return catalogUI.render(k);
    if (k === 'moretools')
      return `<div class="toolShelf">${Object.entries(baskets)
        .map(
          ([group, keys]) =>
            `<section class="card"><h3>${group}</h3>${keys
              .map((key) => {
                const [, label, i] = lookup(key);
                return btn('nav:' + key, label, i, 'shelfLink');
              })
              .join('')}</section>`,
        )
        .join('')}</div>`;
    return officeUI.render(k);
  }
  function homeAction() {
    const f = book.features,
      t = options();
    return (
      btn('choose', 'Add transaction', 'plus', 'desktopAdd') +
      (f.cashier
        ? primary('cashSale', 'Cash sale', 'shopping-cart')
        : t.quotes
          ? primary('docs:new:salesorders', 'New order', 'plus')
          : f.deliveries
            ? primary('newOrder', 'New delivery', 'plus')
            : f.invoices
              ? primary('add:invoice', 'New invoice', 'plus')
              : '')
    );
  }
  function action(op, id) {
    if (op === 'theme') {
      const dark = document.documentElement.classList.toggle('night');
      localStorage.setItem('sj-theme', dark ? 'dark' : 'light');
      $('.mast [data-do="desk:theme"]').innerHTML = icon(dark ? 'sun' : 'moon');
    }
    if (op === 'sales') go(options().quotes ? 'quotes' : book.features.deliveries ? 'orders' : 'invoice');
    if (op === 'tab') {
      tab = id;
      $('#content').innerHTML = todayPage();
    }
    if (op === 'overdue') {
      go('invoice');
      filter = 'overdue';
      render();
    }
    if (op === 'billdue') {
      go('bill');
      filter = 'unpaid';
      render();
    }
  }
  function cashCard() {
    const dates = Array.from({ length: 14 }, (_, i) => today(i - 13));
    let start = 0;
    const totals = new Map(dates.map((d) => [d, 0]));
    for (const l of R.lines)
      if (l.account === 'Cash & bank') {
        const delta = l.debit - l.credit;
        if (l.date < dates[0]) start += delta;
        else if (totals.has(l.date)) totals.set(l.date, totals.get(l.date) + delta);
      }
    const values = dates.map((d) => (start += totals.get(d)));
    const low = Math.min(...values),
      high = Math.max(...values);
    const points = values
      .map(
        (v, i) =>
          `${((i * 300) / 13).toFixed(1)},${low === high ? 40 : 70 - 60 * ((v - low) / (high - low))}`,
      )
      .join(' ');
    return `<section class="card moneyPanel"><button class="cashTrend" data-do="nav:bank"><div class="spread">Cash & bank ${icon('chevron-right', 15)}</div>
 <strong>${todayMoney(values.at(-1))}</strong>
 <svg viewBox="0 0 300 82" preserveAspectRatio="none" aria-label="Cash over the last 14 days"><defs><linearGradient id="sparkFill" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="#fff" stop-opacity=".36"/><stop offset="100%" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><path d="M0 10H300M0 40H300M0 70H300" stroke="#ffffff45" stroke-dasharray="3 4"/><polygon points="0,82 ${points} 300,82" fill="url(#sparkFill)"/><polyline points="${points}" stroke="white" stroke-width="2.5" fill="none"/></svg>
 <div class="spread">${[0, 6, 13].map((i) => `<span>${when(dates[i], true)}</span>`).join('')}</div></button>
 <div class="miniLine">Receivables<b>${todayMoney(R.receivable)}</b></div>
 <div class="miniLine">Payables<b>${todayMoney(R.payable)}</b></div>
 <div class="miniLine">${btn('nav:accounts', 'Accounts', 'chevron-right', 'link')}${btn('nav:bank', 'Reconcile', '', 'link')}</div></section>`;
  }
  function todayPage() {
    const f = book.features,
      opt = options(),
      now = today();
    const orders = book.documents.filter((d) => d.kind === 'salesorders' && !d.cancelled && !d.target);
    const pending = book.orders.filter((o) => !o.cancelled && !o.invoiceId);
    const quotes = book.documents.filter((d) => d.kind === 'quotes' && !d.cancelled && !d.target);
    const invoices = book.entries.filter((e) => e.type === 'invoice' && R.open[e.id] > 0);
    const late = invoices.filter(overdue);
    const bills = book.entries.filter((e) => e.type === 'bill' && R.open[e.id] > 0);
    const due = bills.filter((e) => e.due && e.due >= now && e.due <= today(6));
    const amount = (rows) => rows.reduce((n, r) => n + (R.open[r.id] ?? r.amount), 0);
    const jobs = (rows, group, action, verb) =>
      rows.map((d) => ({ ...d, group, action: action + d.id, verb }));
    const cashIds = new Set(book.sales.map((s) => s.entryId));
    const cash = sorted().filter((e) => cashIds.has(e.id) && !R.reversed.includes(e.id) && e.date === now);
    const dispatch = f.deliveries || pending.length > 0;
    const lateBills = amount(bills.filter(overdue));
    function card(action, label, i, cl, value, extra, lower = '') {
      return `<button class="card dayCard" data-do="${action}"><div class="cardName"><span class="dayIcon ${cl}">${icon(i, 17)}</span>${label}<span class="spacer"></span>${icon('arrow-up-right', 15)}</div><strong>${value}</strong><span>${extra}</span>${lower ? `<b class="red">${lower}</b>` : ''}</button>`;
    }
    const live = [
      ...jobs(orders, dispatch ? 'To deliver' : 'To bill', 'docs:detail:', dispatch ? 'Deliver' : 'Invoice'),
      ...jobs(pending, 'To bill', 'order:', 'Invoice'),
      ...jobs(quotes, 'Quote', 'docs:detail:', 'Review'),
    ];
    const customers = new Set(late.map((r) => r.party)).size;
    const tasks =
      live.length || dispatch || opt.quotes
        ? live
        : f.cashier
          ? jobs(cash, 'Cash sales', 'detail:', 'Receipt')
          : jobs(invoices, 'To collect', 'detail:', 'View');
    const groups = [...new Set(tasks.map((e) => e.group))];
    const visible = tasks
      .filter((r) => tab === 'all' || r.group === tab)
      .sort((a, b) => (a.due || a.date).localeCompare(b.due || b.date));
    const deliver = card(
      'nav:salesorders',
      dispatch ? 'To deliver' : 'Sales orders',
      'package',
      'lilac',
      orders.length + (orders.length === 1 ? ' order' : ' orders'),
      todayMoney(amount(orders)),
    );
    const sales = card(
      'nav:cashier',
      'Cash today',
      'shopping-cart',
      'lilac',
      todayMoney(amount(cash)),
      cash.length + ' receipts',
    );
    const unbilled = card(
      'nav:orders',
      'To bill',
      'file-text',
      'sky',
      pending.length + (pending.length === 1 ? ' job' : ' jobs'),
      todayMoney(amount(pending)),
    );
    const collect = card(
      'nav:ageing',
      'To collect',
      'receipt-text',
      'sky',
      todayMoney(amount(invoices)),
      invoices.length + ' open invoices',
    );
    const primaryCards = dispatch
      ? deliver + unbilled
      : (f.cashier
          ? sales
          : opt.quotes
            ? deliver
            : card(
                'nav:entries',
                'Transactions',
                'arrow-left-right',
                'lilac',
                String(book.entries.length),
                'All dates',
              )) + collect;
    const firstName =
      tasks === live ? 'Jobs in progress' : f.cashier ? 'Today’s cash sales' : 'Outstanding invoices';
    const activity = book.controls.audit.filter((r) => localDate(new Date(r.at)) === now).reverse();
    const soon = book.documents.filter((d) => !d.cancelled && d.next?.date <= now);
    return `<div class="metrics todayMetrics">${primaryCards}
 ${card('desk:overdue', 'Overdue', 'calendar-days', 'coral', todayMoney(amount(late)), customers + (customers === 1 ? ' customer' : ' customers'))}
 ${card('desk:billdue', 'Bills · 7 days', 'wallet', 'gold', todayMoney(amount(due)), 'By ' + when(today(6), true), lateBills ? todayMoney(lateBills) + ' late' : '')}</div>
 <div class="todayCols"><div><section class="card jobList">
 <div class="spread jobsHead"><h3>${firstName}</h3>${groups.length > 1 ? `<div class="jobTabs">${['all', ...groups].map((k) => btn('desk:tab:' + k, (k === 'all' ? 'All' : k) + ' ' + tasks.filter((r) => k === 'all' || k === r.group).length, '', tab === k ? 'active' : '')).join('')}</div>` : btn('nav:moretools', 'All tools', 'chevron-right', 'link')}</div>
 ${
   visible.length
     ? `<div class="scroll"><table><thead><tr><th>Customer & job</th><th>Status</th><th class="num">Amount</th><th class="num">Action</th></tr></thead><tbody>${visible
         .slice(0, 60)
         .map((r, i) => {
           const isLate = r.due && r.due < now;
           const status = isLate ? 'Late · ' + when(r.due, true) : r.group;
           return `<tr><td><div class="jobInfo"><span class="dayIcon ${['gold', 'sky', 'lilac', 'coral'][i % 4]}">${esc(
             (r.party || 'Walk in')
               .split(/\s+/)
               .slice(0, 2)
               .map((w) => w[0])
               .join('')
               .toUpperCase(),
           )}</span><span class="cut"><b>${esc(r.party || 'Walk-in')}</b><small>${esc([r.reference, r.items?.[0]?.description || r.description].filter(Boolean).join(' · '))}</small></span></div></td>
 <td><span class="pill ${isLate ? 'late' : ''}">${esc(status)}</span></td><td class="num strong">${number(R.open[r.id] ?? r.amount)}</td><td class="num">${btn(r.action, r.verb, '', 'jobAction')}</td></tr>`;
         })
         .join('')}</tbody></table></div>`
     : empty(
         'clipboard-check',
         'You’re up to date',
         'Use the tools below to start work or try a lesson.',
         btn('nav:learn', 'Tutorials', 'book-open'),
       )
 }
 ${visible.length > 60 ? `<p class="fine inset">First 60 shown. Use More to open each full list.</p>` : ''}</section>
 <section class="card quickLinks"><h3>Quick actions</h3><div class="actions">
 ${f.cashier ? btn('cashSale', 'Cash sale', 'shopping-cart') : ''}${f.invoices ? btn('add:invoice', 'New invoice', 'file-text') : ''}${f.deliveries ? btn('newOrder', 'Delivery order', 'truck') : ''}${opt.quotes ? btn('docs:new:quotes', 'New quote', 'clipboard-list') : ''}${opt.purchases ? btn('docs:new:purchaseorders', 'Purchase order', 'package-check') : ''}${opt.stock ? btn('dir:move', 'Move stock', 'package') : ''}${btn('add:expense', 'Expense', 'arrow-up-right')}${btn('add:bill', 'New bill', 'receipt-text')}</div></section>
 ${soon.length ? `<section class="card quickLinks"><h3>Ready to repeat</h3>${soon.map((d) => btn('docs:detail:' + d.id, esc(d.reference) + ' · ' + when(d.next.date), 'calendar', 'link')).join('')}</section>` : ''}</div>
 <div>${cashCard()}<section class="card doneCard"><div class="spread jobsHead"><h3>Done today</h3>${btn('nav:audit', 'View all', 'arrow-right', 'link')}</div>
 ${
   activity.length
     ? activity
         .slice(0, 5)
         .map(
           (a) =>
             `<div class="miniLine"><span>${new Date(a.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span><b>${esc(a.event)}</b></div>`,
         )
         .join('')
     : `<p class="inset fine">Saved changes will appear here.</p>`
 }</section></div></div>`;
  }
  function search(q) {
    const match = (...a) => a.join(' ').toLowerCase().includes(q);
    const routes = nav
      .filter(([, name]) => match(name))
      .map(([key, name]) => ({ label: name, action: 'nav:' + key }));
    const contacts = directoryUI.search(q);
    const records = [
      [book.entries, 'detail:'],
      [book.documents, 'docs:detail:'],
      [book.orders, 'order:'],
    ].flatMap(([list, action]) =>
      list
        .filter((e) =>
          match(e.reference, e.party, e.description, ...(e.items || []).map((i) => i.description)),
        )
        .reverse()
        .slice(0, 8)
        .map((e) => ({
          action: action + e.id,
          label: [e.reference || nouns[e.type], e.party, when(e.date, true)].filter(Boolean).join(' · '),
        })),
    );
    const hits = [...routes.slice(0, 5), ...contacts.slice(0, 6), ...records];
    return hits.length
      ? hits
          .slice(0, 18)
          .map(({ label, action }) => btn(action, esc(label), 'chevron-right', 'shelfLink'))
          .join('')
      : '<p class="inset">No matches in this business.</p>';
  }
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'finder') return;
    const q = e.target.value.toLowerCase().trim();
    $('#results').hidden = !q;
    $('#results').innerHTML = q ? search(q) : '';
  });
  document.addEventListener('click', (e) => {
    if ($('#results') && e.target.id !== 'finder') $('#results').hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (!$('#finder') || dialog.open) return;
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      $('#finder').focus();
      $('#finder').select();
    }
    if (e.key === 'Escape') $('#results').hidden = true;
    if (e.target.id === 'finder' && e.key === 'Enter' && !$('#results').hidden) $('#results button')?.click();
  });
  document.documentElement.classList.toggle('night', localStorage.getItem('sj-theme') === 'dark');

  return { routes, reset, shell, headAction, body, homeAction, todayPage, action };
})();
