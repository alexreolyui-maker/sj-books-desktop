'use strict';

// Read-only checks and period reports. The renderer uses the existing
// validated report IPC and native PDF save dialog. No files are uploaded.
const reviewUI = (() => {
  const F = financeTools;
  const maxRows = 3000;
  const navTo = (key, text, i = '') => btn('nav:' + key, text, i);
  const cutoff = () => (R.lines.at(-1)?.date > today() ? R.lines.at(-1).date : today());
  const total = (rows, key) => rows.reduce((amount, r) => amount + r[key], 0);
  const summary = (title, text, label, flag, action) =>
    '<tr data-do="' +
    esc(action) +
    '" tabindex="0" class="clickable">' +
    '<td style="white-space:normal"><b>' +
    esc(title) +
    '</b><small>' +
    esc(text) +
    '</small></td>' +
    '<td class="num"><span class="pill ' +
    (flag ? 'late' : 'done') +
    '">' +
    esc(label) +
    '</span></td>' +
    '<td class="num">' +
    icon('arrow-right') +
    '</td></tr>';
  function headAction(key) {
    return key === 'accountant'
      ? navTo('audit', 'Audit trail', 'history') + primary('nav:pack', 'Auditor pack', 'file-down')
      : navTo('accountant', 'Back to checks', 'arrow-left') + primary('rev:save', 'Save PDF', 'file-down');
  }
  function flagged(kind) {
    if (kind === 'future') return book.entries.filter((e) => e.date > today());
    const reversed = new Set(R.reversed);
    const seen = new Map(),
      hits = new Set();
    const key = (value) => value.trim().normalize('NFC').replace(/\s+/g, ' ').toUpperCase();
    for (const e of book.entries) {
      if (!['income', 'expense', 'receipt', 'payment'].includes(e.type) || !e.reference || reversed.has(e.id))
        continue;
      const id = JSON.stringify([e.type, e.date, key(e.party), key(e.reference), e.amount]);
      if (seen.has(id)) {
        hits.add(seen.get(id));
        hits.add(e);
      } else seen.set(id, e);
    }
    return [...hits];
  }
  function list(kind, start = 0) {
    const rows = flagged(kind),
      page = rows.slice(start, start + 50);
    const title = kind === 'future' ? 'Future postings' : 'Possible repeats';
    const notice =
      kind === 'future'
        ? 'These entries are after today. Check each date before closing the period.'
        : 'These unreversed cash entries share a reference, type, date, party and amount. Some may be intentional.';
    const html = page
      .map(
        (e) =>
          '<tr class="clickable" tabindex="0" data-do="detail:' +
          esc(e.id) +
          '">' +
          '<td>' +
          esc(e.date) +
          '</td><td>' +
          esc(nouns[e.type] || e.type) +
          '</td><td><div class="clip">' +
          esc(e.reference) +
          '</div><small class="clip">' +
          esc(e.party || e.description) +
          '</small></td><td class="num">' +
          number(e.amount) +
          '</td></tr>',
      )
      .join('');
    const move = (pos, text) => btn('rev:' + kind + ':' + pos, text);
    modal(
      title,
      '<p>' +
        esc(notice) +
        '</p><div class="scroll"><table><thead><tr><th>Date</th><th>Type</th><th>Entry</th><th class="num">' +
        esc(book.currency) +
        '</th></tr></thead><tbody>' +
        html +
        '</tbody></table></div>',
      '',
      '<small>' +
        (start + 1) +
        '–' +
        (start + page.length) +
        ' of ' +
        rows.length +
        '</small><span class="spacer"></span>' +
        (start ? move(start - 50, 'Previous') : '') +
        (start + 50 < rows.length ? move(start + 50, 'Next') : '') +
        btn('close', 'Close'),
      true,
    );
  }
  function accountant() {
    const asOf = cutoff();
    const debit = total(R.trial, 'debit'),
      credit = total(R.trial, 'credit');
    const ar = F.ageing(book, R, asOf, 'invoice'),
      ap = F.ageing(book, R, asOf, 'bill');
    const repeated = flagged('repeat').length,
      future = flagged('future').length;
    const unlinked = book.controls.files.filter((f) => !f.entryId).length;
    const notes = book.controls.records.filter((r) => r.kind === 'note' && !r.done).length;
    const deliveries = book.orders.filter((o) => !o.cancelled && !o.invoiceId).length;
    const statement = book.finance.statements.at(-1);
    const rows = [];
    function check(title, description, problem, target, warning = 'Review', success = 'Clear') {
      rows.push(summary(title, description, problem ? warning : success, problem, target));
    }
    check(
      'Trial balance',
      'Debits ' + number(debit) + ' · Credits ' + number(credit),
      debit !== credit,
      'nav:accounts',
      'Out of balance',
      'Balanced',
    );
    check(
      'Open balances',
      'Invoices ' +
        number(ar.total) +
        ' · Bills ' +
        number(ap.total) +
        '. Compared with both control accounts.',
      ar.total !== R.receivable || ap.total !== R.payable,
      'nav:ageing',
      'Difference',
      'Agrees',
    );
    const overdue = ar.overdue + ap.overdue;
    check(
      'Past due',
      'To collect ' + number(ar.overdue) + ' · To pay ' + number(ap.overdue),
      overdue > 0,
      'nav:ageing',
      'Follow up',
    );
    const dated = ar.totals[5] + ap.totals[5];
    check(
      'Missing due dates',
      number(dated) + ' outstanding without a payment deadline.',
      dated > 0,
      'nav:ageing',
    );
    check('Cash position', 'Cash and bank balance ' + number(R.cash), R.cash < 0, 'nav:bank', 'Negative');
    if (!statement)
      check(
        'Bank reconciliation',
        'No bank statement imported for comparison.',
        true,
        'nav:bank',
        'Not checked',
      );
    else {
      const b = F.reconcile(book, R, statement);
      const newerCash = R.lines.some((l) => l.account === F.cash && l.date > statement.to);
      const first = book.finance.statements[0].from;
      check(
        'Bank reconciliation',
        first +
          ' to ' +
          statement.to +
          ' · ' +
          b.unmatched.length +
          ' unmatched bank rows · ' +
          b.pending.length +
          ' outstanding cash movements · Difference ' +
          number(b.difference) +
          (newerCash ? '. Later cash movements exist.' : ''),
        !!(newerCash || b.unmatched.length || b.pending.length || b.difference),
        'nav:bank',
        'Review',
        'Matches',
      );
    }
    check(
      'Possible repeats',
      'Cash entries with the same reference, date, type, party and amount.',
      repeated > 0,
      repeated ? 'rev:repeat' : 'nav:entries',
      repeated + ' entries',
    );
    check(
      'Future dates',
      'Postings dated after ' + today() + '.',
      future > 0,
      future ? 'rev:future' : 'nav:entries',
      future + ' entries',
    );
    if (book.features.deliveries || deliveries)
      check(
        'Open deliveries',
        'Delivery orders awaiting invoicing.',
        deliveries > 0,
        'nav:orders',
        String(deliveries),
      );
    check(
      'Unlinked files',
      'Attachments still waiting for a transaction link.',
      unlinked > 0,
      'nav:inbox',
      String(unlinked),
    );
    check('Accountant notes', 'Outstanding notes for this business.', notes > 0, 'nav:notes', String(notes));
    check(
      'Backup',
      state.backup ? 'Last saved ' + when(state.backup.slice(0, 10)) : 'No backup saved yet.',
      !state.backed,
      'nav:data',
      'Back up',
      'Current',
    );
    const tools = [
      ['journal', 'Journal entries', 'notebook-pen'],
      ['accounts', 'Chart of accounts', 'book-open'],
      ['assets', 'Fixed assets', 'building-2'],
      ['budgets', 'Budgets & pricing', 'chart-column'],
      ['closebooks', 'Month end & lock', 'lock-keyhole'],
      ['notes', 'Notes', 'notebook-tabs'],
      ['adjustments', 'Credit & debit notes', 'receipt-text'],
      ['contra', 'Contra', 'scale'],
      ['reports', 'Reports', 'chart-column'],
      ['pack', 'Auditor pack', 'archive'],
    ];
    return (
      '<div class="dash"><section class="card"><div class="listBar"><div><h3>Review your books</h3><p>All postings through ' +
      esc(asOf) +
      ' · ' +
      esc(book.currency) +
      '</p></div></div><table><tbody>' +
      rows.join('') +
      '</tbody></table></section>' +
      '<div><section class="card tool"><h3>Accountant tools</h3><p>' +
      (book.controls.locked ? 'Locked through ' + esc(book.controls.locked) : 'All posting dates are open.') +
      '</p><div class="actions">' +
      tools.map((t) => navTo(...t)).join('') +
      '</div></section>' +
      info(
        'Checks help identify entries to review. Balanced books can still contain omissions or mistakes. Select a check to investigate it.',
      ) +
      '</div></div>'
    );
  }

  let snapshot;
  function build(r, from, to, chosen) {
    const entries = new Map(book.entries.map((e) => [e.id, e]));
    const journal = [];
    for (let i = 0; i < r.lines.length; i += 2) {
      const a = r.lines[i],
        b = r.lines[i + 1];
      journal.push({ e: entries.get(a.id), dr: a.account, cr: b.account });
    }
    const audit = book.controls.audit.filter((row) => {
      const date = new Date(row.at).toISOString().slice(0, 10);
      return (!from || date >= from) && date <= to;
    });
    const ar = F.ageing(book, r, to, 'invoice'),
      ap = F.ageing(book, r, to, 'bill');
    const sections = [
      ['trial', 'Closing trial balance', r.trial.length],
      ['documents', 'Open invoice and bill details', ar.rows.length + ap.rows.length],
      ['journal', 'Transaction journal', journal.length],
      ['audit', 'Change history by UTC timestamp', audit.length],
    ];
    const selected =
      chosen || Object.fromEntries(sections.map(([id, , count]) => [id, count <= maxRows / sections.length]));
    return { id: book.id, rev: state.rev, r, journal, audit, ar, ap, sections, from, to, selected };
  }
  const amountLines = (rows) =>
    rows
      .map(
        ([title, value]) =>
          '<div class="spread reportLine"><span>' + esc(title) + '</span><b>' + number(value) + '</b></div>',
      )
      .join('');
  function overview(data) {
    const { r, ar, ap } = data;
    const debit = total(r.trial, 'debit'),
      credit = total(r.trial, 'credit');
    return (
      '<div class="pair"><div><h4>Period activity</h4>' +
      amountLines([
        ['Income', r.income],
        ['Expenses', r.expense],
        ['Net profit', r.profit],
      ]) +
      '<h4>Trial balance</h4>' +
      amountLines([
        ['Debits', debit],
        ['Credits', credit],
        ['Difference', debit - credit],
      ]) +
      '</div>' +
      '<div><h4>At period end</h4>' +
      amountLines([
        ['Cash & bank', r.cash],
        ['Receivables', r.receivable],
        ['Payables', r.payable],
        ['Total assets', r.totalAssets],
        ['Total liabilities', r.totalDebts],
        ['Net assets', r.equity],
      ]) +
      '</div></div>' +
      '<h4>Outstanding by due date</h4>' +
      table(
        ['Age band', 'Receivables', 'Payables'],
        [...F.ages.map((label, i) => [label, ar.totals[i], ap.totals[i]]), ['Total', ar.total, ap.total]],
      )
    );
  }
  function table(headers, rows) {
    if (!rows.length) return '<p>No rows for this period.</p>';
    const headings = headers.map((h) => '<th style="white-space:normal">' + esc(h) + '</th>').join('');
    const body = rows
      .map(
        (row) =>
          '<tr>' +
          row
            .map((cell) => {
              const numeric = typeof cell === 'number';
              return (
                '<td style="white-space:normal;overflow-wrap:anywhere"' +
                (numeric ? ' class="num"' : '') +
                '>' +
                (numeric ? number(cell) : esc(cell)) +
                '</td>'
              );
            })
            .join('') +
          '</tr>',
      )
      .join('');
    return (
      '<table style="table-layout:fixed"><thead><tr>' +
      headings +
      '</tr></thead><tbody>' +
      body +
      '</tbody></table>'
    );
  }
  function periodLabel(d) {
    return (d.from || 'First posting') + ' to ' + d.to + ' · ' + book.currency;
  }
  function pack() {
    if (snapshot?.id !== book.id || snapshot.rev !== state.rev) snapshot = build(R, '', cutoff());
    const d = snapshot;
    const fields =
      field('From', 'from', d.from, 'max="9999-12-31"', 'date') +
      field('Through', 'to', d.to, 'required max="9999-12-31"', 'date');
    const sections = d.sections
      .map(
        ([id, name, count]) =>
          '<label class="check"><input type="checkbox" name="' +
          id +
          '" ' +
          (d.selected[id] ? 'checked' : '') +
          '>' +
          esc(name) +
          ' · ' +
          count +
          '</label>',
      )
      .join('');
    return (
      '<div class="dash"><section class="card report"><h3>Pack preview</h3><p>' +
      esc(periodLabel(d)) +
      ' · ' +
      d.journal.length +
      ' transactions</p>' +
      overview(d) +
      '</section>' +
      '<div><section class="card tool"><h3>Build your PDF</h3><form id="revPeriod">' +
      fields +
      '<h4 style="margin-top:20px">Optional detail</h4>' +
      sections +
      '<p>Row counts reflect the last preview. Select up to 3,000 rows of detail. Larger sections may start unchecked.</p>' +
      '<div class="actions">' +
      submit('Update preview', 'check') +
      btn('rev:save', 'Save PDF', 'file-down') +
      '</div>' +
      '<div class="form-error" role="alert"></div></form></section>' +
      info(
        'The summary and ageing totals are always included. Date filters apply to activity and change history. Trial and open balances include earlier activity. For larger reports use a shorter period or the CSVs in Reports.',
      ) +
      info(
        'This PDF may contain names, references and notes. Attachments are excluded. The PDF is unencrypted. Share it securely.',
        'lock-keyhole',
      ) +
      '</div></div>'
    );
  }
  async function choose(data) {
    const { from, to } = data;
    const selected = Object.fromEntries(snapshot.sections.map(([key]) => [key, !!data[key]]));
    if (from !== snapshot.from || to !== snapshot.to) {
      const result = await call('report', { from, to });
      snapshot = build(result, from, to, selected);
    } else snapshot.selected = selected;
    return snapshot;
  }
  function pages(d) {
    const { r, ar, ap, journal, audit, selected } = d;
    const include = d.sections.filter(([id]) => selected[id]);
    if (include.reduce((n, [, , count]) => n + count, 0) > maxRows)
      throw Error(
        'Select up to 3,000 detail rows. Shorten the dates or uncheck sections and export separately.',
      );
    const title = (name) =>
      '<h2>' + esc(name) + '</h2><p>' + esc(book.name) + ' · ' + esc(periodLabel(d)) + '</p>';
    const section = (name, html) => '<section style="break-before:page">' + title(name) + html + '</section>';
    const compact = (s) => (s.length > 160 ? s.slice(0, 159) + '…' : s);
    let html =
      title('Auditor pack') +
      '<p>Generated ' +
      esc(today()) +
      ' · SJ Books Preview</p>' +
      '<p>Included detail · ' +
      esc(include.map(([, name, count]) => name + ' (' + count + ')').join(', ') || 'None') +
      '</p>' +
      overview(d) +
      '<p>Prepared from local records for review. No audit opinion is expressed. Activity is for the selected period. Balances include all postings through the cutoff. Attachments are excluded.</p>';
    if (selected.trial)
      html += section(
        'Closing trial balance',
        table(
          ['Account', 'Debit', 'Credit'],
          [
            ...r.trial.map((l) => [l.account, l.debit, l.credit]),
            ['Total', total(r.trial, 'debit'), total(r.trial, 'credit')],
          ],
        ),
      );
    if (selected.documents)
      html += section(
        'Open invoices & bills',
        table(
          ['Type', 'Party', 'Reference', 'Issued', 'Due', 'Open'],
          [...ar.rows, ...ap.rows].map((e) => [
            e.type === 'invoice' ? 'Invoice' : 'Bill',
            e.party,
            e.reference,
            e.date,
            e.due || 'No date',
            e.amount,
          ]),
        ),
      );
    if (selected.journal)
      html += section(
        'Transaction journal',
        '<p>One row per posting. The final amount is debited and credited equally. An ellipsis marks a shortened description.</p>' +
          table(
            ['Date', 'Type / reference', 'Party / detail', 'Debit', 'Credit', 'Amount'],
            journal.map(({ e, dr, cr }) => [
              e.date,
              (nouns[e.type] || e.type) + ' · ' + (e.reference || e.id),
              compact([e.party, e.description].filter(Boolean).join(' · ')),
              dr,
              cr,
              e.amount,
            ]),
          ),
      );
    if (selected.audit)
      html += section(
        'Change history',
        '<p>Recorded local events by UTC timestamp, independent of posting date. This log may not cover changes made in older versions. An ellipsis marks shortened text.</p>' +
          table(
            ['When (UTC)', 'Event', 'Detail', 'Reference'],
            audit.map((a) => [
              new Date(a.at).toISOString().replace('T', ' ').slice(0, 19),
              a.event,
              compact(a.detail),
              a.ref,
            ]),
          ),
      );
    return html;
  }
  async function savePack() {
    const f = $('#revPeriod');
    if (!f.reportValidity()) return;
    const d = await choose(Object.fromEntries(new FormData(f)));
    $('#content').innerHTML = pack();
    const paper = $('#paper');
    try {
      paper.innerHTML =
        '<div class="printed report">' +
        (state.demo ? '<h4>Practice company · Sample data</h4>' : '') +
        pages(d) +
        '</div>';
      await document.fonts.ready;
      const file = await call('pdf', { label: book.name.slice(0, 45) + '-Auditor-pack-' + d.to });
      if (file) toast('Saved ' + file);
    } finally {
      paper.innerHTML = '';
    }
  }
  async function form(f, data) {
    if (f.id !== 'revPeriod') return;
    await choose(data);
    $('#content').innerHTML = pack();
  }
  function action(op, id) {
    if (op === 'save') return savePack();
    if (op === 'future' || op === 'repeat') list(op, Number(id) || 0);
  }
  return { render: (key) => (key === 'accountant' ? accountant() : pack()), headAction, form, action };
})();
