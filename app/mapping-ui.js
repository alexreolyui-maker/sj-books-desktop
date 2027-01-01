'use strict';

const mappingUI = (() => {
  // Suggestions are deliberately limited to unambiguous heading matches.
  // Vendor-specific codes and date orders must be confirmed on this screen.
  const aliases = {
    date: ['date', 'transactiondate', 'docdate', 'documentdate', 'invoicedate', 'billdate', 'postingdate'],
    amount: [
      'amount',
      'total',
      'grandtotal',
      'netamount',
      'documentamount',
      'docamount',
      'totalamount',
      'documenttotal',
      'doctotal',
    ],
    type: ['type', 'doctype', 'documenttype', 'transactiontype', 'vouchertype', 'typecode'],
    party: [
      'party',
      'customer',
      'supplier',
      'customername',
      'suppliername',
      'companyname',
      'contact',
      'contactname',
      'name',
      'vendor',
      'vendorname',
      'debtorname',
      'creditorname',
    ],
    reference: [
      'reference',
      'ref',
      'refno',
      'documentno',
      'documentnumber',
      'docno',
      'invoiceno',
      'invoicenumber',
      'billno',
      'billnumber',
      'voucherno',
    ],
    description: ['description', 'notes', 'remarks', 'remark', 'memo', 'narration', 'details'],
    category: ['category', 'accountname', 'expensecategory', 'incomecategory'],
    currency: ['currency', 'currencycode', 'ccy'],
    due: ['due', 'duedate', 'paymentduedate'],
    id: ['id', 'sourceid', 'transactionid', 'documentid', 'docid', 'recordid'],
  };
  const fields = {
    date: 'Transaction date',
    amount: 'Positive amount',
    type: 'Transaction type',
    party: 'Customer or supplier',
    reference: 'Document number',
    description: 'Description',
    category: 'Category',
    due: 'Due date',
    currency: 'Currency code',
    id: 'Unique source ID',
  };
  const choices = [
    ['', 'Choose a type'],
    ['income', 'Income · already paid'],
    ['expense', 'Expense · already paid'],
    ['invoice', 'Invoice · customer owes you'],
    ['bill', 'Bill · you owe a supplier'],
    ['opening', 'Opening cash balance'],
  ];
  const separators = { ',': 'Comma', ';': 'Semicolon', '\t': 'Tab', '|': 'Pipe' };
  function button() {
    return toolCard(
      'file-up',
      'Import from another app',
      'Export one transaction per row from SQL Account or another app as UTF-8 CSV. Match columns and check duplicates before importing.',
      btn('map:choose', 'Map a CSV', 'upload'),
    );
  }
  function guess(columns, key) {
    const hits = columns.flatMap((col, i) =>
      aliases[key].includes(col.name.toLowerCase().replace(/[^a-z0-9]/g, '')) ? [String(i)] : [],
    );
    return hits.length === 1 ? hits[0] : '';
  }
  function options(labels, mapping) {
    const saved = new Map(mapping?.types || []);
    if (!labels)
      return info(
        'Use a type column with up to 32 short labels and no blanks. For a single-type report, choose one type for the whole file.',
      );
    return (
      '<div class="pair">' +
      labels
        .map((value, i) => {
          const original = value.toLowerCase();
          const suggestion = choices.some(([type]) => type === original) ? original : '';
          return `<label><span class="clip" title="${esc(value)}">${esc(value)}</span>${select('match' + i, choices, saved.get(value) || suggestion, 'required')}</label>`;
        })
        .join('') +
      '</div>'
    );
  }
  function show(source, mapping) {
    const { name, meta } = source,
      { columns, count, separator } = meta;
    const headings = columns.map(({ name }, i) => [String(i), name]);
    const selected = (key) => (mapping ? String(mapping.columns[key] ?? '') : guess(columns, key));
    const column = (key, required = false) => {
      const empty = key === 'type' ? 'One type for all rows' : required ? 'Choose a column' : 'Leave blank';
      return `<label>${fields[key]}${select('col_' + key, [['', empty], ...headings], selected(key), required ? 'required' : '')}</label>`;
    };
    const firstDate = columns[selected('date')]?.example || '';
    const order = mapping?.dateFormat || (/^\d{4}[./-]/.test(firstDate) ? 'ymd' : '');
    modal(
      'Match CSV columns',
      `<div class="summary"><div><b>${esc(name)}</b><p>${count} ${count === 1 ? 'row' : 'rows'} · ${columns.length} columns · ${separators[separator]} separated</p></div><div>${esc(book.name)}<p>${esc(book.currency)}</p></div></div>
      <div class="pair">${column('date', true)}${column('amount', true)}</div>
      <div class="pair"><label>Date order${select(
        'dateFormat',
        [
          ['', 'Choose date order'],
          ['ymd', 'Year first · 2026-03-25'],
          ['dmy', 'Day first · 25/03/2026'],
          ['mdy', 'Month first · 03/25/2026'],
        ],
        order,
        'required',
      )}</label>
      <label>Number format${select(
        'amountFormat',
        [
          ['dot', '1,234.56'],
          ['comma', '1.234,56'],
        ],
        mapping?.amountFormat || 'dot',
        'required',
      )}</label></div>
      <p id="mapExamples" class="fine multiline" aria-live="polite"></p>
      ${column('type')}<div id="mapTypes"></div>
      <p class="fine">Only map settled sales or purchases to income or expense. Leave out payments against existing invoices and bills, reversals and subtotals.</p>
      <div class="pair">${column('party')}${column('reference')}</div>
      <div class="pair">${column('description')}${column('category')}</div>
      <div class="pair">${column('due')}${column('currency')}</div>
      ${column('id')}
      ${info('Invoices and bills need a contact and document number. Use a stable source ID for each transaction. Keep one currency per file. No conversion is applied.')}`,
      'mapColumns',
      btn('close', 'Cancel') +
        btn('map:choose', 'Choose another CSV') +
        submit('Review import', 'arrow-right'),
      true,
    );
    modalData = { source };
    const form = $('#mapColumns');
    const updateSamples = () => {
      const example = (key) => columns[form.elements['col_' + key].value]?.example || '—';
      $('#mapExamples').textContent =
        'Example date · ' + example('date') + '     Amount · ' + example('amount');
    };
    const updateTypes = () => {
      const index = form.elements.col_type.value;
      $('#mapTypes').innerHTML =
        index === ''
          ? '<label>Apply to every row' +
            select('fixedType', choices, mapping?.fixedType || '', 'required') +
            '</label>'
          : options(columns[index].values, mapping);
    };
    form.elements.col_date.addEventListener('change', updateSamples);
    form.elements.col_amount.addEventListener('change', updateSamples);
    form.elements.col_type.addEventListener('change', updateTypes);
    updateSamples();
    updateTypes();
  }
  async function action(arg) {
    if (arg === 'edit') return show(modalData.source, modalData.mapping);
    if (arg === 'choose') {
      const source = await call('mapChoose');
      if (source) show(source);
    }
  }
  async function form(f, data) {
    if (f.id !== 'mapColumns') return;
    const { source } = modalData;
    const columns = {};
    for (const key of Object.keys(fields)) {
      const value = data['col_' + key];
      if (value !== '') columns[key] = Number(value);
    }
    const mapping = { columns, dateFormat: data.dateFormat, amountFormat: data.amountFormat };
    if (columns.type === undefined) mapping.fixedType = data.fixedType;
    else {
      const values = source.meta.columns[columns.type].values;
      if (!values) throw Error('Choose a column with 1 to 32 short transaction types and no blanks.');
      mapping.types = values.map((label, i) => [label, data['match' + i]]);
    }
    const result = await call('mapPreview', { token: source.token, mapping });
    preview(result);
    Object.assign(modalData, { source, mapping });
    // Keep the ordinary confirmation and one-use import token. If rows need
    // correction, return to this same mapping instead of the template import.
    $('dialog footer [data-do="preview"]')?.remove();
    $('dialog footer').insertAdjacentHTML('afterbegin', btn('map:edit', 'Edit mapping', 'arrow-left-right'));
  }
  return { button, action, form };
})();
