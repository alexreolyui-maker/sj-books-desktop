'use strict';

// Shared calculations run against one book in the renderer and in Node.
// Mutation, backup validation and CSV writing only run in the main process.
const directoryTools = (() => {
  const key = (value) => value.trim().normalize('NFC').replace(/\s+/g, ' ').toUpperCase();
  const sorted = (rows) => [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const demand = (ok, message) => {
    if (!ok) throw Error(message);
  };
  const record = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const roles = { customer: 'Customer', supplier: 'Supplier', both: 'Customer & supplier' };
  const kinds = {
    in: 'Received',
    out: 'Issued',
    count: 'Stock take',
    adjustment: 'Adjustment',
    transfer: 'Transfer',
    assemble: 'Assemble',
    opening: 'Opening stock',
  };
  const names = {
    invoice: 'Invoice',
    receipt: 'Receipt',
    bill: 'Bill',
    payment: 'Payment',
    credit: 'Credit note',
    debit: 'Debit note',
    contraIn: 'Contra',
    contraOut: 'Contra',
  };
  const customer = new Set(['invoice', 'receipt', 'credit', 'contraIn']);
  const supplier = new Set(['bill', 'payment', 'debit', 'contraOut']);
  const blank = () => ({ contacts: [], items: [], moves: [] });

  // The original ledger stores names, not contact IDs. Match like supplier
  // references, and keep the two sides separate even for the same name.
  function events(book) {
    const byId = new Map(book.entries.map((row) => [row.id, row]));
    const result = [];
    for (const row of book.entries) {
      const undo = row.type === 'reversal';
      const source = undo ? byId.get(row.against) : row;
      const role = customer.has(source.type) ? 'customer' : supplier.has(source.type) ? 'supplier' : '';
      if (!role) continue;
      const doc = source.against ? byId.get(source.against) : source;
      result.push({
        id: row.id,
        date: row.date,
        role,
        party: doc.party,
        kind: (undo ? 'Reversal · ' : '') + names[source.type],
        reference: source.reference,
        document: doc.reference,
        due: source === doc && !undo ? doc.due : '',
        delta: (undo ? -1 : 1) * (doc === source ? 1 : -1) * row.amount,
      });
    }
    return result;
  }

  function people(book) {
    const all = new Map();
    function add(name, role, saved) {
      if (!name) return;
      const k = key(name);
      let person = all.get(k);
      if (!person) {
        person = {
          name,
          customer: false,
          supplier: false,
          saved,
          linked: false,
          receivable: 0,
          payable: 0,
        };
        all.set(k, person);
      }
      if (!saved) person.linked = true;
      if (role === 'customer' || role === 'both') person.customer = true;
      if (role === 'supplier' || role === 'both') person.supplier = true;
    }
    for (const c of book.directory?.contacts || []) add(c.name, c.role, c);
    for (const row of book.entries) {
      if (customer.has(row.type) || ['income', 'refundOut'].includes(row.type))
        add(row.party, 'customer');
      if (supplier.has(row.type) || ['expense', 'refundIn'].includes(row.type))
        add(row.party, 'supplier');
    }
    for (const row of book.orders || []) add(row.party, 'customer');
    for (const row of book.documents || [])
      add(
        row.party,
        ['purchaserequests', 'purchaseorders', 'goods', 'recurringbills'].includes(row.kind)
          ? 'supplier'
          : 'customer',
      );
    for (const event of events(book)) {
      const p = all.get(key(event.party));
      p[event.role === 'customer' ? 'receivable' : 'payable'] += event.delta;
    }
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  function statement(book, { party, role, from = '', to = '' }) {
    demand(typeof party === 'string' && party.trim(), 'Select a contact.');
    demand(role === 'customer' || role === 'supplier', 'Choose a customer or supplier statement.');
    for (const v of [from, to]) {
      if (v === '') continue;
      demand(
        typeof v === 'string' &&
          /^\d{4}-\d\d-\d\d$/.test(v) &&
          !v.startsWith('0000') &&
          Number.isFinite(Date.parse(v)) &&
          new Date(v).toISOString().slice(0, 10) === v,
        'Enter valid statement dates.',
      );
    }
    demand(!from || !to || from <= to, 'Start date must be on or before the end date.');
    const k = key(party);
    const person = people(book).find((c) => key(c.name) === k);
    demand(person?.[role], 'Choose a contact in this business.');
    let opening = 0,
      balance = 0,
      added = 0,
      reduced = 0;
    const rows = [];
    for (const event of sorted(
      events(book).filter((e) => e.role === role && key(e.party) === k && (!to || e.date <= to)),
    )) {
      balance += event.delta;
      if (from && event.date < from) {
        opening = balance;
        continue;
      }
      const increase = Math.max(0, event.delta),
        decrease = Math.max(0, -event.delta);
      added += increase;
      reduced += decrease;
      rows.push({ ...event, increase, decrease, balance });
    }
    return { party: person.name, role, from, to, rows, opening, added, reduced, balance };
  }

  // Delivery and goods receipt IDs stay stable when converted to invoices
  // and bills. Suppress the new document as a second stock source.
  function documents(book) {
    const sales = new Map((book.sales || []).map((s) => [s.entryId, s.items]));
    const reversed = new Set(book.entries.filter((e) => e.type === 'reversal').map((e) => e.against));
    const map = new Map();
    const targets = new Map();
    for (const d of [
      ...(book.orders || []),
      ...(book.documents || []).filter((d) => d.kind === 'goods'),
    ]) {
      const inward = d.kind === 'goods',
        target = inward ? d.target : d.invoiceId;
      const doc = {
        id: d.id,
        date: d.date,
        reference: d.reference,
        party: d.party,
        items: d.items,
        name: inward ? 'Goods receipt' : 'Delivery',
        kind: inward ? 'in' : 'out',
        reversed: d.cancelled || reversed.has(target),
      };
      map.set(d.id, doc);
      if (target) targets.set(target, doc);
    }
    for (const e of book.entries) {
      if (targets.has(e.id)) {
        targets.get(e.id).reference += ' / ' + e.reference;
        continue;
      }
      const items =
        e.type === 'income' ? sales.get(e.id) : ['invoice', 'bill'].includes(e.type) ? e.items : null;
      if (!items?.length) continue;
      map.set(e.id, {
        id: e.id,
        date: e.date,
        reference: e.reference,
        party: e.party,
        items,
        name: names[e.type] || 'Cash sale',
        kind: e.type === 'bill' ? 'in' : 'out',
        reversed: reversed.has(e.id),
      });
    }
    return map;
  }

  function availableLines(book) {
    const taken = new Set(
      (book.directory?.moves || []).filter((m) => m.entryId).map((m) => m.entryId + ':' + m.line),
    );
    const choices = [];
    for (const doc of sorted(documents(book).values()).reverse()) {
      if (doc.reversed) continue;
      doc.items.forEach((item, line) => {
        const value = doc.id + ':' + line;
        if (!taken.has(value)) choices.push({ value, doc, line, item });
      });
    }
    return choices;
  }

  // A transfer is one atomic record. Replay in stable date order so a
  // backdated issue cannot make stock negative before a later receipt.
  function inventory(book) {
    const { items, moves } = book.directory || blank();
    const all = new Map(
      items.map((item) => [
        item.id,
        { ...item, balance: 0, locations: new Map(), last: '', low: true },
      ]),
    );
    const locations = new Map();
    function change(item, name, delta, opening) {
      const k = key(name);
      if (!locations.has(k)) locations.set(k, name);
      demand(
        !opening || !item.locations.has(k),
        'Opening stock must be the first movement at this location.',
      );
      const next = (item.locations.get(k)?.balance || 0) + delta;
      demand(next >= 0, 'Insufficient stock at ' + name + '. Check the quantity and movement dates.');
      demand(
        Number.isSafeInteger(next) && Number.isSafeInteger(item.balance + delta),
        'Stock quantity exceeds the exact calculation limit.',
      );
      item.locations.set(k, { name: locations.get(k), balance: next });
      item.balance += delta;
    }
    const history = [];
    const docs = documents(book);
    for (const m of sorted(moves)) {
      const item = all.get(m.itemId);
      const before = item.locations.get(key(m.location))?.balance || 0;
      const delta =
        m.kind === 'count' ? m.qty - before : ['out', 'transfer'].includes(m.kind) ? -m.qty : m.qty;
      for (const part of m.parts || []) {
        const component = all.get(part.itemId);
        change(component, m.location, -part.qty, false);
        component.low = component.balance <= component.minimum;
        component.last = m.date;
        history.push({
          ...m,
          itemId: component.id,
          item: component,
          kind: 'out',
          qty: part.qty,
          delta: -part.qty,
          balance: component.balance,
          assembly: item.name,
          parts: [],
        });
      }
      change(item, m.location, delta, m.kind === 'opening');
      if (m.kind === 'transfer') change(item, m.destination, m.qty, false);
      item.low = item.balance <= item.minimum;
      item.last = m.date;
      history.push({
        ...m,
        item,
        doc: docs.get(m.entryId),
        balance: item.balance,
        delta: m.kind === 'transfer' ? 0 : delta,
      });
    }
    return { items: [...all.values()], locations: [...locations.values()], history };
  }

  function normalize(book) {
    if (book.directory === undefined) return blank();
    const { text, day, identifier } = require('./ledger').fields;
    const d = book.directory;
    demand(
      record(d) && [d.contacts, d.items, d.moves].every(Array.isArray),
      'Invalid contact or stock records.',
    );
    const result = blank();
    const ids = new Set(),
      parties = new Set(),
      codes = new Set(),
      items = new Set(),
      used = new Set();
    function unique(set, value, message) {
      demand(!set.has(value), message);
      set.add(value);
    }
    function idOf(v) {
      demand(record(v), 'Invalid contact or stock record.');
      const id = identifier(v.id, 'Record ID');
      unique(ids, id, 'Duplicate contact or stock ID.');
      return id;
    }
    function field(v, name, size, required = false) {
      const value = text(v, name, size, required);
      demand(!/[\r\n\t]/.test(value), name + ' must be one line.');
      return value;
    }
    for (const c of d.contacts) {
      const id = idOf(c),
        name = field(c.name, 'Contact name', 200, true);
      unique(
        parties,
        key(name),
        'This name is already in Contacts. Edit the existing contact instead.',
      );
      demand(
        typeof c.role === 'string' && Object.hasOwn(roles, c.role),
        'Choose a valid contact type.',
      );
      const email = field(c.email, 'Email', 320);
      demand(!email || /^[^@\s]+@[^@\s]+$/.test(email), 'Enter a valid contact email.');
      result.contacts.push({
        id,
        name,
        role: c.role,
        email,
        phone: field(c.phone, 'Phone', 60),
        address: text(c.address, 'Contact address', 2000),
        notes: text(c.notes, 'Notes', 2000),
      });
    }
    for (const item of d.items) {
      const id = idOf(item),
        code = field(item.code, 'Item code', 80, true);
      unique(codes, key(code), 'This item code is already in use.');
      demand(
        Number.isSafeInteger(item.minimum) && item.minimum >= 0,
        'Enter a whole, non-negative reorder level.',
      );
      items.add(id);
      result.items.push({
        id,
        code,
        name: field(item.name, 'Item name', 200, true),
        unit: field(item.unit, 'Unit', 24, true),
        minimum: item.minimum,
        group: field(item.group, 'Group', 100),
      });
    }
    const docs = d.moves.some((m) => m?.entryId) ? documents(book) : null;
    for (const m of d.moves) {
      const id = idOf(m),
        itemId = identifier(m.itemId, 'Item ID');
      demand(items.has(itemId), 'Select an item in this business.');
      const date = day(m.date, 'Movement date');
      const { kind, qty } = m;
      demand(typeof kind === 'string' && Object.hasOwn(kinds, kind), 'Choose a movement type.');
      demand(
        Number.isSafeInteger(qty) &&
          (qty > 0 || (kind === 'adjustment' && qty < 0) || (kind === 'count' && qty === 0)),
        'Enter a positive whole quantity. Only adjustments can be negative and stock takes may be zero.',
      );
      const location = field(m.location, 'Location', 120, true);
      const destination = field(m.destination, 'Destination', 120, kind === 'transfer');
      demand(
        !destination || (kind === 'transfer' && key(location) !== key(destination)),
        'Choose a different destination for a transfer.',
      );
      const note = text(m.note, 'Reason', 500, kind === 'adjustment');
      const entryId = text(m.entryId, 'Source document', 128);
      const line = m.line ?? null;
      if (entryId) {
        const doc = docs.get(entryId);
        demand(
          doc &&
            kind === doc.kind &&
            Number.isSafeInteger(line) &&
            line >= 0 &&
            doc.items[line]?.qty === qty,
          'The movement must match a document line in this business.',
        );
        unique(used, entryId + ':' + line, 'This document line already has a movement.');
      } else demand(line === null, 'Select the source document for this line.');
      const parts = m.parts === undefined ? [] : m.parts;
      demand(
        Array.isArray(parts) &&
          (kind === 'assemble' ? parts.length > 0 && parts.length <= 100 : parts.length === 0),
        'Choose 1 to 100 components when assembling an item.',
      );
      const selected = new Set([itemId]);
      const inputs = parts.map((p) => {
        demand(
          record(p) && items.has(p.itemId) && Number.isSafeInteger(p.qty) && p.qty > 0,
          'Choose a stock component and a positive whole quantity.',
        );
        unique(selected, p.itemId, 'Use different items for the finished goods and each component.');
        return { itemId: p.itemId, qty: p.qty };
      });
      result.moves.push({
        id,
        itemId,
        date,
        kind,
        qty,
        location,
        destination,
        note,
        entryId,
        line,
        parts: inputs,
      });
    }
    if (result.moves.length) inventory({ ...book, directory: result });
    return result;
  }

  function apply(book, data) {
    demand(record(data), 'Choose a contact or stock action.');
    const { randomUUID } = require('node:crypto');
    const d = normalize(book);
    const integer = (value) => {
      if (typeof value === 'number') return value;
      demand(typeof value === 'string' && /^-?\d+$/.test(value.trim()), 'Enter a whole number.');
      return Number(value);
    };
    function upsert(list, id, value) {
      if (!id) list.push({ id: randomUUID(), ...value });
      else {
        const index = list.findIndex((r) => r.id === id);
        demand(index >= 0, 'Choose a record in this business.');
        list[index] = { id, ...value };
      }
    }
    if (data.action === 'contact') {
      const { contactId, name, role, email, phone, address, notes } = data;
      const old = d.contacts.find((c) => c.id === contactId);
      if (old && people(book).some((p) => p.saved?.id === old.id && p.linked))
        demand(
          typeof name === 'string' && key(name) === key(old.name),
          'Keep the name used on existing transactions.',
        );
      upsert(d.contacts, contactId, { name, role, email, phone, address, notes });
    } else if (data.action === 'item') {
      const { itemId, code, name, unit, group } = data;
      const old = d.items.find((i) => i.id === itemId);
      if (old && d.moves.some((m) => m.itemId === itemId || m.parts.some((p) => p.itemId === itemId)))
        demand(old.unit === unit, 'Keep the unit used for existing movements.');
      upsert(d.items, itemId, { code, name, unit, group, minimum: integer(data.minimum ?? 0) });
      if (!itemId && data.opening !== undefined && data.opening !== '' && integer(data.opening) !== 0) {
        d.moves.push({
          id: randomUUID(),
          itemId: d.items.at(-1).id,
          kind: 'opening',
          date: data.date,
          qty: integer(data.opening),
          location: data.location,
        });
      }
    } else if (data.action === 'move') {
      const { itemId, date, kind, location, destination, note, entryId } = data;
      const qty = integer(data.qty);
      const line = entryId ? integer(data.line) : null;
      if (entryId)
        demand(
          !documents(book).get(entryId)?.reversed,
          'Choose a document that has not been reversed.',
        );
      const parts = data.parts;
      demand(parts === undefined || Array.isArray(parts), 'Choose valid components.');
      d.moves.push({
        id: randomUUID(),
        itemId,
        date,
        kind,
        qty,
        location,
        destination,
        note,
        entryId,
        line,
        parts: parts?.map((p) => ({ itemId: p?.itemId, qty: integer(p?.qty) })),
      });
    } else throw Error('Unknown contact or stock action.');
    return { ...book, directory: normalize({ ...book, directory: d }) };
  }

  function exportCsv(book, data) {
    const papa = require('./vendor/papaparse.min.js');
    function safe(v) {
      return typeof v === 'string' && /^(?:['\t\r\n]|[\s\p{Cf}]*[=+@\-＝＋＠－])/u.test(v)
        ? "'" + v
        : v;
    }
    function write(columns, rows) {
      return (
        '\uFEFF' +
        papa.unparse([columns, ...rows.map((row) => row.map(safe))], {
          quotes: true,
          newline: '\r\n',
        }) +
        '\r\n'
      );
    }
    if (data.kind === 'statement') {
      const s = statement(book, data);
      const cents = (n) => {
        const digits = String(n).padStart(3, '0');
        return digits.slice(0, -2) + '.' + digits.slice(-2);
      };
      const base = [s.party, s.role, book.currency, s.from, s.to];
      return write(
        [
          'party',
          'role',
          'currency',
          'from',
          'through',
          'date',
          'type',
          'reference',
          'document',
          'due',
          'increase',
          'decrease',
          'balance',
        ],
        [
          [...base, '', 'Opening balance', '', '', '', '', '', cents(s.opening)],
          ...s.rows.map((e) => [
            ...base,
            e.date,
            e.kind,
            e.reference,
            e.document,
            e.due,
            cents(e.increase),
            cents(e.decrease),
            cents(e.balance),
          ]),
          [...base, '', 'Closing balance', '', '', '', '', '', cents(s.balance)],
        ],
      );
    }
    const { items, history } = inventory(book);
    if (data.kind === 'stock') {
      return write(
        [
          'code',
          'item',
          'group',
          'unit',
          'location',
          'on hand',
          'reorder level (all locations)',
          'low stock (all locations)',
        ],
        items.flatMap((item) =>
          (item.locations.size ? [...item.locations.values()] : [{ name: '', balance: 0 }]).map((l) => [
            item.code,
            item.name,
            item.group,
            item.unit,
            l.name,
            l.balance,
            item.minimum,
            item.low ? 'Yes' : 'No',
          ]),
        ),
      );
    }
    if (data.kind === 'moves') {
      return write(
        [
          'date',
          'code',
          'item',
          'unit',
          'movement',
          'location',
          'destination',
          'quantity',
          'change',
          'total after',
          'document',
          'line',
          'reversed document',
          'assembly',
          'note',
        ],
        history.map((m) => [
          m.date,
          m.item.code,
          m.item.name,
          m.item.unit,
          kinds[m.kind],
          m.location,
          m.destination,
          m.qty,
          m.delta,
          m.balance,
          m.doc?.reference || '',
          m.doc ? m.line + 1 : '',
          m.doc?.reversed ? 'Yes' : '',
          m.assembly || '',
          m.note,
        ]),
      );
    }
    throw Error('Unknown directory export.');
  }
  return {
    key,
    roles,
    kinds,
    people,
    statement,
    inventory,
    availableLines,
    normalize,
    apply,
    exportCsv,
  };
})();
if (typeof module === 'object') module.exports = directoryTools;
