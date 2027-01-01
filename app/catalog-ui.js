'use strict';

const catalogUI = (() => {
  const C = catalogTools;
  const catalog = () => book.catalog || { enabled: false, records: [], links: [] };
  const visible = (kind) => catalog().records.filter((r) => !r.archived && (!kind || kind === r.kind));
  const tagsFor = (id) => catalog().links.find((l) => l.entryId === id)?.tags || {};
  const refs = (id) => catalog().links.filter((l) => Object.values(l.tags).includes(id));
  const find = (id) => catalog().records.find((r) => r.id === id);
  const doc = (id) => C.documents(book).find((e) => e.id === id);
  const title = (e) =>
    [e.reference || nouns[e.type] || 'Entry', e.party, when(e.date)].filter(Boolean).join(' · ');
  const detailOf = (r) =>
    r.kind === 'currency'
      ? '1 ' + r.label + ' = ' + r.rate + ' ' + book.currency + ' · ' + when(r.date)
      : r.kind === 'tax'
        ? r.rate + '%'
        : r.kind === 'term'
          ? r.days + ' days'
          : '';
  const option = (r) =>
    [r.label, detailOf(r), r.archived ? 'Archived' : ''].filter(Boolean).join(' · ');
  const hint =
    'Tags describe a document. They do not change posted totals, tax, currency or due dates.';
  const readinessHint =
    'Local review only. These optional checks do not establish tax compliance. Nothing is sent or filed.';
  const noEntries = () =>
    empty(
      'library-big',
      'Organize your records',
      'Add a project, agent, area, activity, payment term, tax code or exchange rate. Then tag your documents.',
      primary('cat:new', 'New register entry', 'plus'),
    );
  const filterList = (value, choices, caption) =>
    select(value, [['', caption], ...choices], '', 'aria-label="' + caption + '"');
  const emptyTags = () => '<p>No active tags yet. Add a register entry first.</p>';
  const daysField = (name, caption, n) =>
    field(caption, name, n, 'min="0" max="3650" step="1" required', 'number');
  const rateField = (label, r) =>
    field(label, 'rate', r, 'required maxlength="32" inputmode="decimal" placeholder="0.00"');
  function headAction(view) {
    if (view === 'einvoice')
      return catalog().enabled ? btn('cat:toggle', 'Turn off checklist', 'settings') : '';
    return (
      btn('cat:defaults', 'Defaults', 'settings') + primary('cat:new', 'New register entry', 'plus')
    );
  }
  function related(e) {
    const id = typeof e === 'string' ? e : e.id;
    const tags = Object.values(tagsFor(id)).map(find);
    return `<div class="spread" style="margin:12px 0;flex-wrap:wrap"><div class="actions" style="flex-wrap:wrap">
      ${tags.length ? tags.map((r) => `<span class="pill" style="white-space:normal;overflow-wrap:anywhere">${C.labels[r.kind]} · ${esc(r.label)}</span>`).join('') : '<small>No document tags</small>'}</div>
      ${btn('cat:tags:' + id, tags.length ? 'Edit tags' : 'Add tags', 'pencil', 'link')}</div>`;
  }
  function defaults() {
    const s = book.controls.settings;
    modal(
      'Business defaults',
      field(
        'Business activity',
        'nature',
        s.nature,
        'maxlength="160" autofocus placeholder="Example · Furniture retail"',
      ) +
        daysField('terms', 'Default payment term in days', s.terms) +
        info('New invoices and bills use this payment term. Existing documents keep their due dates.'),
      'catDefaults',
      btn('close', 'Cancel') + submit('Save defaults'),
    );
  }
  function details(kind, r = {}) {
    if (kind === 'term') return daysField('days', 'Number of days', r.days ?? 30);
    if (kind === 'tax')
      return rateField('Rate (%)', r.rate) + info('For reference only. Your amounts stay as entered.');
    if (kind === 'currency')
      return `<div class="pair">${rateField('Base ' + esc(book.currency) + ' per foreign unit', r.rate)}${field('Rate date', 'date', r.date || today(), 'required', 'date')}</div>${info('Use your own rate. Add a separate record for each date.')}`;
    return '';
  }
  function recordForm(r, kind = r?.kind || 'activity') {
    modal(
      r ? 'Edit ' + C.labels[kind].toLowerCase() : 'New register entry',
      `<label>Type${select('kind', Object.entries(C.labels), kind, r ? 'disabled' : '')}</label>
      <label><span id="catLabel">${kind === 'currency' ? 'Currency code (e.g. USD)' : 'Name or code'}</span><input autofocus required maxlength="120" name="label" value="${esc(r?.label)}"></label>
      <div id="catValues">${details(kind, r || {})}</div>
      <label>Internal notes<textarea name="detail" maxlength="500" rows="2">${esc(r?.detail)}</textarea></label>`,
      'catRecord',
      btn('close', 'Cancel') + submit('Save entry'),
    );
    modalData = { recordId: r?.id };
  }
  function showRecord(r) {
    const matches = new Set(refs(r.id).map((l) => l.entryId));
    const linked = C.documents(book).filter((e) => matches.has(e.id));
    modal(
      C.labels[r.kind],
      `<h2 style="overflow-wrap:anywhere">${esc(r.label)}</h2><p>${esc(detailOf(r))}</p><p class="multiline">${esc(r.detail)}</p>
      ${r.archived ? info('Archived. Existing document tags are preserved.') : ''}
      <h4 style="margin-top:18px">Tagged documents · ${linked.length}</h4>
      ${linked.length ? linked.map((e) => `<p>${btn('cat:tags:' + e.id, esc(title(e)), 'file-text', 'link', 'style="white-space:normal;overflow-wrap:anywhere"')}</p>`).join('') + info('To keep existing tags accurate, archive this record before adding a replacement.') : '<p>No documents use this entry yet.</p>'}`,
      '',
      btn('cat:archive:' + r.id, r.archived ? 'Restore' : 'Archive', '', 'link') +
        '<span class="spacer"></span>' +
        (r.kind === 'currency' && !r.archived
          ? btn('cat:convert:' + r.id, 'Convert', 'arrow-right-left')
          : '') +
        (!linked.length ? primary('cat:edit:' + r.id, 'Edit', 'pencil') : btn('close', 'Close')),
    );
  }
  function recordRows(filter = '', query = '') {
    const uses = new Map();
    for (const l of catalog().links)
      for (const id of Object.values(l.tags)) uses.set(id, (uses.get(id) || 0) + 1);
    const rows = catalog().records.filter(
      (r) =>
        (filter === 'archived' ? r.archived : !r.archived && (!filter || r.kind === filter)) &&
        [C.labels[r.kind], r.label, r.detail, detailOf(r)].join(' ').toLowerCase().includes(query),
    );
    if (!rows.length) return empty('search', 'No matching entries', 'Change your filter or search.');
    return `<div class="scroll"><table><thead><tr><th>Name or code</th><th>Type</th><th>Details</th><th class="num">Documents</th></tr></thead>
      <tbody>${rows
        .slice(0, limit)
        .map(
          (r) => `<tr class="clickable" tabindex="0" data-do="cat:show:${esc(r.id)}">
        <td><div class="clip">${esc(r.label)}<small>${esc(r.detail)}</small></div></td>
        <td>${C.labels[r.kind]}</td><td>${esc(detailOf(r) || '—')}</td><td class="num">${uses.get(r.id) || 0} ${icon('chevron-right', 15)}</td></tr>`,
        )
        .join('')}</tbody></table></div>
      ${rows.length > limit ? btn('cat:more', 'Show more', 'chevron-down') : ''}`;
  }
  function refresh() {
    const q = $('#catQuery');
    if (q)
      $('#catList').innerHTML = recordRows($('[name=catFilter]').value, q.value.trim().toLowerCase());
  }
  function registers() {
    const s = book.controls.settings;
    return `<section class="card report" style="margin-bottom:18px">
      <div class="spread" style="flex-wrap:wrap"><div><h3>${esc(s.nature || 'Business defaults')}</h3><p>${esc(book.currency)} base currency · ${s.terms} days to pay</p></div>
      <div class="actions">${btn('cat:convert', visible('currency').length ? 'Convert amount' : 'Add exchange rate', 'arrow-right-left')}${btn('nav:einvoice', 'e-Invoice checklist', 'clipboard-list')}</div></div>
      ${info(hint)}</section>
      <section class="card">${
        catalog().records.length
          ? `<div class="listBar" style="flex-wrap:wrap"><div class="search">${icon('search', 16)}<input type="search" id="catQuery" placeholder="Search registers" aria-label="Search registers"></div>
        ${filterList('catFilter', [...Object.entries(C.labels), ['archived', 'Archived']], 'All active')}<span class="spacer"></span>${btn('cat:tags', 'Tag document', 'pencil')}</div>
        <div id="catList">${recordRows()}</div>`
          : noEntries()
      }</section>`;
  }
  function calculator(id) {
    const rates = visible('currency').sort((a, b) => b.date.localeCompare(a.date));
    if (!rates.length) return recordForm(null, 'currency');
    modal(
      'Convert amount',
      `<label>Exchange rate${select(
        'record',
        rates.map((r) => [r.id, option(r)]),
        id || rates[0].id,
      )}</label>
      <div class="pair">${field('Amount', 'amount', '', 'autofocus inputmode="decimal" maxlength="32" placeholder="0.00"')}
      <label>Direction${select(
        'direction',
        [
          ['toBase', 'To ' + book.currency],
          ['fromBase', 'From ' + book.currency],
        ],
        'toBase',
      )}</label></div>
      <div class="summary" id="catResult" aria-live="polite"></div>
      ${info('Uses the selected manual rate. Results round to two decimal places. Your books stay in ' + esc(book.currency) + '.')}`,
      'catCalc',
      btn('cat:new:currency', 'Add rate', 'plus') + primary('close', 'Done', 'check'),
    );
    calculate();
  }
  function calculate() {
    const f = $('#catCalc').elements;
    const r = find(f.record.value),
      toBase = f.direction.value === 'toBase';
    const from = toBase ? r.label : book.currency,
      to = toBase ? book.currency : r.label;
    const target = $('#catResult');
    try {
      const value = f.amount.value ? number(C.convert(f.amount.value, r.rate, f.direction.value)) : '—';
      target.innerHTML = `<span>${esc(from)} → ${esc(to)}</span><strong>${esc(to)} ${value}</strong>`;
    } catch (e) {
      target.textContent = e.message;
    }
  }
  function tagFields(id) {
    const tags = tagsFor(id);
    return (
      '<div class="pair" style="row-gap:0">' +
      C.kinds
        .map((kind) => {
          const values = catalog().records.filter(
            (r) => r.kind === kind && (!r.archived || tags[kind] === r.id),
          );
          if (!values.length) return '';
          return `<label>${C.labels[kind]}${select(kind, [['', 'None'], ...values.map((r) => [r.id, option(r)])], tags[kind])}</label>`;
        })
        .join('') +
      '</div><p class="fine" id="catDue"></p>'
    );
  }
  function termPreview() {
    const f = $('#catTags').elements;
    const term = find(f.term?.value),
      e = doc(f.entryId.value);
    const date = term && C.due(e.date, term.days);
    $('#catDue').textContent = date
      ? 'Suggested date · ' + when(date) + (e.due ? ' · Recorded due date · ' + when(e.due) : '')
      : '';
  }
  function tagForm(id) {
    const docs = C.documents(book).sort((a, b) => b.date.localeCompare(a.date));
    const target = doc(id) || docs[0];
    if (!target)
      return modal(
        'Tag document',
        '<p>Create a transaction or document first.</p>',
        '',
        btn('close', 'Close'),
      );
    if (!visible().length && !Object.keys(tagsFor(target.id)).length)
      return modal(
        'Tag document',
        emptyTags(),
        '',
        btn('close', 'Cancel') + primary('cat:new', 'New register entry', 'plus'),
      );
    modal(
      'Document tags',
      `<label>Document${select(
        'entryId',
        docs.map((e) => [e.id, title(e)]),
        target.id,
      )}</label>
      <div id="catFields">${tagFields(target.id)}</div>${info(hint)}`,
      'catTags',
      btn('close', 'Cancel') + submit('Save tags'),
      true,
    );
    termPreview();
  }
  function checklist() {
    if (!catalog().enabled)
      return `<section class="card">${empty('clipboard-list', 'e-Invoice checklist is off', 'Review invoice details on this device. This checklist cannot submit e-Invoices.', primary('cat:toggle', 'Turn on for this business', 'check'))}</section>${info(readinessHint)}`;
    const rows = C.readiness(book);
    const count = rows.filter((r) => r.missing.length).length;
    return `<section class="card"><div class="listBar"><h3>Invoice review</h3><span class="spacer"></span><small>${count} with gaps · ${rows.length} active invoices</small></div>
      ${
        rows.length
          ? `<div class="scroll"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Local checks</th><th></th></tr></thead>
      <tbody>${rows
        .slice(0, limit)
        .map(
          ({
            invoice: e,
            missing,
          }) => `<tr class="clickable" data-do="cat:review:${esc(e.id)}" tabindex="0"><td>${esc(e.reference)}<small>${when(e.date)}</small></td>
      <td><div class="clip">${esc(e.party)}</div></td><td>${missing.length ? esc(missing.join(' · ')) : '<span class="pill done">Fields present</span>'}</td><td>${icon('chevron-right', 16)}</td></tr>`,
        )
        .join(
          '',
        )}</tbody></table></div>${rows.length > limit ? btn('cat:next', 'Show more', 'chevron-down') : ''}`
          : empty(
              'file-text',
              'No active invoices',
              'New invoices will appear here. Reversed invoices are excluded.',
            )
      }</section>${info(readinessHint)}`;
  }
  function review(id) {
    const result = C.readiness(book).find((r) => r.invoice.id === id);
    if (!result) throw Error('Choose an active invoice.');
    const { invoice, missing } = result;
    modal(
      'Review invoice',
      `<h3>${esc(invoice.reference)}</h3><p>${esc(invoice.party)} · ${when(invoice.date)}</p>
      ${missing.length ? '<p>Review these fields</p><ul>' + missing.map((m) => '<li>' + esc(m) + '</li>').join('') + '</ul>' : '<p>All fields on this local checklist are present.</p>'}
      <p>Review business details in Settings, the customer address in Contacts and tax codes in Business registers. Open the invoice to check the items.</p>
      <div class="actions" style="flex-wrap:wrap">${btn('nav:settings', 'Settings', 'settings') + btn('nav:contacts', 'Contacts', 'users') + btn('nav:registers', 'Registers', 'library-big')}</div>${info(readinessHint)}`,
      '',
      btn('cat:tags:' + id, 'Document tags', 'pencil') +
        primary('detail:' + id, 'Open invoice', 'file-text'),
    );
  }
  function action(op, id) {
    switch (op) {
      case 'toggle':
        return modal(
          'Local e-Invoice checklist',
          info(readinessHint) +
            '<p>This choice applies only to ' +
            esc(book.name) +
            '. It leaves all invoices and tags unchanged.</p>',
          'catToggle',
          btn('close', 'Cancel') + submit(catalog().enabled ? 'Turn off' : 'Turn on'),
        );
      case 'defaults':
        return defaults();
      case 'new': {
        const kind = id || $('[name=catFilter]')?.value;
        return recordForm(null, C.kinds.includes(kind) ? kind : 'activity');
      }
      case 'show':
        return showRecord(find(id));
      case 'edit':
        return recordForm(find(id));
      case 'archive':
        return saveModule('catalog', { action: 'archive', recordId: id });
      case 'convert':
        return calculator(id);
      case 'tags':
        return tagForm(id);
      case 'review':
        return review(id);
      case 'more':
        limit += 100;
        return refresh();
      case 'next':
        limit += 100;
        return render();
    }
  }
  async function form(f, data) {
    if (f.id === 'catDefaults') return saveModule('catalog', { action: 'defaults', ...data });
    if (f.id === 'catToggle')
      return saveModule('catalog', { action: 'toggle', enabled: !catalog().enabled });
    if (f.id === 'catRecord')
      return saveModule('catalog', {
        action: 'save',
        ...data,
        kind: f.elements.kind.value,
        ...modalData,
      });
    if (f.id === 'catTags') {
      const { entryId, ...tags } = data;
      await saveModule('catalog', { action: 'tag', entryId, tags });
      toast('Document tags saved.');
    }
    if (f.id === 'catCalc') calculate();
  }
  document.addEventListener('input', (e) => {
    if (e.target.id === 'catQuery') {
      limit = 60;
      refresh();
    }
    if (e.target.closest('#catCalc')) calculate();
  });
  document.addEventListener('change', (e) => {
    const n = e.target;
    if (n.name === 'catFilter') {
      limit = 60;
      refresh();
    }
    if (n.closest('#catRecord') && n.name === 'kind') {
      $('#catValues').innerHTML = details(n.value);
      $('#catLabel').textContent = n.value === 'currency' ? 'Currency code (e.g. USD)' : 'Name or code';
    }
    if (n.closest('#catTags')) {
      if (n.name === 'entryId') $('#catFields').innerHTML = tagFields(n.value);
      termPreview();
    }
  });
  return {
    render: (view) => (view === 'einvoice' ? checklist() : registers()),
    headAction,
    action,
    form,
    related,
  };
})();
