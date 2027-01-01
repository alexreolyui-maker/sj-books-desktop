'use strict';

// The renderer and main process build the same draft from local records. Only
// the main process encodes an email file. There is no mail client or transport.
const mailTools = (() => {
  const D = typeof module === 'object' ? require('./directory') : directoryTools;
  const labels = {
    invoice: 'Invoice',
    reminder: 'Payment reminder',
    receipt: 'Payment receipt',
    customer: 'Customer statement',
    supplier: 'Supplier statement',
    quotes: 'Quotation',
    salesorders: 'Sales order',
    orders: 'Delivery order',
    purchaseorders: 'Purchase order',
  };
  const intro = {
    invoice: 'Thank you for your business. Here are the details of your invoice.',
    reminder:
      'This is a friendly reminder about the outstanding balance below. If you have already paid, please let us know so we can check our records.',
    receipt: 'Thank you for your payment. Here is a receipt for your records.',
    customer: 'Here is your account statement. Please let us know if any entries need checking.',
    supplier:
      'Here is our statement of the amounts payable to you. Please let us know about any differences.',
    quotes: 'Thank you for your enquiry. Please review the quotation below.',
    salesorders: 'Thank you for your order. Please check the details below.',
    orders: 'Here are your delivery details. Please confirm receipt of the goods.',
    purchaseorders: 'Please review our purchase order and confirm availability.',
  };
  const assert = (value, message) => {
    if (!value) throw Error(message);
  };
  const object = (o) => o && typeof o === 'object' && !Array.isArray(o);
  const isStatement = (kind) => kind === 'customer' || kind === 'supplier';
  const known = (k) =>
    assert(typeof k === 'string' && Object.hasOwn(labels, k), 'Choose a valid email type.');
  const plain = (value) =>
    String(value || '')
      .replace(/[\r\n\t\u2028\u2029]+/g, ' ')
      .trim();
  function text(value, name, max, line = false) {
    assert(
      typeof value === 'string' && value.trim() && value.length <= max,
      'Use 1 to ' + max.toLocaleString('en-US') + ' characters for the ' + name + '.',
    );
    assert(
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) && (!line || !/[\t\r\n\u2028\u2029]/.test(value)),
      'Remove line breaks or unsupported characters from the ' + name + '.',
    );
    return value.trim().replace(/\r\n?/g, '\n');
  }
  function defaults(kind) {
    known(kind);
    return {
      subject: '{document} ' + (isStatement(kind) ? 'through {date}' : '{reference}') + ' · {business}',
      body: 'Hello {contact},\n\n' + intro[kind] + '\n\n{details}\n\nKind regards,\n{business}\n{email}',
    };
  }
  function template(input) {
    assert(object(input), 'Invalid email template.');
    const subject = text(input.subject, 'subject', 250, true);
    const body = text(input.body, 'message', 5000);
    const fields = /\{(?:business|email|document|contact|reference|date)\}/g;
    assert(
      !/[{}]/.test(subject.replace(fields, '') + body.replace(fields, '').replaceAll('{details}', '')),
      'Choose a supported placeholder. Use {details} only in the message.',
    );
    assert(body.split('{details}').length === 2, 'Include {details} exactly once in the message.');
    return { subject, body };
  }
  function normalize(book) {
    if (book.mail === undefined) return { templates: {} };
    assert(object(book.mail) && object(book.mail.templates), 'Invalid email templates.');
    const templates = {};
    for (const [kind, value] of Object.entries(book.mail.templates)) {
      known(kind);
      templates[kind] = template(value);
    }
    return { templates };
  }
  function apply(book, data) {
    const mail = normalize(book);
    known(data?.kind);
    if (data.action === 'template') mail.templates[data.kind] = template(data);
    else if (data.action === 'reset') delete mail.templates[data.kind];
    else throw Error('Choose a template action.');
    return { ...book, mail };
  }
  function localDay() {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  function money(book, n) {
    assert(Number.isSafeInteger(n), 'Check the document amounts.');
    const digits = String(Math.abs(n)).padStart(3, '0');
    return (
      book.currency +
      ' ' +
      (n < 0 ? '-' : '') +
      digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
      '.' +
      digits.slice(-2)
    );
  }
  function sources(book, kind) {
    known(kind);
    if (isStatement(kind)) return D.people(book).filter((p) => p[kind]);
    if (['invoice', 'reminder', 'receipt'].includes(kind)) {
      const reversed = new Set(book.entries.filter((e) => e.type === 'reversal').map((e) => e.against));
      const settled = new Map(),
        today = localDay();
      if (kind === 'reminder') {
        for (const e of book.entries) {
          if (['receipt', 'credit', 'contraIn'].includes(e.type) && !reversed.has(e.id))
            settled.set(e.against, (settled.get(e.against) || 0) + e.amount);
        }
      }
      return book.entries.filter(
        (e) =>
          e.type === (kind === 'receipt' ? 'receipt' : 'invoice') &&
          !reversed.has(e.id) &&
          (kind !== 'reminder' || (e.date <= today && e.amount > (settled.get(e.id) || 0))),
      );
    }
    return (kind === 'orders' ? book.orders : book.documents.filter((d) => d.kind === kind)).filter(
      (d) => !d.cancelled,
    );
  }
  function statement(book, data) {
    const { kind, party, from = '', to } = data;
    assert(typeof to === 'string' && to, 'Choose the statement end date.');
    const s = D.statement(book, { role: kind, party, from, to });
    assert(s.rows.length <= 500, 'Choose a shorter statement period with at most 500 entries.');
    const amt = (n) => money(book, n);
    const details = [
      labels[kind] + ' · ' + plain(s.party),
      (from || 'First posting') + ' to ' + to,
      'Opening balance: ' + amt(s.opening),
      ...s.rows.map((row) =>
        [
          row.date,
          row.kind,
          plain(row.document),
          row.reference !== row.document ? plain(row.reference) : '',
          row.due ? 'Due ' + row.due : '',
          (row.delta > 0 ? '+' : '') + amt(row.delta),
          'Balance ' + amt(row.balance),
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      'Increases: ' + amt(s.added),
      'Reductions: ' + amt(s.reduced),
      (kind === 'customer' ? 'Due from you: ' : 'Due to you: ') + amt(s.balance),
    ];
    return { party: s.party, date: to, reference: to, details: details.join('\n') };
  }
  function documentDetails(book, data) {
    const { kind, recordId } = data;
    const row = sources(book, kind).find((e) => e.id === recordId);
    assert(
      row,
      'Choose an active record in this business. Only open, issued invoices can receive reminders.',
    );
    const amt = (n) => money(book, n);
    const reference = plain(row.reference) || (kind === 'receipt' ? row.date : '');
    const details = [labels[kind] + ' · ' + reference, 'Date: ' + row.date];
    const invoice = ['invoice', 'reminder'].includes(kind);
    if (invoice && row.due) details.push('Due: ' + row.due);
    if (kind === 'receipt') {
      const original = book.entries.find((e) => e.id === row.against && e.type === 'invoice');
      assert(original, 'The linked invoice is unavailable.');
      details.push('Invoice: ' + plain(original.reference), 'Payment received: ' + amt(row.amount));
    } else {
      const delivery = kind === 'orders';
      if (delivery && row.address) details.push('Deliver to: ' + plain(row.address));
      if (kind !== 'reminder') {
        for (const item of row.items || []) {
          details.push(
            plain(item.description) +
              ' · ' +
              item.qty +
              (delivery ? ' units' : ' × ' + amt(item.price) + ' = ' + amt(item.qty * item.price)),
          );
        }
      }
      if (!delivery) details.push('Total: ' + amt(row.amount));
      if (invoice) {
        const reversed = new Set(book.entries.filter((e) => e.type === 'reversal').map((e) => e.against));
        const payments = book.entries
          .filter(
            (e) =>
              e.against === row.id &&
              !reversed.has(e.id) &&
              ['receipt', 'credit', 'contraIn'].includes(e.type),
          )
          .sort((a, b) => a.date.localeCompare(b.date));
        let open = row.amount;
        const names = { receipt: 'Payment', credit: 'Credit note', contraIn: 'Offset' };
        for (const e of payments) {
          open -= e.amount;
          details.push(
            [e.date, names[e.type], plain(e.reference), amt(e.amount)].filter(Boolean).join(' · '),
          );
        }
        if (kind === 'reminder') assert(open > 0, 'The invoice is settled.');
        details.push('Balance after recorded payments and adjustments: ' + amt(open));
      }
    }
    return { party: row.party, reference, date: row.date, details: details.join('\n') };
  }
  function prepare(book, data) {
    const { kind } = data || {};
    known(kind);
    const doc = isStatement(kind) ? statement(book, data) : documentDetails(book, data);
    const recipient = book.directory.contacts.find((c) => D.key(c.name) === D.key(doc.party))?.email || '';
    const item = normalize(book).templates[kind] || defaults(kind);
    const vars = {
      document: labels[kind],
      reference: doc.reference,
      contact: plain(doc.party),
      date: doc.date,
      business: plain(book.name),
      email: plain(book.email),
      details: doc.details,
    };
    const expand = (str) => str.replace(/\{([a-z]+)\}/g, (_, k) => vars[k]).trim();
    const subject = text(expand(item.subject), 'subject', 800, true);
    const body = text(expand(item.body), 'message', 100000);
    return { recipient, subject, body, party: doc.party };
  }
  return { labels, defaults, normalize, apply, sources, isStatement, prepare, text };
})();

if (typeof module === 'object') {
  function address(value) {
    const s = mailTools.text(value, 'recipient email', 254, true);
    const [name, domain, ...extra] = s.split('@');
    if (
      !domain ||
      extra.length ||
      name.length > 64 ||
      !/^[A-Za-z0-9.!#$%&'*+/=?^_{}|~-]+$/.test(name) ||
      name.startsWith('.') ||
      name.endsWith('.') ||
      name.includes('..') ||
      !domain.includes('.') ||
      domain.split('.').some((label) => !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label))
    )
      throw Error('Enter one plain email address, such as name@example.com.');
    return s;
  }
  function subjectLine(subject) {
    // Fold UTF-8 encoded words at code point boundaries, including for ASCII
    // strings that resemble mail headers. User data never becomes a raw header.
    const words = [];
    let chunk = '';
    function add() {
      words.push('=?UTF-8?B?' + Buffer.from(chunk).toString('base64') + '?=');
      chunk = '';
    }
    for (const point of subject) {
      if (Buffer.byteLength(chunk + point) > 42) add();
      chunk += point;
    }
    if (chunk) add();
    return words.join('\r\n ');
  }
  function draft(book, data) {
    const sample = mailTools.prepare(book, data);
    const { recipient = sample.recipient, subject = sample.subject, body = sample.body } = data;
    const message = mailTools.text(body, 'message', 100000).replaceAll('\n', '\r\n');
    const payload = Buffer.from(message)
      .toString('base64')
      .match(/.{1,76}/g)
      .join('\r\n');
    return [
      'X-Unsent: 1',
      'Date: ' + new Date().toUTCString().replace('GMT', '+0000'),
      'To: ' + address(recipient),
      'Subject: ' + subjectLine(mailTools.text(subject, 'subject', 800, true)),
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      payload,
      '',
    ].join('\r\n');
  }
  module.exports = { ...mailTools, draft };
}
