'use strict';

// Use the same modal forms, number formatting, print area and save path as
// invoices and deliveries. Only the main process creates IDs and totals.
const documentsUI = (() => {
  const labels = {
    quotes: 'Quotation',
    salesorders: 'Sales order',
    purchaserequests: 'Purchase request',
    purchaseorders: 'Purchase order',
    goods: 'Goods receipt',
    recurring: 'Recurring invoice',
    recurringbills: 'Recurring bill',
    orders: 'Delivery order',
    invoice: 'Invoice',
    bill: 'Bill',
  };
  const prefix = {
    quotes: 'QT-',
    salesorders: 'SO-',
    purchaserequests: 'PR-',
    purchaseorders: 'PO-',
    goods: 'GR-',
    recurring: 'RI-',
    recurringbills: 'RB-',
    orders: 'DO-',
    invoice: 'INV-',
  };
  const nextKinds = {
    quotes: ['invoice', 'salesorders'],
    salesorders: ['orders', 'invoice'],
    purchaserequests: ['purchaseorders'],
    purchaseorders: ['goods'],
    goods: ['bill'],
    recurring: ['invoice'],
    recurringbills: ['bill'],
  };
  const dueLabels = {
    quotes: 'Valid through',
    salesorders: 'Deliver by',
    purchaserequests: 'Needed by',
    purchaseorders: 'Expected by',
    recurring: 'Last date',
    recurringbills: 'Last date',
  };
  const help = {
    quotes:
      'Share a price with a customer. Once accepted, turn the quotation into a sales order or an invoice.',
    salesorders:
      'Confirm what the customer ordered. Create a delivery slip or invoice the whole order directly.',
    purchaserequests:
      'List what you need and the proposed supplier. Convert the request into a purchase order when approved.',
    purchaseorders: 'Send the order to your supplier. Record a goods receipt when everything arrives.',
    goods: 'Record the full delivery from a supplier. Create a bill when you receive the supplier’s invoice.',
    recurring: 'Review each scheduled invoice before posting. Nothing is sent or posted automatically.',
    recurringbills:
      'Review each scheduled bill and enter its supplier reference before posting. Nothing is paid automatically.',
  };
  const repeat = (kind) => kind === 'recurring' || kind === 'recurringbills';
  const purchasing = (kind) =>
    ['purchaserequests', 'purchaseorders', 'goods', 'recurringbills', 'bill'].includes(kind);
  const partyLabel = (kind) => (purchasing(kind) ? 'Supplier' : 'Customer');
  const docRows = (kind) => book.documents.filter((d) => d.kind === kind);
  const byId = (id) => book.documents.find((d) => d.id === id);
  const newButton = (kind) => primary('docs:new:' + kind, 'New ' + labels[kind].toLowerCase(), 'plus');
  function headAction(kind) {
    return (
      (docRows(kind).length ? btn('export:' + kind, 'Export all CSV', 'download') : '') + newButton(kind)
    );
  }
  function reference(kind) {
    if (kind === 'bill') return '';
    const rows =
      kind === 'orders'
        ? book.orders
        : kind === 'invoice'
          ? book.entries.filter((e) => e.type === 'invoice')
          : docRows(kind);
    return saleReference(prefix[kind], rows);
  }
  function dueDate(date) {
    const d = new Date(date + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + book.controls.settings.terms);
    return d.getUTCFullYear() <= 9999 ? d.toISOString().slice(0, 10) : '';
  }
  function lookup() {
    const byID = new Map(),
      reversed = new Set(R.reversed);
    for (const d of book.documents) byID.set(d.id, { kind: d.kind, value: d });
    for (const o of book.orders) byID.set(o.id, { kind: 'orders', value: o });
    for (const e of book.entries)
      if (e.type === 'invoice' || e.type === 'bill') byID.set(e.id, { kind: e.type, value: e });
    return { byID, reversed };
  }
  function stateOf(d, index) {
    if (d.cancelled) return ['Cancelled', 'muted', 'cancelled'];
    if (d.issued) {
      if (!d.next) return ['Completed', 'done', 'closed'];
      return d.next.date <= today() ? ['Ready to post', 'late', 'ready'] : ['Scheduled', '', 'open'];
    }
    if (d.target) {
      let target = index.byID.get(d.target);
      while (target?.value.target) target = index.byID.get(target.value.target);
      if (target?.value.invoiceId) target = index.byID.get(target.value.invoiceId);
      if (target?.value.cancelled) return [labels[target.kind] + ' cancelled', 'muted', 'closed'];
      if (index.reversed.has(target?.value.id)) return [labels[target.kind] + ' reversed', 'late', 'closed'];
      if (target?.kind === 'invoice' || target?.kind === 'bill') {
        const status =
          R.open[target.value.id] === 0 ? 'Settled' : target.kind === 'invoice' ? 'Invoiced' : 'Billed';
        return [status, 'done', 'closed'];
      }
      return [
        { salesorders: 'Ordered', purchaseorders: 'Ordered', orders: 'Delivery created', goods: 'Received' }[
          target?.kind
        ] || 'Converted',
        'done',
        'closed',
      ];
    }
    if (d.due && d.due < today()) return [d.kind === 'quotes' ? 'Expired' : 'Overdue', 'late', 'open'];
    return ['Open', '', 'open'];
  }
  function badge([label, style]) {
    return `<span class="pill ${style}">${label}</span>`;
  }
  function tableBody(kind) {
    const index = lookup(),
      q = query.toLowerCase().trim();
    const rows = docRows(kind)
      .reverse()
      .map((d) => ({ d, status: stateOf(d, index) }))
      .filter(
        ({ d, status }) =>
          (!filter || filter === status[2]) &&
          (!q ||
            [d.reference, d.party, d.description, d.date, d.address, ...d.items.map((l) => l.description)]
              .join(' ')
              .toLowerCase()
              .includes(q)),
      )
      .sort(({ d: a }, { d: b }) =>
        repeat(kind)
          ? (a.next?.date || 'z').localeCompare(b.next?.date || 'z')
          : b.date.localeCompare(a.date),
      );
    if (!rows.length)
      return q || filter
        ? empty('search', 'No matches', 'Try a different name, number or status.')
        : empty(
            purchasing(kind) ? 'shopping-cart' : 'file-text',
            'Create your first ' + labels[kind].toLowerCase(),
            help[kind],
            newButton(kind),
          );
    const extra = repeat(kind) ? 'Next date' : dueLabels[kind];
    return `<div class="scroll"><table><thead><tr><th>Number</th><th>${partyLabel(kind)}</th><th>${repeat(kind) ? 'Frequency' : 'Date'}</th>${extra ? '<th>' + extra + '</th>' : ''}<th>Status</th><th class="num">Total</th></tr></thead><tbody>${rows
      .slice(0, limit)
      .map(
        ({ d, status }) =>
          `<tr class="clickable" tabindex="0" data-do="docs:detail:${esc(d.id)}"><td><div class="clip">${esc(d.reference)}</div></td><td><div class="clip">${esc(d.party)}</div></td><td>${d.cadence ? esc(d.cadence) : when(d.date)}</td>${extra ? '<td>' + when(d.issued ? d.next?.date : d.due) + '</td>' : ''}<td>${badge(status)}</td><td class="num strong">${number(d.amount)}</td></tr>`,
      )
      .join('')}</tbody></table></div>
      ${rows.length > limit ? '<div class="more">' + btn('docs:more', 'Show more', 'chevron-down') + '</div>' : ''}`;
  }
  function render(kind) {
    const options = [
      ['', 'All statuses'],
      ['open', repeat(kind) ? 'Scheduled' : 'Open'],
      ...(repeat(kind) ? [['ready', 'Ready to post']] : []),
      ['closed', repeat(kind) ? 'Completed' : 'Converted'],
      ['cancelled', 'Cancelled'],
    ];
    return `<section class="card"><div class="listBar"><div class="search">${icon('search', 16)}<input aria-label="Search documents" id="docsSearch" placeholder="Search name, number or item" value="${esc(query)}"></div>
      ${select('docsFilter', options, filter, 'aria-label="Document status"')}<span class="spacer"></span><span class="fine">${esc(book.currency)}</span></div>
      <div id="docsRows">${tableBody(kind)}</div></section>${docRows(kind).length ? info(help[kind]) : ''}`;
  }
  document.addEventListener('input', (e) => {
    if (e.target.id === 'docsSearch') query = e.target.value;
    else if (e.target.name === 'docsFilter') filter = e.target.value;
    else return;
    limit = 60;
    $('#docsRows').innerHTML = tableBody(view);
  });
  function refField(kind) {
    return field(
      kind === 'bill' ? 'Supplier bill number' : labels[kind] + ' number',
      'reference',
      reference(kind),
      'required maxlength="120"',
    );
  }
  function notes(value = '') {
    return `<label>Notes<textarea name="description" rows="2" maxlength="2000" placeholder="Optional notes for this document">${esc(value)}</textarea></label>`;
  }
  function newDoc(kind) {
    const recurring = repeat(kind);
    const schedule = recurring
      ? `<div class="pair"><label>Repeat${select(
          'cadence',
          [
            ['weekly', 'Weekly'],
            ['monthly', 'Monthly'],
            ['quarterly', 'Quarterly'],
            ['yearly', 'Yearly'],
          ],
          'monthly',
        )}</label>
      ${field('Payment terms (days)', 'terms', book.controls.settings.terms, 'required min="0" max="3650" step="1"', 'number')}</div>
      <div class="pair">${field('Category', 'category', purchasing(kind) ? 'General expenses' : 'Sales', 'maxlength="120"')}
      ${field('Last date (optional)', 'due', '', '', 'date')}</div>`
      : '';
    const date = field(recurring ? 'First date' : 'Date', 'date', today(), 'required', 'date');
    const address = field('Address', 'address', '', 'maxlength="2000" placeholder="Optional"');
    const end = field(dueLabels[kind] || 'End date', 'due', kind === 'quotes' ? today(30) : '', '', 'date');
    modal(
      'New ' + labels[kind].toLowerCase(),
      `<div class="pair">${refField(kind)}${date}</div>
      <div class="pair">${field(partyLabel(kind), 'party', '', 'list="partyNames" autofocus required maxlength="200"')}${recurring || !dueLabels[kind] ? address : end}</div>
      ${!recurring && dueLabels[kind] ? address : ''}${schedule}${lineFields()}${notes()}
      ${info(recurring ? help[kind] : kind === 'goods' ? 'Add matching quantities in Stock separately. The bill records the expense.' : 'The ledger changes only when an invoice or bill is posted.')}`,
      'docsCreate',
      btn('close', 'Cancel') + submit(recurring ? 'Save template' : 'Save ' + labels[kind].toLowerCase()),
      true,
    );
    modalData = { kind };
    const form = $('#docsCreate');
    let suggested = '';
    form.elements.party.addEventListener('change', () => {
      const address = form.elements.address;
      if (address.value && address.value !== suggested) return;
      const name = form.elements.party.value.trim().toUpperCase();
      const saved = book.directory.contacts.find((c) => c.name.toUpperCase() === name);
      suggested = (saved?.address || '').replace(/\s*\r?\n\s*/g, ', ');
      address.value = suggested;
    });
    changeTotal();
  }
  function related(id) {
    const parent = book.documents.find((d) => d.target === id || d.issued?.includes(id));
    return parent
      ? `<div>${btn('docs:detail:' + parent.id, 'From ' + labels[parent.kind].toLowerCase() + ' · ' + esc(parent.reference), 'chevron-right', 'link')}</div>`
      : '';
  }
  function destination({ kind, value }) {
    const key =
      kind === 'orders' ? 'order:' : ['invoice', 'bill'].includes(kind) ? 'detail:' : 'docs:detail:';
    return btn(
      key + value.id,
      labels[kind] + ' · ' + esc(value.reference) + ' · ' + when(value.date),
      'chevron-right',
      'link',
    );
  }
  function detailDoc(d) {
    const index = lookup(),
      repeatDoc = !!d.issued;
    const next = d.target && index.byID.get(d.target);
    const end = d.next ? ['Next date', d.next.date] : d.due ? [dueLabels[d.kind], d.due] : null;
    const status = stateOf(d, index);
    const page = `<article id="document">
      <div class="spread docHeading"><div><h2>${esc(book.name)}</h2><p class="multiline">${esc([book.registration, book.address, book.email].filter(Boolean).join('\n'))}</p></div>
      <div class="right"><h2>${labels[d.kind]}</h2>${esc(d.reference)}<p>${when(d.date)}</p>${badge(status)}</div></div>
      <div class="spread address"><div><small>${partyLabel(d.kind)}</small><h3>${esc(d.party)}</h3><p class="multiline">${esc(d.address)}</p></div>
      ${end ? '<div class="right"><small>' + end[0] + '</small><b>' + when(end[1]) + '</b></div>' : ''}</div>
      <table><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Total</th></tr></thead><tbody>
      ${d.items.map((l) => `<tr><td>${esc(l.description)}</td><td class="num">${l.qty}</td><td class="num">${number(l.price)}</td><td class="num">${number(l.qty * l.price)}</td></tr>`).join('')}</tbody></table>
      <div class="docTotal"><div class="spread strong">Total ${money(d.amount)}</div></div>
      ${repeatDoc ? `<p>Repeats ${esc(d.cadence)}${d.due ? ' through ' + when(d.due) : ''} · Due in ${d.terms} days · ${esc(d.category)}</p>` : ''}
      ${d.description ? '<p class="multiline">' + esc(d.description) + '</p>' : ''}
      ${d.kind === 'goods' ? '<div class="signatureLine">Received by ____________________ &nbsp; Date ______________</div>' : ''}
      ${book.controls.settings.footer ? '<p class="multiline">' + esc(book.controls.settings.footer) + '</p>' : ''}</article>`;
    const active = !next && !d.cancelled && (!repeatDoc || d.next);
    let helpText = '';
    const eligible = !repeatDoc || (d.next && d.next.date <= today());
    const targets =
      active && eligible
        ? nextKinds[d.kind].filter(
            (k) =>
              (k !== 'invoice' || book.features.invoices) && (k !== 'orders' || book.features.deliveries),
          )
        : [];
    if (active && !eligible)
      helpText = info('Return on ' + when(d.next.date) + ' to review and post the next entry.');
    else if (active && !targets.length) helpText = info('Enable Invoices in Settings to continue.');
    else if (active && d.kind === 'quotes' && d.due && d.due < today())
      helpText = info('This quotation expired. Convert only if accepted within the validity period.');
    const actions = targets
      .map((kind, i) =>
        btn(
          'docs:convert:' + d.id + ':' + kind,
          'Create ' + labels[kind].toLowerCase(),
          '',
          i === targets.length - 1 ? 'primary' : '',
        ),
      )
      .join('');
    const history = d.issued?.length
      ? '<h4>Posted entries</h4><div class="preview">' +
        [...d.issued]
          .reverse()
          .map(
            (id) =>
              `<div>${destination(index.byID.get(id))}${index.reversed.has(id) ? '<span class="pill muted">Reversed</span>' : ''}</div>`,
          )
          .join('') +
        '</div>'
      : '';
    modal(
      labels[d.kind],
      page + related(d.id) + (next ? '<div>' + destination(next) + '</div>' : '') + history + helpText,
      '',
      (active
        ? btn('docs:cancel:' + d.id, repeatDoc ? 'Stop schedule' : 'Cancel document', '', 'link danger')
        : '') +
        '<span class="spacer"></span>' +
        btn('pdf:' + d.id, 'Save PDF', 'download') +
        actions,
      true,
    );
  }
  function convert(d, kind) {
    const posting = kind === 'invoice' || kind === 'bill';
    const start = d.date > today() ? d.date : today();
    const recurring = !!d.issued;
    const title = labels[kind].toLowerCase();
    const terms = recurring
      ? `<p>Scheduled for <b>${when(d.next.date)}</b> · Due ${when(d.next.due)} · ${esc(d.category)}</p>`
      : `<div class="pair">${field('Date', 'date', start, 'required min="' + d.date + '"' + (d.kind === 'quotes' && d.due ? ' max="' + d.due + '"' : ''), 'date')}
      ${
        posting
          ? field('Due date', 'due', dueDate(start), '', 'date')
          : dueLabels[kind]
            ? field(
                dueLabels[kind],
                'due',
                d.kind === 'purchaserequests' && d.due >= start ? d.due : '',
                '',
                'date',
              )
            : ''
      }</div>`;
    modal(
      'Create ' + title,
      `<div class="summary"><div><b>${esc(d.party)}</b><p>${esc(d.reference)} · ${when(d.date)}</p></div>${money(d.amount)}</div>
      ${refField(kind)}${terms}
      ${
        posting
          ? recurring
            ? ''
            : field('Category', 'category', kind === 'bill' ? 'General expenses' : 'Sales', 'maxlength="120"')
          : field(kind === 'orders' ? 'Deliver to' : 'Address', 'address', d.address, 'maxlength="2000"') +
            notes(d.description)
      }
      ${info(
        posting
          ? 'This posts the full amount once. Record the payment separately on the ' + title + '.'
          : 'Copies all items and links the new ' + title + '. The ledger stays unchanged.',
      )}`,
      'docsConvert',
      btn('docs:detail:' + d.id, 'Back') + submit('Save ' + title),
    );
    modalData = { docId: d.id, kind, ...(recurring ? { date: d.next.date } : {}) };
    if (posting && !recurring) {
      const fields = $('#docsConvert').elements;
      let automatic = true;
      fields.due.addEventListener('input', () => {
        automatic = false;
      });
      fields.date.addEventListener('change', () => {
        if (automatic && fields.date.value) fields.due.value = dueDate(fields.date.value);
      });
    }
  }
  function action(op, id, kind) {
    if (op === 'new') return newDoc(id);
    if (op === 'more') {
      limit += 100;
      $('#docsRows').innerHTML = tableBody(view);
      return;
    }
    const d = byId(id);
    if (!d) throw Error('Document not found.');
    if (op === 'detail') return detailDoc(d);
    if (op === 'convert') return convert(d, kind);
    if (op === 'cancel') {
      const label = d.issued ? 'Stop schedule' : 'Cancel document';
      modal(
        label + '?',
        `<p>${esc(d.reference)} for ${esc(d.party)} will remain in your history. ${d.issued ? 'Past entries will stay posted. No further entries can be created from this schedule.' : 'You cannot convert it after cancellation.'}</p>`,
        'docsCancel',
        btn('docs:detail:' + id, 'Back') + submit(label),
      );
      modalData = { docId: id, kind: d.kind, reference: d.reference };
    }
  }
  async function form(f, data) {
    const { line, qty, price, ...fields } = data;
    const context = modalData;
    if (f.id === 'docsCancel') {
      await saveModule('documents', { action: 'cancel', ...context });
      toast('Cancelled. The record stays in your history.');
      return;
    }
    const create = f.id === 'docsCreate';
    await saveModule('documents', {
      ...fields,
      ...context,
      action: create ? 'create' : 'convert',
      ...(create ? { items: formItems() } : {}),
    });
    if (context.kind === 'orders') return orderDetail(book.orders.at(-1));
    if (context.kind === 'invoice' || context.kind === 'bill') return detail(book.entries.at(-1));
    detailDoc(book.documents.at(-1));
  }
  return { render, headAction, action, form, related };
})();
