'use strict';

const directoryUI = (() => {
  const D = directoryTools;
  const people = () => D.people(book);
  const parties = () => (book ? people().map((p) => p.name) : []);
  const items = () => [...new Set((book?.directory?.items || []).map((i) => i.name))];
  const itemLabel = (i) => i.code + ' · ' + i.name;
  const itemOptions = () =>
    (book.directory?.items || []).map((i) => [i.id, itemLabel(i) + ' (' + i.unit + ')']);
  const locationLabel = (m) => m.location + (m.destination ? ' → ' + m.destination : '');
  const qty = (n) => n.toLocaleString('en-GB');
  const delta = (n) => (n > 0 ? '+' : '') + qty(n);
  const peopleText = (p) =>
    [p.name, p.saved?.phone, p.saved?.email, p.saved?.address].join(' ').toLowerCase();
  const itemText = (i) => [i.name, i.code, i.group, i.unit].join(' ').toLowerCase();
  function search(query) {
    if (!book) return [];
    const contacts = people().flatMap((p, i) =>
      peopleText(p).includes(query)
        ? [{ label: 'Contact · ' + p.name, action: 'dir:person:' + i }]
        : [],
    );
    const stock = (book.directory?.items || [])
      .filter((i) => itemText(i).includes(query))
      .map((i) => ({ label: 'Stock · ' + itemLabel(i), action: 'dir:show:' + i.id }));
    return [...contacts.slice(0, 8), ...stock.slice(0, 8)];
  }
  const stat = (name, i, amount, colour = '') =>
    `<section class="card metric"><div>${tile(i, colour)}${name}</div><strong>${amount}</strong></section>`;
  const row = (action, body) =>
    `<tr class="clickable" tabindex="0" data-do="dir:${esc(action)}">${body}</tr>`;
  const cell = (label, sub = '') =>
    `<td><div class="clip">${esc(label)}${sub ? '<small>' + esc(sub) + '</small>' : ''}</div></td>`;
  const num = (value) => `<td class="num">${value}</td>`;
  const amount = (n) => num(n ? number(n) : '—');
  const table = (headers, body) =>
    `<div class="scroll"><table><thead><tr>${headers.map((h) => (h.startsWith('#') ? '<th class="num">' + h.slice(1) + '</th>' : '<th>' + h + '</th>')).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
  const pill = (s, c = '') => `<span class="pill ${c}">${s}</span>`;
  const stockFlag = (i) =>
    i.low ? pill(i.balance ? 'Low stock' : 'Out of stock', 'late') : pill('In stock', 'done');
  const movementLabel = (m) => (m.assembly ? 'Used in assembly' : D.kinds[m.kind]);
  const more = (n) =>
    n > limit ? `<div class="more">${btn('dir:more', 'Show more', 'chevron-down')}</div>` : '';
  const noMatches = () => empty('search', 'No matches', 'Try another search or clear the filter.');
  const entries = () => book.directory?.items || [];
  const choices = (label, values) =>
    `<option value="">${label}</option>${values.map((v, i) => `<option value="${i}">${esc(v)}</option>`).join('')}`;
  const options = (name, caption, values) =>
    `<select id="${name}" aria-label="${caption}" style="max-width:170px">${choices(caption, values)}</select>`;
  const searchBox = (hint) =>
    `<div class="search"><input id="dirQuery" aria-label="Search" placeholder="${hint}">${icon('search', 16)}</div>`;
  const sourceNote =
    'Stock movements track quantities only. They do not post money or change the cost of sales.';
  const views = ['contacts', 'stock', 'moves'];

  function grid(mode, filtered = false) {
    const q = (filtered ? $('#dirQuery').value : '').trim().toLowerCase();
    const option = filtered && $('#dirFilter').value;
    const place = filtered && $('#dirPlace')?.selectedOptions[0];
    const location = place?.value ? place.textContent : '';
    if (mode === 'contacts') {
      const list = people()
        .map((p, i) => ({ ...p, i }))
        .filter(
          (p) =>
            peopleText(p).includes(q) &&
            (!option ||
              (option === '0'
                ? p.customer
                : option === '1'
                  ? p.supplier
                  : p.receivable + p.payable > 0)),
        );
      if (!list.length) return noMatches();
      return (
        table(
          ['Contact', 'Type', '#To receive', '#To pay', ''],
          list
            .slice(0, limit)
            .map((p) =>
              row(
                'person:' + p.i,
                cell(p.name, p.saved?.email || p.saved?.phone || (p.saved ? '' : 'From documents')) +
                  '<td>' +
                  pill(
                    p.customer && p.supplier ? 'Both' : p.customer ? 'Customer' : 'Supplier',
                    p.customer ? '' : 'muted',
                  ) +
                  '</td>' +
                  amount(p.receivable) +
                  amount(p.payable) +
                  num(icon('chevron-right', 16)),
              ),
            )
            .join(''),
        ) + more(list.length)
      );
    }
    const stock = D.inventory(book);
    if (mode === 'stock') {
      const group = filtered && $('#dirGroup')?.selectedOptions[0];
      const list = stock.items.filter(
        (i) =>
          itemText(i).includes(q) &&
          (!option || i.low) &&
          (!location || i.locations.has(D.key(location))) &&
          (!group?.value || i.group === group.textContent),
      );
      if (!list.length) return noMatches();
      return (
        table(
          [
            'Item',
            'Group',
            location ? '#At location' : 'Locations',
            '#On hand',
            '#Reorder at',
            'Status',
          ],
          list
            .slice(0, limit)
            .map((i) =>
              row(
                'show:' + i.id,
                cell(i.name, i.code) +
                  cell(i.group || '—') +
                  (location
                    ? num(qty(i.locations.get(D.key(location)).balance))
                    : cell(i.locations.size)) +
                  num('<b>' + qty(i.balance) + '</b> ' + esc(i.unit)) +
                  num(qty(i.minimum)) +
                  '<td>' +
                  stockFlag(i) +
                  '</td>',
              ),
            )
            .join(''),
        ) + more(list.length)
      );
    }
    const kind = Object.keys(D.kinds)[option];
    const list = stock.history
      .reverse()
      .filter(
        (m) =>
          (!kind || m.kind === kind) &&
          (!location || [m.location, m.destination].some((v) => D.key(v) === D.key(location))) &&
          [
            itemText(m.item),
            locationLabel(m),
            m.note,
            m.date,
            m.doc?.reference,
            m.doc?.party,
            m.assembly,
          ]
            .join(' ')
            .toLowerCase()
            .includes(q),
      );
    if (!list.length) return noMatches();
    return (
      table(
        ['Date', 'Item', 'Movement', 'Location', '#Change', '#On hand'],
        list
          .slice(0, limit)
          .map((m) =>
            row(
              'movement:' + m.id,
              cell(when(m.date)) +
                cell(m.item.name, m.item.code) +
                cell(
                  movementLabel(m),
                  m.doc
                    ? m.doc.reference + (m.doc.reversed ? ' · Reversed' : '')
                    : m.assembly || m.note,
                ) +
                cell(locationLabel(m)) +
                num(m.kind === 'transfer' ? qty(m.qty) + ' moved' : delta(m.delta)) +
                num(qty(m.balance)),
            ),
          )
          .join(''),
      ) + more(list.length)
    );
  }

  function render(mode) {
    if (mode === 'contacts') {
      const list = people();
      if (!list.length)
        return (
          '<section class="card">' +
          empty(
            'users',
            'Start your address book',
            'Add a customer or supplier here. Names from new transactions will appear here too.',
            primary('dir:contact', 'New contact', 'plus'),
          ) +
          '</section>'
        );
      return `<div class="metrics">
        ${stat('Customers', 'users', qty(list.filter((p) => p.customer).length))}
        ${stat('Suppliers', 'building-2', qty(list.filter((p) => p.supplier).length), 'blue')}
        ${metric('receivable', 'To receive', 'arrow-down-left', 'green')}
        ${metric('payable', 'To pay', 'arrow-up-right', 'orange')}</div>
        <section class="card"><div class="listBar">${searchBox('Search name, phone or email')}${options('dirFilter', 'All contacts', ['Customers', 'Suppliers', 'Open balances'])}<span class="spacer"></span><small>All dates · ${esc(book.currency)}</small></div>
        <div id="dirRows">${grid(mode)}</div></section>
        ${info('Open a contact to view activity or save a statement. Use distinct names for different people. Case and extra spaces are ignored.')}`;
    }
    const { items, locations, history } = D.inventory(book);
    const stock = mode === 'stock',
      low = items.filter((i) => i.low).length;
    const reversed = history.filter((m) => m.doc?.reversed).length;
    const groups = [...new Set(items.map((i) => i.group).filter(Boolean))].sort();
    const tabs = `<div class="tabs">${btn('nav:stock', 'Stock items', 'package', stock ? 'selected' : '')}${btn('nav:moves', 'Movement history', 'history', stock ? '' : 'selected')}</div>`;
    const start = !items.length
      ? empty(
          'package',
          'Add your first item',
          'Give the item a code and enter the opening quantity at your first location.',
          primary('dir:item', 'New item', 'plus'),
        )
      : !stock && !history.length
        ? empty(
            'history',
            'Record a movement',
            'Receive goods, issue stock or take a count.',
            primary('dir:move', 'Record movement', 'plus'),
          )
        : '';
    return `<div class="metrics">${stat('Stock items', 'package', qty(items.length))}${stat('Low or empty', 'triangle-alert', qty(low), 'orange')}${stat('Locations', 'store', qty(locations.length), 'blue')}${stat('Movements', 'history', qty(book.directory?.moves.length || 0), 'green')}</div>
      <section class="card">${tabs}${
        start ||
        `<div class="listBar" style="flex-wrap:wrap">
      ${searchBox(stock ? 'Search item or code' : 'Search item, note or reference')}
      ${options('dirFilter', stock ? 'All levels' : 'All movements', stock ? ['Low or empty'] : Object.values(D.kinds))}
      ${stock && groups.length ? options('dirGroup', 'All groups', groups) : ''}
      ${locations.length ? options('dirPlace', 'All locations', locations) : ''}
      <span class="spacer"></span>${btn('dir:export:' + mode, 'All CSV', 'download')}</div><div id="dirRows">${grid(mode)}</div>`
      }</section>
      ${reversed ? info('Linked movements on cancelled or reversed documents · ' + reversed + '. Check the physical stock before adjusting it.', 'triangle-alert') : ''}
      ${info(sourceNote + ' On hand and reorder levels cover all locations and dates.')}`;
  }
  function refresh() {
    if (views.includes(view) && $('#dirRows')) $('#dirRows').innerHTML = grid(view, true);
  }
  document.addEventListener('input', (e) => {
    if (e.target.id === 'dirQuery') {
      limit = 60;
      refresh();
    }
    if (e.target.closest('#dirDates')) updateStatement();
  });
  document.addEventListener('change', (e) => {
    if (['dirFilter', 'dirPlace', 'dirGroup'].includes(e.target.id)) {
      limit = 60;
      refresh();
    }
    if (e.target.closest('#dirDates')) updateStatement();
    if (e.target.closest('#dirMove')) syncMovement(e.target.name);
  });

  function contactForm(person) {
    const c = person?.saved;
    const role =
      person?.customer && person?.supplier ? 'both' : person?.supplier ? 'supplier' : 'customer';
    modal(
      c ? 'Edit contact' : 'New contact',
      field(
        'Display name',
        'name',
        person?.name || '',
        'required autofocus maxlength="200" ' + (person?.linked ? 'readonly' : ''),
      ) +
        (person?.linked ? '<p class="fine">This name is used on existing documents.</p>' : '') +
        `<div class="pair"><label>Type${select('role', Object.entries(D.roles), role)}</label>${field('Phone', 'phone', c?.phone, 'maxlength="60"')}</div>
      ${field('Email', 'email', c?.email, 'maxlength="320"', 'email')}
      <label>Postal address<textarea name="address" rows="2" maxlength="2000">${esc(c?.address)}</textarea></label>
      <label>Private notes<textarea name="notes" rows="2" maxlength="2000" placeholder="Never included on statements">${esc(c?.notes)}</textarea></label>`,
      'dirContact',
      btn('close', 'Cancel') + submit('Save contact'),
    );
    modalData = { contactId: c?.id };
  }
  function personDetail(index) {
    const p = people()[index];
    const c = p.saved;
    const rows = book.entries
      .filter((e) => e.party && D.key(e.party) === D.key(p.name))
      .reverse()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 10);
    modal(
      'Contact details',
      `<div class="spread address"><div><h2>${esc(p.name)}</h2><p class="multiline">${esc([c?.phone, c?.email, c?.address].filter(Boolean).join('\n') || 'No contact details yet')}</p></div>
      ${btn('dir:contact:' + index, c ? 'Edit' : 'Add details', 'pencil')}</div>
      ${c?.notes ? '<h6>Private notes</h6><p class="multiline">' + esc(c.notes) + '</p>' : ''}
      <div class="summary"><div><small>To receive</small><h3>${money(p.receivable)}</h3></div><div><small>To pay</small><h3>${money(p.payable)}</h3></div></div>
      <h3>Recent transactions</h3>
      ${rows.length ? table(['Date', 'Type', 'Reference', '#Amount'], rows.map((e) => `<tr class="clickable" data-do="detail:${esc(e.id)}" tabindex="0">${cell(when(e.date)) + cell(nouns[e.type] || e.type) + cell(e.reference || '—') + amount(e.amount)}</tr>`).join('')) : '<p>No transactions yet.</p>'}`,
      '',
      (p.supplier
        ? btn('dir:statement:' + index + ':supplier', 'Supplier statement', 'file-text')
        : '') +
        (p.customer
          ? primary('dir:statement:' + index + ':customer', 'Customer statement', 'file-text')
          : ''),
      true,
    );
  }
  function statementForm(index, role) {
    modal(
      D.roles[role] + ' statement',
      `<div class="listBar dates" id="dirDates">${field('From', 'from', '', '', 'date')}${field('Through', 'to', '', '', 'date')}${btn('dir:clear', 'All dates', '', 'link')}</div><div id="dirStatement"></div>`,
      '',
      btn('dir:person:' + index, 'Back') +
        '<span class="spacer"></span>' +
        btn('dir:export:statement', 'Save CSV', 'download') +
        primary('dir:pdf', 'Save PDF', 'file-down'),
      true,
    );
    modalData = { role, party: people()[index].name };
    updateStatement();
  }
  function updateStatement() {
    const error = $('dialog .form-error');
    error.textContent = '';
    const target = $('#dirStatement');
    target.innerHTML = '';
    const dates = el('#dirDates input');
    const opts = { ...modalData, from: dates[0].value, to: dates[1].value };
    let s;
    try {
      if (dates.some((n) => !n.validity.valid)) throw Error('Enter valid statement dates.');
      s = D.statement(book, opts);
    } catch (e) {
      error.textContent = e.message;
      return;
    }
    const customer = s.role === 'customer';
    const address = people().find((p) => p.name === s.party).saved?.address;
    const heading =
      s.from || s.to
        ? (s.from ? when(s.from) : 'Beginning') + ' – ' + (s.to ? when(s.to) : 'Latest')
        : 'All dates';
    const balance = (label, n) =>
      `<tr><td colspan="5"><b>${label}</b></td><td class="strong num">${number(n)}</td></tr>`;
    target.innerHTML = `<article id="document">
      <div class="spread docHeading"><div><h2>${esc(book.name)}</h2><p class="multiline">${esc([book.registration, book.address, book.email].filter(Boolean).join('\n'))}</p></div>
      <div class="right"><h2>${D.roles[s.role]} statement</h2><p>${heading} · ${esc(book.currency)}</p></div></div>
      <div class="address"><small>${D.roles[s.role]}</small><h3>${esc(s.party)}</h3><p class="multiline">${esc(address)}</p></div>
      <table><thead><tr><th>Date</th><th>Type</th><th>Document</th><th class="num">Increase</th><th class="num">Decrease</th><th class="num">Balance</th></tr></thead>
      <tbody>${balance('Opening balance', s.opening)}
      ${s.rows.map((r) => `<tr><td>${when(r.date)}</td><td>${esc(r.kind)}${r.reference !== r.document ? '<small>' + esc(r.reference) + '</small>' : ''}</td><td>${esc(r.document)}${r.due ? '<small>Due ' + when(r.due) + '</small>' : ''}</td>${amount(r.increase) + amount(r.decrease) + num(number(r.balance))}</tr>`).join('')}
      ${balance(customer ? 'Due from customer' : 'Due to supplier', s.balance)}</tbody></table>
      <p class="fine">Covers ${customer ? 'invoices' : 'bills'} and linked transactions. Excludes immediate cash transactions.</p></article>`;
    modalData = opts;
  }
  const list = (id, values) =>
    `<datalist id="${id}">${[...new Set(values)]
      .filter(Boolean)
      .map((v) => '<option value="' + esc(v) + '"></option>')
      .join('')}</datalist>`;
  const whole = 'required step="1"';
  function itemForm(item) {
    const { locations } = D.inventory(book);
    modal(
      item ? 'Edit stock item' : 'New stock item',
      `<div class="pair">${field('Item code', 'code', item?.code, 'required autofocus maxlength="80" placeholder="MUG-01"')}${field('Item name', 'name', item?.name, 'required maxlength="200" placeholder="Ceramic mug"')}</div>
      <div class="pair">${field('Group', 'group', item?.group, 'maxlength="100" list="dirGroups" placeholder="Kitchenware"')}${field('Unit', 'unit', item?.unit || 'pcs', 'required maxlength="24" ' + (item?.last ? 'readonly' : ''))}</div>
      ${list(
        'dirGroups',
        entries().map((i) => i.group),
      )}
      ${field('Reorder at or below', 'minimum', item?.minimum ?? 0, whole + ' min="0"', 'number')}
      ${
        item
          ? ''
          : `<div class="pair">${field('Opening quantity', 'opening', '0', whole + ' min="0"', 'number')}${field('Opening date', 'date', today(), 'required', 'date')}</div>
      ${field('Location', 'location', locations[0] || 'Main', 'maxlength="120" list="dirLocations"')}${list('dirLocations', locations)}`
      }
      ${info(sourceNote)}`,
      'dirItem',
      btn('close', 'Cancel') + submit('Save item'),
    );
    modalData = { itemId: item?.id };
  }
  function itemDetail(item) {
    const recent = D.inventory(book)
      .history.filter((m) => m.itemId === item.id)
      .reverse()
      .slice(0, 8);
    modal(
      'Item details',
      `<div class="spread address"><div><h2>${esc(item.name)}</h2><p>${esc([item.code, item.group].filter(Boolean).join(' · '))}</p></div>${btn('dir:item:' + item.id, 'Edit', 'pencil')}</div>
      <div class="summary"><div><small>All locations</small><h2>${qty(item.balance)} ${esc(item.unit)}</h2></div>
      <div>${stockFlag(item)}<p>Reorder at ${qty(item.minimum)}</p></div></div>
      ${item.locations.size ? table(['Location', '#On hand'], [...item.locations.values()].map((l) => '<tr>' + cell(l.name) + num(qty(l.balance)) + '</tr>').join('')) : '<p>No stock recorded yet.</p>'}
      ${recent.length ? '<h3 style="margin:24px 0 10px">Recent movements</h3>' + table(['Date', 'Movement', 'Location', '#Change', '#On hand'], recent.map((m) => row('movement:' + m.id, cell(when(m.date)) + cell(movementLabel(m)) + cell(locationLabel(m)) + num(delta(m.delta)) + num(qty(m.balance)))).join('')) : ''}`,
      '',
      btn('nav:moves', 'All movements', 'history') +
        primary('dir:move:' + item.id, 'Record movement', 'plus'),
      true,
    );
  }
  let partSerial = 0;
  function component() {
    return `<div class="flex dirPart"><label style="flex:1">Component${select('part', [['', 'Choose an item'], ...itemOptions()], '', 'required')}</label>
      ${field('Total used', 'used', '1', whole + ' min="1" style="width:110px"', 'number')}
      ${btn('dir:remove:' + ++partSerial, 'Remove', 'minus', 'link danger')}</div>`;
  }
  function movementForm(item) {
    if (!entries().length) {
      itemForm();
      return;
    }
    const locations = D.inventory(book).locations;
    const lines = D.availableLines(book);
    const docs = lines.map(({ value, doc, line, item }) => [
      value,
      doc.name +
        ' ' +
        doc.reference +
        ' · ' +
        (doc.party || 'Walk-in') +
        ' · ' +
        (line + 1) +
        '. ' +
        item.description +
        ' × ' +
        qty(item.qty),
    ]);
    modal(
      'Record movement',
      `<div class="pair"><label>Movement${select('kind', Object.entries(D.kinds), 'in')}</label>
      ${field('Date', 'date', today(), 'required', 'date')}</div>
      ${docs.length ? `<div id="dirSource"><label>Link a document line${select('source', [['', 'Manual movement'], ...docs], '')}</label><p class="fine">Selecting a line fills the movement type, date and quantity. Each line can be linked once.</p></div>` : ''}
      <div class="pair"><label>Stock item${select('itemId', [['', 'Choose an item'], ...itemOptions()], item?.id || (entries().length === 1 ? entries()[0].id : ''), 'required')}</label>
      <label><span id="dirQtyLabel">Quantity</span><input type="number" name="qty" value="1" min="1" ${whole}></label></div>
      <div class="pair">${field('Location', 'location', item?.locations.values().next().value?.name || locations[0] || 'Main', 'required maxlength="120" list="dirLocations"')}
      <div id="dirDestination" hidden>${field('Move to', 'destination', '', 'maxlength="120" list="dirLocations"')}</div></div>
      <p id="dirOnHand" class="fine"></p>
      ${list('dirLocations', locations)}<div id="dirComponents" hidden><div id="dirParts"></div>${btn('dir:part', 'Add another component', 'plus', 'link')}</div>
      ${field('Reason or reference', 'note', '', 'maxlength="500"')}
      <div id="dirHint"></div>`,
      'dirMove',
      btn('close', 'Cancel') + submit('Save movement'),
      true,
    );
    modalData = { lines };
    syncMovement();
  }
  function syncMovement(changed) {
    const f = $('#dirMove').elements;
    const doc = f.source && modalData.lines.find((x) => x.value === f.source.value);
    if (doc && changed === 'source') {
      f.kind.value = doc.doc.kind;
      f.date.value = doc.doc.date;
      f.qty.value = doc.item.qty;
      const match = entries().filter((i) => D.key(i.name) === D.key(doc.item.description));
      if (match.length === 1) f.itemId.value = match[0].id;
    }
    const kind = f.kind.value;
    if (changed === 'kind' && f.source) f.source.value = '';
    if (f.source) $('#dirSource').hidden = !['in', 'out'].includes(kind);
    f.qty.readOnly = !!f.source?.value;
    f.qty.min = kind === 'count' ? '0' : kind === 'adjustment' ? '' : '1';
    f.note.required = kind === 'adjustment';
    f.destination.required = kind === 'transfer';
    f.destination.disabled = kind !== 'transfer';
    $('#dirDestination').hidden = kind !== 'transfer';
    $('#dirComponents').hidden = kind !== 'assemble';
    if (kind === 'assemble' && !$('#dirParts').children.length) $('#dirParts').innerHTML = component();
    el('#dirParts select,#dirParts input').forEach((n) => (n.disabled = kind !== 'assemble'));
    const item = D.inventory(book).items.find((i) => i.id === f.itemId.value);
    const label =
      { adjustment: 'Change (+ or −)', count: 'Quantity counted', assemble: 'Finished quantity' }[
        kind
      ] || 'Quantity';
    $('#dirQtyLabel').textContent = label + (item ? ' · ' + item.unit : '');
    const balance = item?.locations.get(D.key(f.location.value))?.balance || 0;
    $('#dirOnHand').textContent = item
      ? 'On hand here across all dates · ' + qty(balance) + ' ' + item.unit
      : '';
    const hints = {
      adjustment: 'Enter the difference, such as -2 for two damaged items. Include a reason.',
      count:
        'Enter the physical count at this location, including zero. This sets the balance after earlier movements.',
      transfer: 'Moves the quantity between two locations. The total on hand stays the same.',
      assemble:
        'Enter the finished quantity and the total components used for this batch. Components come from this location.',
      opening: 'Use opening stock only for the first movement of an item at this location.',
    };
    $('#dirHint').innerHTML = info(hints[kind] || sourceNote);
  }
  function movementDetail(id) {
    const m = D.inventory(book).history.findLast((m) => m.id === id);
    modal(
      D.kinds[m.kind],
      `<h3>${esc(itemLabel(m.item))}</h3><p>${when(m.date)} · ${esc(locationLabel(m))}</p>
      <div class="summary"><div><small>${m.kind === 'count' ? 'Counted' : 'Quantity'}</small><h3>${qty(m.qty)} ${esc(m.item.unit)}</h3><p>Net change · ${delta(m.delta)}</p></div><div><small>Total after</small><h3>${qty(m.balance)}</h3></div></div>
      ${m.doc ? `<p>${esc(m.doc.name + ' ' + m.doc.reference + ' · ' + m.doc.party)}</p><p>Line ${m.line + 1} · ${esc(m.doc.items[m.line].description)}</p>${m.doc.reversed ? info('This document was cancelled or reversed. Check whether the goods were returned before recording an adjustment.', 'triangle-alert') : ''}` : ''}
      ${m.parts.length ? table(['Component', '#Used'], m.parts.map((p) => '<tr>' + cell(itemLabel(entries().find((i) => i.id === p.itemId))) + num(qty(p.qty)) + '</tr>').join('')) : ''}
      ${m.doc ? catalogUI.related(m.doc.id) : ''}
      <p>${esc(m.note)}</p>${info('To correct movement history, record a new adjustment with the reason.')}`,
      '',
      btn('close', 'Close') + primary('dir:show:' + m.itemId, 'View item', 'package'),
    );
  }
  async function exportFile(kind) {
    if (kind === 'statement' && !$('#dirStatement #document'))
      throw Error('Check the statement dates.');
    const file = await call('directoryExport', { kind, ...(kind === 'statement' ? modalData : {}) });
    if (file) toast('Saved ' + file);
  }
  async function savePdf() {
    const target = $('#dirStatement #document');
    if (!target) throw Error('Check the statement dates.');
    const paper = $('#paper');
    paper.innerHTML = `<div class="printed">${state.demo ? '<h4>Practice company · Sample data</h4>' : ''}${target.outerHTML}</div>`;
    try {
      await document.fonts.ready;
      const file = await call('pdf', { label: 'SJ-Books-Statement' });
      if (file) toast('Saved ' + file);
    } finally {
      paper.innerHTML = '';
    }
  }
  async function action(op, id, role) {
    const item = () => (id ? D.inventory(book).items.find((i) => i.id === id) : null);
    switch (op) {
      case 'more':
        limit += 100;
        refresh();
        break;
      case 'contact':
        return contactForm(id === undefined ? null : people()[id]);
      case 'person':
        return personDetail(id);
      case 'statement':
        return statementForm(id, role);
      case 'clear':
        el('#dirDates input').forEach((n) => (n.value = ''));
        return updateStatement();
      case 'item':
        return itemForm(item());
      case 'show':
        return itemDetail(item());
      case 'move':
        return movementForm(item());
      case 'movement':
        return movementDetail(id);
      case 'part':
        $('#dirParts').insertAdjacentHTML('beforeend', component());
        break;
      case 'remove': {
        $('#dirParts [data-do="dir:remove:' + id + '"]')
          ?.closest('.dirPart')
          ?.remove();
        break;
      }
      case 'pdf':
        return savePdf();
      case 'export':
        return exportFile(id);
    }
  }
  async function form(f, data) {
    if (f.id === 'dirContact')
      await saveModule('directory', { action: 'contact', ...data, ...modalData });
    if (f.id === 'dirItem') await saveModule('directory', { action: 'item', ...data, ...modalData });
    if (f.id === 'dirMove') {
      const { part, used, source, ...values } = data;
      const [entryId, line] = (source || '').split(':');
      const parts =
        data.kind === 'assemble'
          ? el('#dirParts .dirPart').map((r) => ({
              itemId: r.querySelector('select').value,
              qty: r.querySelector('input').value,
            }))
          : [];
      await saveModule('directory', { action: 'move', ...values, parts, entryId, line });
    }
  }
  return { render, action, form, parties, items, search };
})();
