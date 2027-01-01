'use strict';

// Pure report calculations shared by Electron and the offline tests. Monetary
// inputs and outputs are integer minor units. None of these reports posts an entry.
const financeTools = (() => {
  const cash = 'Cash & bank';
  const ages = ['Not due', '1–30 days', '31–60 days', '61–90 days', '91+ days', 'No due date'];
  const prefixes = { income: 'Income · ', expense: 'Expense · ' };
  function sum(a, b) {
    if (!Number.isSafeInteger(a + b)) throw Error('Report total exceeds the exact calculation limit.');
    return a + b;
  }
  function accounts(report, from = '', to = '') {
    const chart = new Map();
    function add(account) {
      if (!chart.has(account))
        chart.set(account, { account, opening: 0, debit: 0, credit: 0, balance: 0, lines: [] });
      return chart.get(account);
    }
    for (const account of [cash, 'Accounts receivable', 'Accounts payable', 'Opening equity']) add(account);
    for (const row of report.lines) {
      const a = add(row.account);
      if (to && row.date > to) continue;
      a.balance += row.debit - row.credit;
      if (from && row.date < from) a.opening = a.balance;
      else {
        a.debit += row.debit;
        a.credit += row.credit;
        a.lines.push({ ...row, balance: a.balance });
      }
    }
    return [...chart.values()];
  }
  function ageing(book, report, asOf, type) {
    // Use the ledger's open balances at the selected cutoff. Payments, credit
    // notes and reversals after that date must not affect the ageing report.
    const totals = ages.map(() => 0);
    const rows = [];
    for (const e of book.entries) {
      const amount = report.open[e.id];
      if (e.type !== type || !amount || e.date > asOf) continue;
      const days = e.due ? (Date.parse(asOf) - Date.parse(e.due)) / 86400000 : null;
      const band = days === null ? 5 : days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
      totals[band] += amount;
      rows.push({ ...e, amount, band, days });
    }
    rows.sort((a, b) => (a.due || 'Z').localeCompare(b.due || 'Z') || a.party.localeCompare(b.party));
    return { rows, totals, total: totals.reduce(sum, 0), overdue: totals.slice(1, 5).reduce(sum, 0) };
  }
  function budgets(book, report, month) {
    const byAccount = new Map();
    for (const b of book.finance.budgets) {
      if (b.month === month) byAccount.set(prefixes[b.kind] + b.category, { ...b, actual: 0 });
    }
    for (const { account, date, debit, credit } of report.lines) {
      if (!date.startsWith(month + '-')) continue;
      const kind = Object.keys(prefixes).find((k) => account.startsWith(prefixes[k]));
      if (!kind) continue;
      if (!byAccount.has(account))
        byAccount.set(account, {
          kind,
          category: account.slice(prefixes[kind].length),
          amount: null,
          actual: 0,
        });
      byAccount.get(account).actual += kind === 'income' ? credit - debit : debit - credit;
    }
    const totals = { income: { amount: 0, actual: 0 }, expense: { amount: 0, actual: 0 } };
    const rows = [...byAccount.values()];
    for (const r of rows) {
      const t = totals[r.kind];
      t.amount = sum(t.amount, r.amount || 0);
      t.actual = sum(t.actual, r.actual);
      r.variance = r.amount == null ? null : sum(r.actual, -r.amount);
    }
    rows.sort((a, b) => b.kind.localeCompare(a.kind) || a.category.localeCompare(b.category));
    return { rows, ...totals };
  }
  function monthIndex(date) {
    return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
  }
  function periodName(index) {
    return String(Math.floor(index / 12)).padStart(4, '0') + '-' + String((index % 12) + 1).padStart(2, '0');
  }
  function assetAt(asset, month) {
    const elapsed = Math.min(asset.months, monthIndex(month) - monthIndex(asset.date) + 1);
    if (elapsed <= 0) return { active: false, depreciation: 0, charge: 0, value: 0 };
    const base = BigInt(asset.cost - asset.residual),
      life = BigInt(asset.months);
    // Round cumulative straight-line depreciation at each month end. Differencing
    // these totals distributes leftover cents without any final rounding drift.
    const total = (n) => Number((base * BigInt(n) + life / 2n) / life);
    const depreciation = total(elapsed);
    const charge =
      monthIndex(month) >= monthIndex(asset.date) + asset.months ? 0 : depreciation - total(elapsed - 1);
    return { active: true, depreciation, charge, value: asset.cost - depreciation };
  }
  function schedule(asset) {
    return Array.from({ length: asset.months }, (_, i) => {
      const month = periodName(monthIndex(asset.date) + i);
      return { month, ...assetAt(asset, month) };
    });
  }
  function reconcile(book, report, statement) {
    const all = book.finance.statements;
    const matched = new Map();
    for (const s of all) for (const r of s.rows) if (r.entryId) matched.set(r.entryId, s);
    const entries = new Map(book.entries.map((e) => [e.id, e]));
    const first = all[0]?.from || '';
    let balance = 0,
      outstanding = 0,
      earlier = 0;
    const lines = [];
    for (const l of report.lines) {
      if (l.account !== cash || (statement && l.date > statement.to)) continue;
      const e = entries.get(l.id);
      const amount = l.debit - l.credit;
      balance += amount;
      const opening =
        e.type === 'opening' || (e.type === 'reversal' && entries.get(e.against).type === 'opening');
      const batch = matched.get(e.id);
      const cleared = batch && (!statement || batch.to <= statement.to);
      if (!opening && !cleared) {
        if (e.date >= first) outstanding = sum(outstanding, amount);
        else earlier = sum(earlier, amount);
      }
      lines.push({ ...e, amount, balance, opening, batch, cleared, earlier: e.date < first });
    }
    const candidates = lines.filter((l) => !l.opening && !l.batch);
    const pending = lines.filter((l) => !l.opening && !l.cleared && !l.earlier);
    if (!statement) return { lines, candidates, pending, balance };
    const unmatched = all
      .filter((s) => s.to <= statement.to)
      .flatMap((s) => s.rows.filter((r) => !r.entryId));
    const adjustment = unmatched.reduce((n, r) => sum(n, r.amount), 0);
    const adjusted = sum(sum(statement.closing, outstanding), -adjustment);
    const difference = sum(balance, -adjusted);
    return {
      lines,
      candidates,
      pending,
      balance,
      outstanding,
      earlier,
      unmatched,
      adjustment,
      adjusted,
      difference,
    };
  }
  function price(cost, margin, selling) {
    if (
      !Number.isSafeInteger(cost) ||
      cost <= 0 ||
      !Number.isInteger(margin) ||
      margin < 0 ||
      margin >= 10000
    )
      throw Error('Use a positive price and a target margin from 0% to 99.99%.');
    const divisor = BigInt(10000 - margin);
    // Round up so a cent-denominated price always reaches the requested margin.
    const target = Number((BigInt(cost) * 10000n + divisor - 1n) / divisor);
    if (!Number.isSafeInteger(target)) throw Error('Try a smaller amount or margin.');
    if (selling == null) selling = target;
    if (!Number.isSafeInteger(selling) || selling <= 0) throw Error('Use a positive selling price.');
    const profit = selling - cost;
    return { target, profit, markup: (profit / cost) * 100, margin: (profit / selling) * 100 };
  }
  return { accounts, ageing, ages, budgets, assetAt, schedule, reconcile, cash, monthIndex, sum, price };
})();

