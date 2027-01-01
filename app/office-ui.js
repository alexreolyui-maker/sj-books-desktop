'use strict';
const officeUI = (() => {
  const ctl = () => book.controls,
    opts = () => ctl().settings;
  const names = {
    note: 'Note',
    template: 'Monthly journal',
    cheque: 'Post-dated cheque',
    transfer: 'Transfer memo',
    team: 'Team contact',
  };
  const extra = (op, label, i = '', kind = '') => btn('office:' + op, label, i, kind);
  const save = (payload) => saveModule('controls', payload);
  const dollars = (name = 'amount', value = '') =>
    field(
      'Amount (' + book.currency + ')',
      name,
      value,
      'required inputmode="decimal" maxlength="32" placeholder="0.00"',
    );
  const date = (label = 'Date', value = today()) => field(label, 'date', value, 'required', 'date');
  const ref = (label = 'Reference', value = '') =>
    field(label, 'reference', value, 'required maxlength="120"');
  const reason = (label = 'Reason') => field(label, 'description', '', 'required maxlength="2000"');
  const inputs = (...parts) => `<div class="pair">${parts.join('')}</div>`;
  const panel = (title, caption, body) =>
    `<section class="card officePanel"><h3>${esc(title)}</h3>${caption ? `<p>${caption}</p>` : ''}${body}</section>`;
  const buttons = (...items) => `<div class="actions flexible">${items.join('')}</div>`;
  const scroll = (labels, rows, none = 'No records yet.') =>
    rows.length
      ? `<div class="scroll"><table><thead><tr>${labels.map((t) => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((v) => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
      : `<p class="inset fine">${esc(none)}</p>`;
  const rowsFor = (kinds) => sorted().filter((e) => kinds.includes(e.type));
  const choices = (kind) =>
    book.entries
      .filter((e) => e.type === kind && R.open[e.id] > 0)
      .map((e) => [e.id, `${e.reference} · ${e.party} · ${number(R.open[e.id])}`]);
  const series = (label, field, kind, value) =>
    `<label>${label}${select(field, [['', 'Choose a document'], ...choices(kind)], value, 'required')}</label>`;
  const hint = (text) => `<p class="fine">${text}</p>`;
  const formFooter = (label) => btn('close', 'Cancel') + submit(label);
  const required = 'required maxlength="180"';
  const fileButtons = (id) =>
    buttons(
      extra('attach:' + id, 'Attach copy', 'paperclip', 'link'),
      ...ctl()
        .files.filter((f) => f.entryId === id)
        .map((f) => extra('file:' + f.id, esc(f.name), 'download', 'link')),
    );
  function related(e) {
    const posted =
      R.open[e.id] > 0
        ? extra('adjust:' + e.id, e.type === 'invoice' ? 'Credit note' : 'Debit note', 'file-minus', 'link')
        : '';
    const ctlLink = e.offset ? info('Reversing this contra reverses both sides of the offset.') : '';
    return `${ctlLink}<div class="spread">${fileButtons(e.id)}${posted}</div>`;
  }
  function headAction(k) {
    return (
      {
        journal: extra('journal', 'New journal', 'plus', 'primary'),
        transfers:
          extra('record:cheque', 'New cheque', 'calendar') +
          extra('record:transfer', 'Record transfer', 'arrow-right-left', 'primary'),
        notes: extra('record:note', 'New note', 'plus', 'primary'),
        team: extra('record:team', 'Add contact', 'users', 'primary'),
        receipts: btn('nav:invoice', 'Invoices', 'receipt-text') + btn('nav:bill', 'Bills', 'file-text'),
        adjustments:
          extra('note:credit', 'Customer credit', 'file-minus', 'primary') +
          extra('note:debit', 'Supplier debit', 'file-minus'),
        returns:
          extra('refund:refundOut', 'Refund customer', 'arrow-up-right', 'primary') +
          extra('refund:refundIn', 'Supplier refund', 'arrow-down-left'),
        inbox: primary('office:attach', 'Add copy', 'paperclip'),
        audit: btn('office:export', 'Export CSV', 'download'),
        contra: primary('office:contra', 'New contra', 'scale'),
      }[k] || ''
    );
  }
  function registry(kinds) {
    const rows = ctl()
      .records.filter((r) => kinds.includes(r.kind))
      .reverse()
      .map((r) => [
        when(r.date),
        `<b>${esc(r.label)}</b><small class="multiline">${esc(r.kind === 'template' ? r.dr + ' → ' + r.cr : r.detail)}</small>`,
        (r.amount ? number(r.amount) + ' · ' : '') + names[r.kind],
        r.done ? 'Closed' : r.kind === 'cheque' && r.date <= today() ? 'Due' : 'Open',
        (r.kind === 'template' && !r.done
          ? extra('repeat:' + r.id, 'Review posting', 'calendar-clock', 'link')
          : '') + extra('toggle:' + r.id, r.done ? 'Reopen' : 'Close', '', 'link'),
      ]);
    return scroll(['Date', 'Description', 'Type', 'Status', 'Action'], rows);
  }
  function list(kinds) {
    const entries = rowsFor(kinds);
    return entries.length
      ? table(entries, 'entries')
      : hint('No entries yet. Posted amounts will appear in Transactions.');
  }
  function preferences() {
    const t = opts();
    const prefix = (key, label) => field(label, key, t[key], 'required maxlength="20"');
    return (
      panel(
        'Document defaults',
        'Future documents start with these numbers and payment terms. You can edit each draft before saving.',
        `<form id="officePrefs">${inputs(prefix('invoice', 'Invoice prefix'), prefix('bill', 'Bill prefix'))}
     ${inputs(prefix('delivery', 'Delivery prefix'), prefix('cash', 'Cash sale prefix'))}
     ${field('Payment terms in days', 'terms', t.terms, 'min="0" max="3650" required', 'number')}
     <label>Printed footer<textarea name="footer" maxlength="500" rows="3">${esc(t.footer)}</textarea></label>${submit('Save defaults')}</form>`,
      ) +
      panel(
        'Appearance',
        'Change the theme for this computer.',
        buttons(
          btn('desk:theme', 'Toggle light or dark', 'moon'),
          btn('nav:settings', 'Choose business tools', 'settings'),
        ),
      )
    );
  }
  function review() {
    const locked = ctl().locked,
      missing = book.entries.filter(
        (e) =>
          e.type === 'bill' && !R.reversed.includes(e.id) && !ctl().files.some((f) => f.entryId === e.id),
      );
    const checks = [
      [
        'Trial balance',
        total(R.trial, 'debit') === total(R.trial, 'credit') ? 'Balanced' : 'Review',
        'accounts',
      ],
      ['Bills without a copy', String(missing.length), 'inbox'],
      [
        'Active jobs ready to bill',
        String(book.orders.filter((o) => !o.cancelled && !o.invoiceId).length),
        'orders',
      ],
      ['Backup', state.backed ? 'Current' : 'Save a copy', 'data'],
      ['Entries dated after today', String(book.entries.filter((e) => e.date > today()).length), 'entries'],
    ];
    return (
      panel(
        'Closing checks',
        'Review this business before closing a period. Checks use all dates.',
        scroll(
          ['Check', 'Status', ''],
          checks.map(([title, status, key]) => [
            title,
            status,
            btn('nav:' + key, 'Review', 'chevron-right', 'link'),
          ]),
        ),
      ) +
      panel(
        locked ? 'Locked through ' + when(locked) : 'No locked periods',
        'The cutoff is inclusive. It protects new postings, reversals, imports, stock movements and dated documents. Anyone using this computer account can change the cutoff with a reason. Every change is logged.',
        `<form id="officeLock">${inputs(field('Lock through', 'date', locked || localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 0)), 'required', 'date'), field('Reason', 'reason', '', 'required maxlength="500"'))}${buttons(submit('Review lock', 'lock-keyhole'), locked ? extra('unlock', 'Reopen all periods', 'lock-keyhole-open', 'link') : '')}</form>`,
      ) +
      panel(
        'Closing stock',
        'Review physical quantities and valuation before recording an adjustment. Stock counts do not post money.',
        buttons(
          btn('nav:stock', 'Stock', 'package'),
          extra('closing', 'Record value adjustment', 'book-open'),
        ),
      )
    );
  }
  function inbox() {
    const missing = book.entries.filter(
      (e) => e.type === 'bill' && !R.reversed.includes(e.id) && !ctl().files.some((f) => f.entryId === e.id),
    );
    return (
      panel(
        'Document copies',
        'Attach a PDF, PNG or JPEG of up to 2 MiB. Copies are embedded in this business and its unencrypted backups. The 48 MiB book limit includes these files.',
        scroll(
          ['Added', 'File', 'Linked transaction', 'Action'],
          [...ctl().files].reverse().map((f) => {
            const e = book.entries.find((r) => r.id === f.entryId);
            return [
              when(f.date),
              extra('file:' + f.id, esc(f.name), 'download', 'link'),
              e ? btn('detail:' + e.id, esc(e.reference || nouns[e.type]), '', 'link') : 'Unassigned',
              extra('link:' + f.id, e ? 'Change link' : 'Link copy', 'paperclip'),
            ];
          }),
          'Add a copy, then link it to an existing bill or transaction.',
        ),
      ) +
      panel(
        'Missing copies',
        'Active bills without a supporting document.',
        buttons(btn('add:bill', 'New bill', 'plus')),
      ) +
      (missing.length
        ? `<section class="card">${table(missing, 'bill')}</section>`
        : info('No missing copies.'))
    );
  }
  function officePage(k) {
    switch (k) {
      case 'receipts':
        return (
          panel(
            'Settle a document',
            'Choose an invoice or a bill and record the payment against it. Use Money in or Money out for a separate cash entry.',
            buttons(
              primary('office:collect:invoice', 'Receive payment', 'hand-coins'),
              btn('office:collect:bill', 'Pay bill', 'banknote'),
              btn('add:income', 'Money in', 'arrow-down-left'),
              btn('add:expense', 'Money out', 'arrow-up-right'),
            ),
          ) + panel('Receipts and payments', '', list(['receipt', 'payment']))
        );
      case 'preferences':
        return preferences();
      case 'inbox':
        return inbox();
      case 'closebooks':
        return review();
      case 'journal':
        return (
          panel(
            'Manual journals',
            'Each posting pairs a debit with an equal credit. Use invoices and bills for customer and supplier balances.',
            list(['journal']),
          ) +
          panel(
            'Repeating journals',
            'Each monthly posting needs your approval. The next date advances after a successful save.',
            buttons(
              extra('record:template', 'New monthly journal', 'repeat-2'),
              btn('nav:reports', 'All journal lines', 'book-open'),
            ) + registry(['template']),
          )
        );
      case 'audit':
        return panel(
          'Saved changes',
          'This local history begins when you edit a book in 0.4.0. Timestamps use this computer’s time zone.',
          scroll(
            ['Date & time', 'Action', 'Detail'],
            [...ctl().audit]
              .reverse()
              .map((a) => [esc(new Date(a.at).toLocaleString('en-GB')), esc(a.event), esc(a.detail)]),
          ),
        );
      case 'transfers':
        return panel(
          'Internal transfers and post-dated cheques',
          'This is a tracking register. Transfers within the combined cash and bank balance have no net cash effect. Record a cheque payment separately once it clears, then close the reminder.',
          buttons(
            btn('nav:bank', 'Reconcile', 'landmark'),
            btn('nav:receipts', 'Record payment', 'banknote'),
          ) + registry(['transfer', 'cheque']),
        );
      case 'notes':
        return panel(
          'Review notes',
          'Keep a dated list of questions and follow-ups for this business. Close each note when you resolve it.',
          registry(['note']),
        );
      case 'team':
        return panel(
          'Team directory',
          'Keep local names, roles and contact notes. This directory grants no access. Use separate operating system accounts to keep local data private.',
          registry(['team']),
        );
      case 'adjustments':
        return panel(
          'Adjust an open balance',
          'A customer credit reduces the sale and the receivable. A supplier debit reduces the expense and the payable. Neither changes cash. For an additional charge, issue a separate invoice or bill.',
          buttons(btn('nav:invoice', 'Invoices', 'file-text'), btn('nav:bill', 'Bills', 'receipt-text')) +
            list(['credit', 'debit']),
        );
      case 'returns':
        return panel(
          'Cash refunds',
          'These entries return money on a completed cash sale or purchase. They affect cash and income or expenses. For unpaid balances use a credit or debit note.',
          list(['refundIn', 'refundOut']),
        );
      case 'contra':
        return panel(
          'Set off an invoice against a bill',
          'When the same contact owes you and you owe them, reduce both balances equally. No cash changes hands. Reversing either half cancels both.',
          list(['contraIn', 'contraOut']),
        );
      default:
        throw Error('Unknown business tool.');
    }
  }
  function journalFields(closing = false) {
    const accounts = [
      ...new Set([
        'Cash & bank',
        'Asset · Stock',
        'Asset · Equipment',
        'Asset · Accumulated depreciation',
        'Liability · Loan',
        'Equity · Owner contributions',
        'Expense · Cost of sales',
        'Expense · Depreciation',
        'Income · Sales',
        ...R.trial.map((r) => r.account).filter((a) => /^(Asset|Liability|Equity|Expense|Income) · /.test(a)),
      ]),
    ];
    const attr = 'list="accountNames" required maxlength="140"';
    return (
      inputs(
        field('Debit account', 'dr', closing ? 'Asset · Stock' : '', attr),
        field('Credit account', 'cr', closing ? 'Expense · Cost of sales' : '', attr),
      ) +
      `<datalist id="accountNames">${accounts.map((a) => `<option value="${esc(a)}"></option>`).join('')}</datalist>` +
      hint(
        'Select an account or type a new one in the same format, such as Expense · Rent. Receivables and payables are managed through their documents.',
      )
    );
  }
  function action(op, id) {
    const item = ctl().records.find((r) => r.id === id);
    const record = book.entries.find((e) => e.id === id);
    switch (op) {
      case 'attach':
        return runAttachment(id);
      case 'file':
        return output('attachment', { fileId: id });
      case 'export':
        return output('financeExport', {
          rows: [
            ['Date (UTC)', 'Event', 'Detail', 'Linked ID'],
            ...ctl().audit.map((r) => [r.at, r.event, r.detail, r.ref]),
          ],
        });
      case 'link': {
        const file = ctl().files.find((f) => f.id === id);
        modal(
          'Link document copy',
          `<label>Transaction${select('entryId', [['', 'Keep unassigned'], ...sorted().map((e) => [e.id, [nouns[e.type], e.reference, e.party, number(e.amount), when(e.date)].filter(Boolean).join(' · ')])], file.entryId)}</label>`,
          'officeLink',
          formFooter('Save link'),
        );
        modalData = { fileId: id };
        return;
      }
      case 'toggle':
        return save({ action: 'toggle', recordId: id });
      case 'record': {
        const repeat = id === 'template',
          amount = ['cheque', 'template', 'transfer'].includes(id);
        modal(
          'New ' + names[id].toLowerCase(),
          inputs(
            date(repeat ? 'First posting' : id === 'cheque' ? 'Due date' : 'Date'),
            field(
              id === 'team' ? 'Name and role' : id === 'transfer' ? 'From and to' : 'Title or reference',
              'label',
              '',
              required,
            ),
          ) +
            (amount ? dollars() : '') +
            (repeat ? journalFields() : field('Notes', 'detail', '', 'maxlength="1000"')),
          'officeRecord',
          formFooter('Save'),
          true,
        );
        modalData = { kind: id };
        return;
      }
      case 'repeat': {
        modal(
          'Post recurring journal?',
          `<div class="summary"><div><b>${esc(item.label)}</b><p>${when(item.date)}</p></div>${money(item.amount)}</div><p>Debit ${esc(item.dr)} · Credit ${esc(item.cr)}</p>` +
            ref('Journal reference', 'JR-' + item.date + '-' + (rowsFor(['journal']).length + 1)),
          'officeRepeat',
          formFooter('Post journal'),
        );
        modalData = { recordId: id, date: item.date };
        return;
      }
      case 'unlock':
        modal(
          'Reopen all periods?',
          info('This will allow entries dated in previously closed periods.') +
            field('Reason', 'reason', '', 'required maxlength="500"'),
          'officeConfirmLock',
          formFooter('Reopen periods'),
        );
        modalData = { date: '' };
        return;
      case 'collect':
        modal(
          id === 'bill' ? 'Pay a supplier' : 'Receive a payment',
          series('Open document', 'target', id),
          'officeChoose',
          formFooter('Continue'),
        );
        return;
      case 'contra':
        modal(
          'Offset balances',
          series('Customer invoice', 'invoice', 'invoice') +
            series('Supplier bill', 'bill', 'bill') +
            inputs(date(), dollars()) +
            ref() +
            reason() +
            hint('Choose the same customer and supplier. The offset cannot exceed either open balance.'),
          'officeContra',
          formFooter('Post both offsets'),
        );
        return;
      case 'journal':
      case 'closing':
        modal(
          op === 'closing' ? 'Closing stock adjustment' : 'New journal entry',
          (op === 'closing'
            ? info(
                'Enter only the difference from the current stock value. For a decrease swap debit and credit. Review the resulting balance in Reports.',
              )
            : '') +
            inputs(date(), dollars()) +
            journalFields(op === 'closing') +
            ref() +
            reason('Explanation'),
          'officePost',
          formFooter('Post journal'),
          true,
        );
        modalData = { type: 'journal' };
        return;
      case 'refund':
        modal(
          nouns[id],
          inputs(date(), dollars()) +
            field(
              id === 'refundOut' ? 'Customer' : 'Supplier',
              'party',
              '',
              'list="partyNames" required maxlength="200"',
            ) +
            ref() +
            field(
              'Category',
              'category',
              id === 'refundOut' ? 'Sales' : 'General expenses',
              'required maxlength="120"',
            ) +
            reason(),
          'officePost',
          formFooter('Record refund'),
        );
        modalData = { type: id };
        return;
      case 'adjust':
      case 'note': {
        const type = record ? (record.type === 'invoice' ? 'credit' : 'debit') : id;
        const kind = type === 'credit' ? 'invoice' : 'bill';
        modal(
          nouns[type],
          series('Open ' + kind, 'against', kind, record?.id) +
            inputs(date(), dollars()) +
            ref('Note number', saleReference(type === 'credit' ? 'CN-' : 'DN-', rowsFor([type]))) +
            reason(),
          'officePost',
          formFooter('Post note'),
        );
        modalData = { type };
        return;
      }
    }
  }
  async function runAttachment(id) {
    const changed = await call('attach', { entryId: id || '' });
    if (changed) {
      set(changed);
      close();
      render();
      if (id) detail(book.entries.find((e) => e.id === id));
      toast('Document copy saved.');
    }
  }
  async function output(method, data) {
    const file = await call(method, data);
    if (file) toast('Saved ' + file);
  }
  async function form(f, data) {
    switch (f.id) {
      case 'officeChoose':
        return edit(
          book.entries.find((e) => e.id === data.target).type === 'bill' ? 'payment' : 'receipt',
          book.entries.find((e) => e.id === data.target),
        );
      case 'officePrefs':
        return save({ ...data, action: 'settings' });
      case 'officeLink':
        return save({ ...data, ...modalData, action: 'link' });
      case 'officeRecord':
        return save({ ...data, ...modalData, action: 'record' });
      case 'officeRepeat':
        return save({ ...data, ...modalData, action: 'repeat' });
      case 'officeContra':
        return save({ ...data, action: 'contra' });
      case 'officeLock':
        modal(
          'Change period lock?',
          `<p>New postings will be blocked through <b>${when(data.date)}</b>. The previous cutoff was ${ctl().locked ? when(ctl().locked) : 'open'}.</p><p>${esc(data.reason)}</p>`,
          'officeConfirmLock',
          formFooter('Confirm lock'),
        );
        modalData = data;
        return;
      case 'officeConfirmLock':
        return save({ ...data, ...modalData, action: 'lock' });
      case 'officePost': {
        const s = await call('post', { entry: { ...data, ...modalData } });
        set(s);
        close();
        render();
        detail(book.entries.at(-1));
        return;
      }
    }
  }
  return { related, render: officePage, headAction, action, form };
})();
