'use strict';

const financeUI = (() => {
  const F = financeTools;
  let prefs, report;
  function current() {
    if (prefs?.bookId !== book.id)
      prefs = {
        bookId: book.id,
        bank: 'statement',
        ageType: 'invoice',
        budgetMonth: today().slice(0, 7),
        assetMonth: today().slice(0, 7),
        cash: { from: '', to: '' },
        accounts: { from: '', to: '' },
      };
    return prefs;
  }
  const tool = (key, label, i, cl = '') => btn('fin:' + key, label, i, cl);
  const save = (action, data = {}) => saveModule('finance', { ...data, action });
  const amount = (label, key, value, attr = 'required') =>
    field(label, key, value, 'inputmode="decimal" maxlength="32" ' + attr);
  const decimal = (n) => number(n, false).replace('−', '-');
  const formatted = (n) => (typeof n === 'number' ? number(n) : esc(n));
  const pair = (a, b) => '<div class="pair">' + a + b + '</div>';
  const dateField = (title, name, date) => field(title, name, date, 'required max="9999-12-31"', 'date');
  const monthField = (title, date) =>
    field(title, 'month', date, 'required min="0001-01" max="9999-12"', 'month');
  const dialogButtons = (label, extra = '') =>
    extra + '<span class="spacer"></span>' + btn('close', 'Cancel') + submit(label);
  const remove = (kind, id) => tool('remove' + kind + ':' + id, 'Remove', '', 'link danger');
  const record = (list, id) => list.find((r) => r.id === id);
  function headAction(key) {
    if (key === 'bank') return primary('fin:import', 'Import statement', 'upload');
    if (key === 'assets') return primary('fin:asset', 'Add asset', 'plus');
    if (key === 'budgets')
      return tool('price', 'Price calculator') + primary('fin:budget', 'Set target', 'plus');
    return tool('pdf', 'Save PDF', 'file-down') + primary('fin:csv', 'Export CSV', 'download');
  }
  function tabs(items, selected) {
    return (
      '<div class="tabs">' +
      items.map(([id, title]) => tool('tab:' + id, title, '', id === selected ? 'selected' : '')).join('') +
      '</div>'
    );
  }
  function filterBar(inputs, extra = '') {
    return (
      '<form id="finFilter" class="listBar dates" style="flex-wrap:wrap">' +
      inputs +
      submit('Apply', '') +
      '<span class="spacer"></span>' +
      extra +
      '</form>'
    );
  }
  function dates(range) {
    return filterBar(
      field('From', 'from', range.from, 'max="9999-12-31"', 'date') +
        field('Through', 'to', range.to, 'max="9999-12-31"', 'date'),
      tool('all', 'All dates', '', 'link'),
    );
  }
  const dateRange = ({ from, to }) =>
    !from && !to ? 'All dates' : (from || 'Start') + ' to ' + (to || 'Latest');
  function table(r, paper = false) {
    const rows = paper ? r.rows : r.rows.slice(0, limit);
    const style = paper ? ' style="table-layout:fixed"' : '';
    const th = r.headers
      .map(
        (h, i) =>
          '<th' +
          (paper ? ' style="white-space:normal"' : '') +
          (r.numeric?.includes(i) ? ' class="num"' : '') +
          '>' +
          esc(h) +
          '</th>',
      )
      .join('');
    const body = rows
      .map(({ cells, action, label }) => {
        const click = action && !paper ? ' class="clickable" tabindex="0" data-do="' + esc(action) + '"' : '';
        const values = cells
          .map((v) => {
            const numeric = typeof v === 'number';
            const content = v == null ? '—' : formatted(v);
            const text =
              !numeric && !paper ? '<div class="clip" title="' + esc(v) + '">' + content + '</div>' : content;
            return (
              '<td' +
              (numeric ? ' class="num"' : '') +
              (paper ? ' style="white-space:normal;overflow-wrap:anywhere"' : '') +
              '>' +
              text +
              '</td>'
            );
          })
          .join('');
        return (
          '<tr' +
          click +
          '>' +
          values +
          (!paper && r.actions
            ? '<td class="num">' + (label ? '<span class="pill">' + esc(label) + '</span>' : '') + '</td>'
            : '') +
          '</tr>'
        );
      })
      .join('');
    return (
      '<table' +
      style +
      '><thead><tr>' +
      th +
      (!paper && r.actions ? '<th></th>' : '') +
      '</tr></thead><tbody>' +
      body +
      '</tbody></table>'
    );
  }
  function render(key) {
    const p = current();
    report = { bank, budgets, assets, ageing, accounts }[key](p);
    const r = report;
    const metrics = r.stats?.length
      ? '<div class="metrics">' +
        r.stats
          .map(
            ([name, value]) =>
              '<div class="card metric"><div>' +
              esc(name) +
              '</div><strong>' +
              (typeof value === 'number' ? money(value) : esc(value)) +
              '</strong></div>',
          )
          .join('') +
        '</div>'
      : '';
    const exports =
      ['accounts', 'ageing'].includes(key) || !r.headers
        ? ''
        : tool('pdf', 'Save PDF', 'file-down') + tool('csv', 'Export CSV', 'download');
    const title =
      '<div class="listBar" style="flex-wrap:wrap"><div style="min-width:0;overflow-wrap:anywhere"><h3>' +
      esc(r.title) +
      '</h3><p class="fine">' +
      esc(r.period) +
      ' · ' +
      esc(book.currency) +
      '</p></div><span class="spacer"></span>' +
      (r.tools || '') +
      exports +
      '</div>';
    const content = r.rows?.length
      ? '<div class="scroll">' +
        table(r) +
        '</div>' +
        (r.rows.length > limit
          ? '<div class="more">' +
            tool('more', 'Show more · ' + limit + ' of ' + r.rows.length, 'chevron-down') +
            '</div>'
          : '')
      : empty(
          r.emptyIcon || 'chart-column',
          r.empty || 'No entries in this period',
          r.hint || 'Try a different reporting period.',
          r.cta || '',
        );
    return (
      metrics +
      '<section class="card">' +
      (r.filters || '') +
      title +
      content +
      '</section>' +
      (r.note ? info(esc(r.note)) : '')
    );
  }
  async function output(pdf) {
    const r = report;
    if (!r?.headers) throw Error('Choose a report first.');
    if (!pdf) {
      const rows = [
        ['Business', 'Currency', 'Report', 'Period', ...r.headers],
        ...r.rows.map((row) => [
          book.name,
          book.currency,
          r.title,
          r.period,
          ...row.cells.map((v) => v ?? ''),
        ]),
      ];
      const file = await call('financeExport', { rows });
      if (file) toast('Saved ' + file);
      return;
    }
    if (r.rows.length > 5000)
      throw Error('Choose a shorter period or export a CSV for more than 5,000 rows.');
    const paper = $('#paper');
    const stats =
      r.stats
        ?.map(
          ([name, value]) =>
            '<div class="spread reportLine"><span>' +
            esc(name) +
            '</span><b>' +
            formatted(value) +
            '</b></div>',
        )
        .join('') || '';
    paper.innerHTML =
      '<div class="printed report">' +
      (state.demo ? '<h4>Practice company · Sample data</h4>' : '') +
      '<h2>' +
      esc(book.name) +
      '</h2><h3>' +
      esc(r.title) +
      '</h3><p>' +
      esc(r.period) +
      ' · ' +
      esc(book.currency) +
      '</p>' +
      stats +
      '<p>' +
      esc(r.note) +
      '</p>' +
      table(r, true) +
      '</div>';
    try {
      await document.fonts.ready;
      const file = await call('pdf', { label: book.name.slice(0, 35) + '-' + r.title });
      if (file) toast('Saved ' + file);
    } finally {
      paper.innerHTML = '';
    }
  }

  function lineName(e) {
    return [e.reference, e.party, e.description].filter(Boolean).join(' · ') || nouns[e.type] || e.type;
  }
  function statement(p) {
    const list = book.finance.statements;
    return record(list, p.statement) || list.at(-1);
  }
  function bank(p) {
    const s = statement(p);
    const filters = tabs(
      [
        ['statement', 'Match statement'],
        ['outstanding', 'Outstanding items'],
        ['cash', 'Cash book'],
      ],
      p.bank,
    );
    if (p.bank === 'cash') {
      const a = F.accounts(R, p.cash.from, p.cash.to).find((a) => a.account === F.cash);
      const all = new Map(F.reconcile(book, R).lines.map((l) => [l.id, l]));
      return {
        title: 'Cash book',
        period: dateRange(p.cash),
        filters: filters + dates(p.cash),
        stats: [
          ['Opening balance', a.opening],
          ['Cash in', a.debit],
          ['Cash out', a.credit],
          ['Closing balance', a.balance],
        ],
        headers: ['Date', 'Transaction', 'In', 'Out', 'Balance', 'Bank match'],
        numeric: [2, 3, 4],
        rows: a.lines.map((l) => {
          const e = all.get(l.id);
          return {
            cells: [
              l.date,
              lineName(e),
              l.debit || '',
              l.credit || '',
              l.balance,
              e.opening ? 'Opening' : e.batch?.name || 'Unmatched',
            ],
            action: 'detail:' + l.id,
          };
        }),
        note: 'Includes all cash and bank transactions, opening balances and reversals. Select a line to see the original entry.',
        cta: primary('choose', 'Add transaction', 'plus'),
      };
    }
    if (!s)
      return {
        filters,
        title: 'Bank reconciliation',
        period: 'Cash & bank',
        emptyIcon: 'landmark',
        empty: 'Match your first statement',
        hint: 'Bring in a CSV and compare its movements with your cash book.',
        cta: primary('fin:import', 'Import statement', 'upload'),
        note: 'Use date, description, reference and amount as CSV headings. Dates use YYYY-MM-DD. Use positive amounts for deposits and negative amounts for withdrawals. Importing never changes your ledger.',
      };
    const result = F.reconcile(book, R, s);
    const byId = new Map(result.lines.map((e) => [e.id, e]));
    const dropdown = select(
      'statement',
      [...book.finance.statements].reverse().map((x) => [x.id, x.to + ' · ' + x.name]),
      s.id,
      'style="max-width:305px"',
    );
    const stats = [
      ['Bank closing', s.closing],
      ['Adjusted bank', result.adjusted],
      ['Cash book', result.balance],
      ['Unexplained', result.difference],
    ];
    const common = {
      filters:
        filters +
        filterBar(
          '<label>Statement' + dropdown + '</label>',
          s === book.finance.statements.at(-1) ? remove('Statement', s.id) : '',
        ),
      stats,
      period: s.from + ' to ' + s.to,
    };
    if (p.bank === 'outstanding') {
      const rows = result.pending.map((l) => ({
        cells: [l.date, lineName(l), l.amount, l.batch ? 'Cleared later' : 'Outstanding'],
        action: 'detail:' + l.id,
      }));
      return {
        ...common,
        title: 'Outstanding cash movements',
        rows,
        headers: ['Book date', 'Transaction', 'Signed amount', 'Status'],
        numeric: [2],
        empty: 'No outstanding items',
        hint: 'All cash movements in the covered period have a match by this cutoff.',
        note: 'Includes unmatched ledger movements from the start of your first statement to this cutoff. Earlier movements are assumed to be in the opening balance unless matched individually.',
      };
    }
    const count = s.rows.filter((l) => l.entryId).length;
    const note =
      'Opening ' +
      number(s.opening) +
      '. Adjusted bank equals closing plus outstanding cash movements (' +
      number(result.outstanding) +
      ') less unmatched statement movements (' +
      number(result.adjustment) +
      '). Through this date, ' +
      result.unmatched.length +
      ' bank rows and ' +
      result.pending.length +
      ' cash movements are still unmatched. Check all items even when the unexplained difference is zero. Cash on hand shares this account.';
    return {
      ...common,
      note,
      title: s.name + ' · ' + count + ' of ' + s.rows.length + ' matched',
      actions: true,
      headers: ['Bank date', 'Bank description', 'Reference', 'Amount', 'Cash entry'],
      numeric: [3],
      rows: s.rows.map((r, i) => ({
        cells: [
          r.date,
          r.description,
          r.reference,
          r.amount,
          r.entryId ? lineName(byId.get(r.entryId)) : 'Unmatched',
        ],
        action: 'fin:match:' + i,
        label: r.entryId ? 'Review' : 'Match',
      })),
    };
  }
  function importIntro() {
    modal(
      'Import a bank statement',
      '<p>Use a comma-separated UTF-8 file in ' +
        esc(book.currency) +
        '. Include a date and signed amount. Description, reference and currency are optional.</p>' +
        '<div class="summary"><div><b>date,description,reference,amount</b><p>2026-04-03,Deposit,RC-01,125.00<br>2026-04-05,Printing,TX-55,-28.50</p></div></div>' +
        '<p>You can replace amount with debit and credit columns. Debit means money out and credit means money in. Use up to 2,000 rows or 2 MiB.</p>' +
        info(
          'Start with your oldest statement. Import consecutive periods for one bank account. You decide each match. No entries will be posted.',
        ),
      '',
      tool('sample', 'Sample CSV', 'download', 'link') +
        '<span class="spacer"></span>' +
        btn('close', 'Cancel') +
        primary('fin:pick', 'Choose CSV', 'upload'),
    );
  }
  async function pick() {
    const file = await call('bankPreview');
    if (!file) return;
    const last = book.finance.statements.at(-1);
    const days = file.rows.map((r) => r.date).sort();
    const from = last ? new Date(Date.parse(last.to) + 86400000).toISOString().slice(0, 10) : days[0];
    const movement = file.rows.reduce((n, r) => F.sum(n, r.amount), 0);
    const sample = {
      headers: ['Date', 'Description', 'Reference', 'Amount'],
      numeric: [3],
      rows: file.rows.slice(0, 5).map((r) => ({ cells: [r.date, r.description, r.reference, r.amount] })),
    };
    modal(
      'Review bank statement',
      '<p>' +
        file.rows.length +
        ' rows · Net movement ' +
        money(movement) +
        ' · First ' +
        sample.rows.length +
        ' shown</p>' +
        '<div class="scroll">' +
        table(sample) +
        '</div>' +
        field('Statement name', 'name', file.name.slice(0, 120), 'required maxlength="120"') +
        pair(dateField('Period from', 'from', from), dateField('Through', 'to', days.at(-1))) +
        pair(
          amount(
            'Opening balance',
            'opening',
            last ? decimal(last.closing) : '',
            last ? 'required readonly' : 'required',
          ),
          amount('Closing balance', 'closing', ''),
        ) +
        info(
          'Enter both balances from the bank statement. The difference must equal the net movement. You can correct the date range to cover days without movements.',
        ),
      'finStatement',
      dialogButtons('Import statement'),
      true,
    );
    modalData = { text: file.text };
  }
  function matching(p, index) {
    const batch = statement(p),
      row = batch.rows[index];
    const result = F.reconcile(book, R, batch);
    const summary =
      '<div class="summary"><div><b>' +
      esc(row.description || row.reference || 'Bank transaction') +
      '</b><p>' +
      esc(row.date) +
      ' · ' +
      esc(row.reference) +
      '</p></div>' +
      money(row.amount) +
      '</div>';
    if (row.entryId) {
      const entry = record(book.entries, row.entryId);
      modal(
        'Review bank match',
        summary +
          '<h4>Matched cash movement</h4><p>' +
          esc(entry.date + ' · ' + lineName(entry)) +
          '</p>' +
          info('Removing the match keeps both the bank row and the original transaction.'),
        '',
        btn('detail:' + entry.id, 'View transaction') +
          tool('unmatch:' + index, 'Remove match', '', 'danger'),
      );
      return;
    }
    const days = (e) => Math.abs(Date.parse(e.date) - Date.parse(row.date));
    const choices = result.candidates
      .filter((e) => e.amount === row.amount)
      .sort((a, b) => days(a) - days(b));
    if (!choices.length) {
      modal(
        'Match bank row',
        summary +
          info(
            'No unused cash movement has this amount and direction by ' +
              batch.to +
              '. Check the cash book. If the transaction is missing, record it separately and return to match it.',
          ),
        '',
        btn('close', 'Close') + primary('choose', 'Add transaction', 'plus'),
      );
      return;
    }
    modal(
      'Match bank row',
      summary +
        '<label>Cash movement' +
        select(
          'entryId',
          [
            ['', 'Choose a transaction'],
            ...choices.map((e) => [e.id, e.date + ' · ' + lineName(e) + ' · ' + e.id.slice(-8)]),
          ],
          '',
          'required style="max-width:100%"',
        ) +
        '</label>' +
        info(
          'Only unused cash movements of the same amount and direction are shown, nearest date first. Check the reference before matching.',
        ),
      'finMatch',
      dialogButtons('Confirm match'),
      true,
    );
    modalData = { recordId: batch.id, index };
  }
  function budgets(p) {
    const b = F.budgets(book, R, p.budgetMonth);
    return {
      title: 'Budget vs actual',
      period: p.budgetMonth,
      filters: filterBar(monthField('Reporting month', p.budgetMonth)),
      stats: [
        ['Income target', b.income.amount],
        ['Actual income', b.income.actual],
        ['Expense limit', b.expense.amount],
        ['Actual expense', b.expense.actual],
      ],
      headers: ['Type', 'Category', 'Target', 'Actual', 'Actual − target'],
      numeric: [2, 3, 4],
      actions: true,
      rows: b.rows.map((r, i) => ({
        cells: [r.kind === 'income' ? 'Income' : 'Expense', r.category, r.amount, r.actual, r.variance],
        action: 'fin:plan:' + i,
        label: r.id ? 'Edit' : 'Set target',
        source: r,
      })),
      empty: 'Plan your month',
      hint: 'Set a sales target or an expense limit to compare with recorded activity.',
      cta: primary('fin:budget', 'Set target', 'plus'),
      note: 'Actuals include all income and expense postings in this month, including invoices, bills and adjustments. A positive expense variance means spending exceeded the limit. A dash means no target.',
    };
  }
  function budgetForm(p, row) {
    const categories = new Set();
    for (const l of R.lines)
      if (/^(Income|Expense) · /.test(l.account))
        categories.add(l.account.replace(/^(Income|Expense) · /, ''));
    const list =
      '<datalist id="finCategories">' +
      [...categories].map((c) => '<option value="' + esc(c) + '"></option>').join('') +
      '</datalist>';
    modal(
      row?.id ? 'Edit monthly target' : 'Set a monthly target',
      pair(
        monthField('Month', row?.month || p.budgetMonth),
        '<label>Type' +
          select(
            'kind',
            [
              ['income', 'Income'],
              ['expense', 'Expense'],
            ],
            row?.kind || 'expense',
          ) +
          '</label>',
      ) +
        field(
          'Category',
          'category',
          row?.category || '',
          'required autofocus list="finCategories" maxlength="120"',
        ) +
        list +
        amount(
          'Target (' + esc(book.currency) + ')',
          'amount',
          row?.amount == null ? '' : decimal(row.amount),
        ) +
        info(
          'Choose an existing category or use the exact spelling and capitalisation you plan to enter in transactions.',
        ),
      'finBudget',
      dialogButtons('Save target', row?.id ? remove('Budget', row.id) : ''),
    );
    modalData = { recordId: row?.id };
  }
  function priceForm() {
    modal(
      'Price & margin calculator',
      pair(
        amount('Unit cost (' + esc(book.currency) + ')', 'cost', '', 'required autofocus'),
        amount('Target margin (%)', 'margin', '30'),
      ) +
        amount('Selling price to compare', 'selling', '', 'placeholder="Optional"') +
        '<div id="finPriceResult" aria-live="polite"></div>' +
        info(
          'Use prices before tax. Margin divides gross profit by selling price. Markup divides it by cost. This estimate stays out of your books.',
        ),
      'finPrice',
      btn('close', 'Close') + submit('Calculate'),
    );
  }
  function calculate(data) {
    function cents(input) {
      if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(input.trim()))
        throw Error('Use a positive number with at most two decimal places.');
      const [whole, part = ''] = input.trim().split('.');
      return Number(whole + part.padEnd(2, '0'));
    }
    const result = F.price(cents(data.cost), cents(data.margin), data.selling ? cents(data.selling) : null);
    $('#finPriceResult').innerHTML =
      '<div class="summary"><div>Minimum selling price</div><b>' +
      money(result.target) +
      '</b></div><p>' +
      (data.selling ? 'At your selling price' : 'At the suggested price') +
      ' · Unit profit ' +
      money(result.profit) +
      ' · Margin ' +
      result.margin.toFixed(2) +
      '% · Markup ' +
      result.markup.toFixed(2) +
      '%</p>';
  }
  function assets(p) {
    const asset = record(book.finance.assets, p.asset);
    const note =
      'Planning register only. Depreciation is straight-line from the in-service month, with a full charge each month and cumulative rounding to cents. No purchase or depreciation is posted.';
    if (asset) {
      const schedule = F.schedule(asset);
      return {
        title: asset.reference + ' · ' + asset.name,
        period: schedule[0].month + ' to ' + schedule.at(-1).month,
        tools: tool('register', 'All assets', 'arrow-left') + tool('asset:' + asset.id, 'Edit asset'),
        stats: [
          ['Cost', asset.cost],
          ['Residual', asset.residual],
          ['Depreciable cost', asset.cost - asset.residual],
          ['Life', asset.months + ' months'],
        ],
        headers: ['Month', 'Opening value', 'Charge', 'Accumulated', 'Closing value'],
        numeric: [1, 2, 3, 4],
        rows: schedule.map((r) => ({
          cells: [r.month, r.value + r.charge, r.charge, r.depreciation, r.value],
        })),
        note,
      };
    }
    let cost = 0,
      charge = 0,
      depreciation = 0,
      value = 0;
    const rows = book.finance.assets.map((a) => {
      const v = F.assetAt(a, p.assetMonth);
      if (v.active) cost += a.cost;
      charge += v.charge;
      depreciation += v.depreciation;
      value += v.value;
      return {
        cells: [
          a.reference,
          a.name,
          a.date,
          a.cost,
          a.residual,
          String(a.months),
          v.active ? v.depreciation : null,
          v.active ? v.value : null,
        ],
        action: 'fin:schedule:' + a.id,
        label: 'Schedule',
      };
    });
    return {
      title: 'Fixed asset register',
      period: 'Month end ' + p.assetMonth,
      filters: filterBar(monthField('Month end', p.assetMonth)),
      stats: [
        ['Cost in service', cost],
        ['Monthly charge', charge],
        ['Accumulated', depreciation],
        ['Carrying value', value],
      ],
      headers: ['Tag', 'Asset', 'In service', 'Cost', 'Residual', 'Months', 'Accumulated', 'Value'],
      numeric: [3, 4, 6, 7],
      rows,
      actions: true,
      empty: 'Add your first asset',
      hint: 'Track equipment, vehicles and furniture with a monthly depreciation schedule.',
      cta: primary('fin:asset', 'Add asset', 'plus'),
      note: note + ' Assets entering service after this month are excluded from totals and show dashes.',
    };
  }
  function assetForm(row) {
    modal(
      row ? 'Edit asset' : 'Add fixed asset',
      pair(
        field('Asset tag', 'reference', row?.reference || '', 'required autofocus maxlength="120"'),
        field('Asset name', 'name', row?.name || '', 'required maxlength="200"'),
      ) +
        pair(
          dateField('In service', 'date', row?.date || today()),
          field(
            'Useful life in months',
            'months',
            row?.months || 36,
            'min="1" max="1200" step="1" required',
            'number',
          ),
        ) +
        pair(
          amount('Cost (' + esc(book.currency) + ')', 'cost', row ? decimal(row.cost) : ''),
          amount('Residual value', 'residual', row ? decimal(row.residual) : '0.00'),
        ) +
        info(
          'The residual value is the estimated value at the end of the useful life. This creates a schedule only and never posts to your accounts.',
        ),
      'finAsset',
      dialogButtons('Save asset', row ? remove('Asset', row.id) : ''),
    );
    modalData = { recordId: row?.id };
  }
  function ageing(p) {
    const invoice = p.ageType === 'invoice';
    // A full ledger may include future postings. Show the last posting date
    // explicitly until a user chooses a historical cutoff.
    const latest = R.lines.at(-1)?.date || today();
    const snapshot = p.cutoff?.rev === state.rev ? p.cutoff : null;
    const asOf = snapshot?.date || (latest > today() ? latest : today());
    const a = F.ageing(book, snapshot?.result || R, asOf, p.ageType);
    const buckets = F.ages
      .map((title, i) => '<div><small>' + esc(title) + '</small><b>' + number(a.totals[i]) + '</b></div>')
      .join('');
    return {
      title: invoice ? 'Receivables ageing' : 'Payables ageing',
      period: 'As at ' + asOf,
      filters:
        tabs(
          [
            ['invoice', 'Receivables'],
            ['bill', 'Payables'],
          ],
          p.ageType,
        ) +
        filterBar(dateField('As at', 'asOf', asOf)) +
        '<div class="listBar" style="flex-wrap:wrap;justify-content:space-between">' +
        buckets +
        '</div>',
      stats: [
        ['Outstanding', a.total],
        ['Past due', a.overdue],
        ['Over 90 days', a.totals[4]],
        ['No due date', a.totals[5]],
      ],
      headers: [invoice ? 'Customer' : 'Supplier', 'Reference', 'Issued', 'Due', 'Age', 'Open balance'],
      numeric: [5],
      rows: a.rows.map((r) => ({
        cells: [r.party, r.reference, r.date, r.due || '—', F.ages[r.band], r.amount],
        action: 'detail:' + r.id,
      })),
      empty: invoice ? 'No outstanding invoices' : 'No outstanding bills',
      hint: 'There is nothing open at this cutoff.',
      note: 'Age is measured from the due date. Items due on the cutoff are current. Open balances reflect payments and adjustments through that day. Selecting a row opens the current document.',
    };
  }
  function accounts(p) {
    const chart = F.accounts(R, p.accounts.from, p.accounts.to);
    const selected = chart.find((a) => a.account === p.account);
    const common = {
      filters: dates(p.accounts),
      period: dateRange(p.accounts),
      note: 'Signed balances show debits as positive and credits as negative. Debit and credit columns cover the selected period only.',
    };
    if (selected) {
      const entries = new Map(book.entries.map((e) => [e.id, e]));
      return {
        ...common,
        title: selected.account,
        tools: tool('chart', 'All accounts', 'arrow-left'),
        stats: [
          ['Opening', selected.opening],
          ['Debits', selected.debit],
          ['Credits', selected.credit],
          ['Closing', selected.balance],
        ],
        headers: ['Date', 'Transaction', 'Debit', 'Credit', 'Balance'],
        numeric: [2, 3, 4],
        rows: selected.lines.map((l) => ({
          cells: [l.date, lineName(entries.get(l.id)), l.debit || '', l.credit || '', l.balance],
          action: 'detail:' + l.id,
        })),
      };
    }
    return {
      ...common,
      title: 'Chart of accounts',
      headers: ['Account', 'Opening', 'Debits', 'Credits', 'Closing'],
      numeric: [1, 2, 3, 4],
      rows: chart.map((a, i) => ({
        cells: [a.account, a.opening, a.debit, a.credit, a.balance],
        action: 'fin:account:' + i,
        label: 'View',
      })),
      actions: true,
      note:
        'The chart includes standard accounts and accounts created by your postings. Select an account to inspect its transactions. ' +
        common.note,
    };
  }

  function confirmRemove(kind, id) {
    const labels = {
      Asset: 'asset and its schedule',
      Budget: 'monthly target',
      Statement: 'statement and its matches',
    };
    modal(
      'Remove ' + labels[kind] + '?',
      '<p>This removes this ' +
        labels[kind] +
        ' from the business. All ledger transactions remain unchanged.</p>',
      '',
      btn('close', 'Cancel') + tool('confirm' + kind + ':' + id, 'Remove', '', 'danger'),
    );
  }
  function refresh() {
    close();
    limit = 60;
    renderApp();
  }
  // Keep the local report renderer separate from ui.js's application renderer.
  function renderApp() {
    $('#content').innerHTML = render(view);
  }
  async function action(key, id) {
    const p = current();
    switch (key) {
      case 'csv':
        return output(false);
      case 'pdf':
        return output(true);
      case 'more':
        limit += 100;
        return renderApp();
      case 'tab':
        if (view === 'bank') p.bank = id;
        else p.ageType = id;
        break;
      case 'all':
        p[view === 'bank' ? 'cash' : 'accounts'] = { from: '', to: '' };
        break;
      case 'account':
        p.account = report.rows[Number(id)].cells[0];
        break;
      case 'chart':
        p.account = '';
        break;
      case 'asset':
        return assetForm(record(book.finance.assets, id));
      case 'schedule':
        p.asset = id;
        break;
      case 'register':
        p.asset = '';
        break;
      case 'budget':
        return budgetForm(p);
      case 'plan':
        return budgetForm(p, report.rows[Number(id)].source);
      case 'price':
        return priceForm();
      case 'import':
        return importIntro();
      case 'pick':
        return pick();
      case 'sample': {
        const file = await call('financeExport', {
          rows: [
            ['date', 'description', 'reference', 'amount'],
            ['2026-04-03', 'Deposit', 'RC-01', 12500],
            ['2026-04-05', 'Printing', 'TX-55', -2850],
          ],
        });
        if (file) toast('Saved ' + file);
        return;
      }
      case 'match':
        return matching(p, Number(id));
      case 'unmatch':
        return save('unmatch', { recordId: statement(p).id, index: Number(id) });
      case 'removeStatement':
      case 'removeBudget':
      case 'removeAsset':
        return confirmRemove(key.slice(6), id);
      case 'confirmStatement':
      case 'confirmBudget':
      case 'confirmAsset':
        return save('remove' + key.slice(7), { recordId: id });
      default:
        throw Error('Choose a finance tool.');
    }
    refresh();
  }
  async function form(f, data) {
    const p = current();
    switch (f.id) {
      case 'finFilter':
        if ('month' in data) p[view === 'budgets' ? 'budgetMonth' : 'assetMonth'] = data.month;
        else if ('statement' in data) p.statement = data.statement;
        else if ('asOf' in data)
          p.cutoff = { date: data.asOf, result: await call('report', { to: data.asOf }), rev: state.rev };
        else {
          if (data.from && data.to && data.from > data.to)
            throw Error('Start date must be on or before end date.');
          p[view === 'bank' ? 'cash' : 'accounts'] = data;
        }
        return refresh();
      case 'finPrice':
        return calculate(data);
      case 'finStatement':
        await save('statement', { ...data, ...modalData });
        p.statement = '';
        p.bank = 'statement';
        return refresh();
      case 'finMatch':
        return save('match', { ...data, ...modalData });
      case 'finBudget':
        await save('budget', { ...data, ...modalData });
        p.budgetMonth = data.month;
        return refresh();
      case 'finAsset':
        const editing = modalData.recordId;
        await save('asset', { ...data, ...modalData });
        if (!editing) p.asset = '';
        return refresh();
      default:
        throw Error('Choose a finance form.');
    }
  }
  return { render, action, form, headAction };
})();
