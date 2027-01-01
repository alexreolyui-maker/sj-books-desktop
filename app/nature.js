'use strict';

// Presets are suggestions at setup. A saved set of tools belongs to just one business.
const businessNatures = (() => {
  const list = [
    ['retail', 'Retail shop or counter', 'Cashier for walk-in sales, stock and supplier orders.', 'CSP'],
    ['food', 'Restaurant, café or bakery', 'Take cash, count ingredients and track purchases.', 'CSP'],
    ['services', 'Services or freelance work', 'Quote jobs, invoice clients and track retainers.', 'IQR'],
    ['delivery', 'Wholesale or delivery', 'Confirm sales orders, dispatch goods and bill later.', 'IDQSP'],
    ['mixed', 'Shop and deliveries', 'Handle walk-ins, trade orders and deliveries in one book.', 'CIDQSP'],
    ['online', 'Online store', 'Track items, dispatch shipments and collect payments.', 'CIDSP'],
    ['trade', 'Distribution and trading', 'Manage quotations, sales orders and replenishment.', 'IDQSP'],
    [
      'contractor',
      'Construction and contracting',
      'Quote projects and track materials, suppliers and costs.',
      'IQSP',
    ],
    [
      'manufacturing',
      'Manufacturing or assembly',
      'Receive components, assemble items and dispatch orders.',
      'IDQSP',
    ],
    ['rental', 'Rental or subscription', 'Schedule repeating invoices and track recurring bills.', 'IQR'],
    ['other', 'Other or custom', 'Start with income, expenses, bills and reports. Pick any tools below.', ''],
  ];
  const names = ['cashier', 'invoices', 'deliveries', 'quotes', 'stock', 'purchases', 'repeat'];
  const codes = 'CIDQSPR';
  function defaults(type) {
    const preset = list.find((row) => row[0] === type) || list[2];
    return Object.fromEntries(names.map((name, i) => [name, preset[3].includes(codes[i])]));
  }
  return { list, names, defaults };
})();
if (typeof module === 'object') module.exports = businessNatures;