if (typeof module !== 'undefined' && module.exports) {
  const { randomUUID } = require('node:crypto');
  const Papa = require('./vendor/papaparse.min.js');
  const check = (ok, msg) => {
    if (!ok) throw Error(msg);
  };
  const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
  const { sum } = financeTools;
  function signed(value) {
    check(typeof value === 'string', 'Enter a signed amount.');
    const s = value.trim();
    const n = require('./ledger').parseMoney(s.replace(/^[+-]/, ''));
    return s.startsWith('-') && n ? -n : n;
  }
  function parseStatement(input, currency) {
    const {
      fields: { text, day },
      parseMoney,
    } = require('./ledger');
    check(typeof input === 'string' && Buffer.byteLength(input) <= 2 * 1024 * 1024, 'Use a CSV up to 2 MiB.');
    const result = Papa.parse(input, { delimiter: ',', skipEmptyLines: 'greedy', preview: 2002 });
    check(!result.errors.length, 'Check the quoting and line breaks in the bank CSV.');
    const [head, ...records] = result.data;
    check(head && records.length > 0 && records.length <= 2000, 'Include headings and 1 to 2,000 bank rows.');
    const keys = head.map((h) => h.trim().toLowerCase());
    const allowed = ['date', 'description', 'reference', 'amount', 'debit', 'credit', 'currency'];
    check(
      keys.every((k) => allowed.includes(k)) && new Set(keys).size === keys.length,
      'Use unique headings from date, description, reference, amount, debit, credit and currency.',
    );
    const split = keys.includes('debit') || keys.includes('credit');
    check(
      keys.includes('date') &&
        (split
          ? keys.includes('debit') && keys.includes('credit') && !keys.includes('amount')
          : keys.includes('amount')),
      'Include date and either signed amount or separate debit and credit columns.',
    );
    return records.map((record, i) => {
      try {
        check(record.length === keys.length, 'The number of columns differs from the headings.');
        const get = (key) => (record[keys.indexOf(key)] || '').trim();
        const code = get('currency').toUpperCase();
        check(!keys.includes('currency') || code === currency, 'Expected ' + currency + ' currency.');
        let amount;
        if (split) {
          const debit = parseMoney(get('debit') || '0'),
            credit = parseMoney(get('credit') || '0');
          check(!debit || !credit, 'Fill either debit or credit.');
          amount = credit - debit;
        } else amount = signed(get('amount'));
        check(amount, 'Use a non-zero bank movement.');
        return {
          date: day(get('date'), 'Bank date'),
          description: text(get('description'), 'Description', 500),
          reference: text(get('reference'), 'Reference', 120),
          amount,
          entryId: '',
        };
      } catch (e) {
        throw Error('Bank CSV row ' + (i + 2) + ' · ' + e.message);
      }
    });
  }
  function normalize(book) {
    const { text, day, identifier, MAX_AMOUNT, pair } = require('./ledger').fields;
    if (book.finance === undefined) return { statements: [], budgets: [], assets: [] };
    check(object(book.finance), 'Invalid finance records.');
    const { statements, budgets, assets } = book.finance;
    for (const list of [statements, budgets, assets])
      check(
        Array.isArray(list) && list.length <= 10000 && list.every(object),
        'Invalid or excessive finance records.',
      );
    const ids = new Set(),
      refs = new Set(),
      plans = new Set(),
      links = new Set();
    function id(value) {
      const key = identifier(value, 'Record ID');
      check(!ids.has(key), 'Duplicate finance record ID.');
      ids.add(key);
      return key;
    }
    function money(n, min = 0) {
      check(Number.isSafeInteger(n) && n >= min && n <= MAX_AMOUNT, 'Invalid finance amount.');
      return n || 0;
    }
    const monthly = new Map();
    const goals = budgets.map((b) => {
      const month = text(b.month, 'Budget month', 7, true);
      day(month + '-01', 'Budget month');
      const kind = b.kind;
      check(kind === 'income' || kind === 'expense', 'Choose income or expense.');
      const category = text(b.category, 'Category', 120, true);
      const key = JSON.stringify([month, kind, category]);
      check(!plans.has(key), 'This category already has a target for the month. Edit it instead.');
      plans.add(key);
      const amount = money(b.amount);
      monthly.set(month, sum(monthly.get(month) || 0, amount));
      return { id: id(b.id), month, kind, category, amount };
    });
    let totalCost = 0;
    const register = assets.map((a) => {
      const date = day(a.date, 'In-service date');
      const name = text(a.name, 'Asset name', 200, true);
      const reference = text(a.reference, 'Asset tag', 120, true);
      const key = reference.normalize('NFC').toUpperCase();
      check(!refs.has(key), 'This asset tag is already in use.');
      refs.add(key);
      const { months } = a;
      check(
        Number.isInteger(months) &&
          months > 0 &&
          months <= 1200 &&
          financeTools.monthIndex(date) + months <= 120000,
        'Choose 1 to 1,200 months ending by December 9999.',
      );
      const cost = money(a.cost, 1),
        residual = money(a.residual);
      check(residual <= cost, 'Residual value cannot exceed cost.');
      totalCost = sum(totalCost, cost);
      return { id: id(a.id), date, name, reference, months, cost, residual };
    });
    const entries = new Map();
    if (statements.length) {
      for (const e of book.entries) {
        check(object(e), 'Expected a transaction.');
        entries.set(identifier(e.id, 'Transaction ID'), e);
      }
    }
    let previous;
    const batches = statements.map((s) => {
      const from = day(s.from, 'Start date'),
        to = day(s.to, 'End date');
      check(from <= to, 'Start date must be on or before end date.');
      const opening = money(s.opening, -MAX_AMOUNT),
        closing = money(s.closing, -MAX_AMOUNT);
      if (previous) {
        check(
          Date.parse(from) - Date.parse(previous.to) === 86400000,
          'Import consecutive, non-overlapping statements, starting the day after the last one.',
        );
        check(opening === previous.closing, 'Use the previous closing balance as the next opening balance.');
      }
      const name = text(s.name, 'Statement name', 120, true);
      check(
        Array.isArray(s.rows) && s.rows.length && s.rows.length <= 2000,
        'Use 1 to 2,000 statement rows.',
      );
      let computed = opening;
      const rows = s.rows.map((r) => {
        check(object(r), 'Invalid bank row.');
        const date = day(r.date, 'Bank date');
        check(date >= from && date <= to, 'All bank dates must be within the statement period.');
        const amount = money(r.amount, -MAX_AMOUNT);
        check(amount, 'Use a non-zero bank movement.');
        computed = sum(computed, amount);
        const entryId = r.entryId === '' ? '' : identifier(r.entryId, 'Matched transaction ID');
        if (entryId) {
          check(!links.has(entryId), 'A cash transaction can be matched only once.');
          const e = entries.get(entryId);
          check(
            e && day(e.date, 'Transaction date') <= to,
            'Match a transaction dated on or before the statement end.',
          );
          const undo = text(e.type, 'Type', 20, true) === 'reversal';
          const orig = undo ? entries.get(identifier(e.against, 'Reversed ID')) : e;
          const type = text(orig?.type, 'Type', 20, true);
          const [debit, credit] = pair(orig) || [];
          const sign = Number(debit === financeTools.cash) - Number(credit === financeTools.cash);
          check(
            type !== 'opening' && sign && orig.amount * (undo ? -sign : sign) === amount,
            'Choose a cash transaction of the same amount and direction.',
          );
          links.add(entryId);
        }
        return {
          date,
          description: text(r.description, 'Description', 500),
          reference: text(r.reference, 'Reference', 120),
          amount,
          entryId,
        };
      });
      check(computed === closing, 'Opening balance plus bank movements must equal the closing balance.');
      return (previous = { id: id(s.id), name, from, to, opening, closing, rows });
    });
    return { statements: batches, budgets: goals, assets: register };
  }
  function apply(book, data) {
    const {
      parseMoney,
      fields: { identifier },
    } = require('./ledger');
    check(object(data), 'Select a finance action.');
    const finance = normalize(book),
      { statements, budgets, assets } = finance;
    function find(list) {
      const index = list.findIndex((r) => r.id === data.recordId);
      check(index >= 0, 'This record is no longer available.');
      return index;
    }
    function save(list, row) {
      const index = data.recordId ? find(list) : list.length;
      list[index] = { id: data.recordId || randomUUID(), ...row };
    }
    switch (data.action) {
      case 'statement':
        check(!data.recordId, 'Add a new statement instead of replacing a previous one.');
        save(statements, {
          name: data.name,
          from: data.from,
          to: data.to,
          opening: signed(data.opening),
          closing: signed(data.closing),
          rows: parseStatement(data.text, book.currency),
        });
        break;
      case 'match':
      case 'unmatch': {
        const batch = statements[find(statements)];
        const row = Number.isInteger(data.index) && batch.rows[data.index];
        check(row, 'Choose a valid statement row.');
        if (data.action === 'unmatch') {
          check(row.entryId, 'This row has no match.');
          row.entryId = '';
        } else {
          check(!row.entryId, 'Remove the existing match first.');
          row.entryId = identifier(data.entryId, 'Cash transaction');
        }
        break;
      }
      case 'budget':
        save(budgets, {
          month: data.month,
          kind: data.kind,
          category: data.category,
          amount: parseMoney(data.amount),
        });
        break;
      case 'asset':
        check(/^\d{1,4}$/.test(String(data.months)), 'Enter a whole number of months.');
        save(assets, {
          date: data.date,
          name: data.name,
          reference: data.reference,
          months: Number(data.months),
          cost: parseMoney(data.cost),
          residual: parseMoney(data.residual || '0'),
        });
        break;
      case 'removeStatement':
        check(find(statements) === statements.length - 1, 'Remove the newest statement first.');
        statements.pop();
        break;
      case 'removeBudget':
        budgets.splice(find(budgets), 1);
        break;
      case 'removeAsset':
        assets.splice(find(assets), 1);
        break;
      default:
        throw Error('Unknown finance action.');
    }
    return { ...book, finance: normalize({ ...book, finance }) };
  }

  // Strings include untrusted names, references and bank descriptions. Neutralise
  // spreadsheet formulas; only integer minor-unit cells become numeric decimals.
  function encode(rows) {
    check(Array.isArray(rows) && rows.length > 0 && rows.length <= 300000, 'Select a smaller report period.');
    let bytes = 0;
    const output = rows.map((row) => {
      check(Array.isArray(row) && row.length > 0 && row.length <= 20, 'Invalid report row.');
      return row.map((cell) => {
        if (Number.isSafeInteger(cell)) {
          const n = String(Math.abs(cell)).padStart(3, '0');
          cell = (cell < 0 ? '-' : '') + n.slice(0, -2) + '.' + n.slice(-2);
        } else {
          check(typeof cell === 'string' && cell.length <= 5000, 'Invalid report text.');
          if (/^(?:['\t\r\n]|[\s\p{Cf}]*[=+@\-＝＋＠－])/u.test(cell)) cell = "'" + cell;
        }
        bytes += Buffer.byteLength(cell) + 3;
        check(bytes <= 48 * 1024 * 1024, 'Select a smaller report period.');
        return cell;
      });
    });
    return '\uFEFF' + Papa.unparse(output, { newline: '\r\n', quotes: true }) + '\r\n';
  }
  module.exports = { ...financeTools, normalize, apply, encode, parseStatement };
}
