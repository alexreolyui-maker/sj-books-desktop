'use strict';

const mailUI = (() => {
  const M = mailTools;
  const tool = (op, label, iconName = '', cl = '') => btn('mail:' + op, label, iconName, cl);
  const groups = [
    ['Billing', ['invoice', 'reminder', 'receipt']],
    ['Statements', ['customer', 'supplier']],
    ['Orders & quotations', ['quotes', 'salesorders', 'orders', 'purchaseorders']],
  ];
  const footer = (label) => btn('close', 'Cancel') + submit(label, 'arrow-right');
  const bodyField = (name, value, max) =>
    '<label>' +
    name +
    '<textarea name="body" rows="11" required maxlength="' +
    max +
    '">' +
    esc(value) +
    '</textarea></label>';
  function headAction() {
    return btn('nav:contacts', 'Contacts', 'users');
  }
  function render() {
    const custom = book.mail.templates;
    const cards = groups
      .map(
        ([name, kinds]) =>
          '<h4 style="margin-top:20px">' +
          name +
          '</h4><div class="actions">' +
          kinds.map((k) => tool('start:' + k, M.labels[k], 'file-text')).join('') +
          '</div>',
      )
      .join('');
    const choices = Object.entries(M.labels).map(([k, name]) => [k, name + (custom[k] ? ' · Custom' : '')]);
    return (
      '<div class="dash"><section class="card tool"><h3>Draft a message</h3>' +
      '<p>Choose a document or statement for one contact. Review the address, subject and message before saving.</p>' +
      cards +
      info(
        'SJ Books creates plain text on this device. Send from your own email app. To include a PDF, save it separately and attach it there.',
      ) +
      '</section><div><section class="card tool"><h3>Email templates</h3><p>Personalise the wording for ' +
      esc(book.name) +
      '. Templates are saved in this business and included in backups.</p><form id="mailType"><label>Message type' +
      select('kind', choices, 'invoice', 'style="max-width:100%"') +
      '</label><div class="actions">' +
      submit('Edit template', 'pencil') +
      '</div></form></section>' +
      info(
        'A saved .eml file contains unencrypted contact and financial details. Some email apps open these files in read-only mode. You can also copy the text into a new message.',
        'lock-keyhole',
      ) +
      '</div></div>'
    );
  }
  function related(e) {
    if (!['invoice', 'receipt'].includes(e.type) || R.reversed.includes(e.id)) return '';
    return (
      '<div class="actions" style="margin:12px 0">' +
      tool('draft:' + e.type + ':' + e.id, 'Draft email', 'file-text') +
      (e.type === 'invoice' && e.date <= today() && R.open[e.id] > 0
        ? tool('draft:reminder:' + e.id, 'Payment reminder')
        : '') +
      '</div>'
    );
  }
  function template(kind, reset = false) {
    const t = (!reset && book.mail.templates[kind]) || M.defaults(kind);
    modal(
      M.labels[kind] + ' template',
      '<p>Available placeholders are {contact}, {business}, {email}, {document}, {reference} and {date}.</p>' +
        field('Subject', 'subject', t.subject, 'required maxlength="250"') +
        bodyField('Message', t.body, 5000) +
        info(
          'Include {details} once in the message for the document or statement figures. Keep customer-specific information out of this shared wording.',
        ),
      'mailTemplate',
      tool('default:' + kind, 'Load default', '', 'link') +
        '<span class="spacer"></span>' +
        footer('Save template'),
      true,
    );
    modalData = { kind };
  }
  function options(query) {
    const target = $('#mailOptions');
    const q = query.trim().toLowerCase();
    const matches = modalData.choices.filter((c) => c[1].toLowerCase().includes(q));
    const options = [['', 'Select one'], ...matches.slice(0, 150)];
    target.innerHTML = select('source', options, '', 'required style="max-width:100%"');
    $('#mailMatches').textContent =
      matches.length > 150
        ? 'Showing 150 of ' + matches.length + '. Narrow the search.'
        : matches.length + (matches.length === 1 ? ' match' : ' matches');
  }
  function start(kind) {
    const statement = M.isStatement(kind);
    const rows = M.sources(book, kind);
    if (!rows.length) {
      modal(
        M.labels[kind],
        empty(
          'file-text',
          'No matching records',
          kind === 'reminder'
            ? 'Only issued invoices with an open balance can receive a reminder.'
            : statement
              ? 'Add a contact with the right role, or record a document first.'
              : 'Create the document first. Cancelled and reversed records are excluded.',
        ),
        '',
        btn('close', 'Close'),
      );
      return;
    }
    if (!statement) rows.sort((a, b) => b.date.localeCompare(a.date));
    const choices = rows.map((r, i) =>
      statement
        ? [String(i), r.name]
        : [
            String(i),
            [
              r.date,
              r.reference || M.labels[kind],
              r.party,
              kind === 'orders' ? '' : number(kind === 'reminder' ? R.open[r.id] : r.amount),
            ]
              .filter(Boolean)
              .join(' · '),
          ],
    );
    const dates = statement
      ? '<div class="pair">' +
        field('From', 'from', '', 'max="9999-12-31"', 'date') +
        field('Through', 'to', today(), 'required max="9999-12-31"', 'date') +
        '</div>' +
        info(
          'Leave the start blank for all history. A statement includes one contact and one side of the account. Check that any contacts sharing a name are the same person.',
        )
      : '';
    modal(
      M.labels[kind],
      field('Search', 'mailSearch', '', 'autofocus placeholder="Contact or reference"') +
        '<label>' +
        (statement ? 'Contact' : 'Document') +
        '<span id="mailOptions"></span></label><small id="mailMatches"></small>' +
        dates,
      'mailPick',
      footer('Review draft'),
      true,
    );
    modalData = { choices, rows, kind };
    options('');
  }
  document.addEventListener('input', (e) => {
    if (e.target.closest('#mailPick') && e.target.name === 'mailSearch') options(e.target.value);
  });
  function compose(source) {
    const item = M.prepare(book, source);
    modal(
      'Review email draft',
      '<p><b>' +
        esc(M.labels[source.kind]) +
        '</b> · ' +
        esc(item.party) +
        '</p>' +
        field(
          'Recipient',
          'recipient',
          item.recipient,
          'required maxlength="254" placeholder="name@example.com"',
          'email',
        ) +
        field('Subject', 'subject', item.subject, 'required maxlength="800"') +
        bodyField('Message', item.body, 100000) +
        info(
          'Verify the recipient and figures. This saves a plain-text .eml draft without attachments. Nothing is sent. Edits here apply only to this draft.',
        ),
      'mailCompose',
      tool('copy', 'Copy message') +
        '<span class="spacer"></span>' +
        btn('close', 'Close') +
        submit('Save .eml', 'download'),
      true,
    );
    modalData = { ...source };
  }
  async function action(op, arg, id) {
    switch (op) {
      case 'start':
        return start(arg);
      case 'draft':
        return compose({ kind: arg, recordId: id });
      case 'default':
        return template(arg, true);
      case 'copy': {
        const area = $('#mailCompose [name=body]');
        area.focus();
        area.select();
        try {
          await navigator.clipboard.writeText(area.value);
          toast('Message copied. Paste it in your email app.');
        } catch {
          toast('Message selected. Press Ctrl+C or Command+C to copy.');
        }
        return;
      }
      default:
        throw Error('Choose an email action.');
    }
  }
  async function form(f, data) {
    switch (f.id) {
      case 'mailType':
        return template(data.kind);
      case 'mailTemplate': {
        const { kind } = modalData;
        const defaults = M.defaults(kind);
        const reset = data.subject === defaults.subject && data.body === defaults.body;
        await saveModule('mail', {
          action: reset ? 'reset' : 'template',
          kind,
          subject: data.subject,
          body: data.body,
        });
        toast('Template saved for this business.');
        return;
      }
      case 'mailPick': {
        const { rows, kind } = modalData;
        const row = rows[data.source];
        if (!row) throw Error('Choose a record.');
        return compose(
          M.isStatement(kind)
            ? { kind, party: row.name, from: data.from, to: data.to }
            : { kind, recordId: row.id },
        );
      }
      case 'mailCompose': {
        const file = await call('saveDraft', { ...modalData, ...data });
        if (file) toast('Saved ' + file);
        return;
      }
    }
  }
  return { render, headAction, related, action, form };
})();
