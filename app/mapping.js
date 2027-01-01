'use strict';

// CSV is the interchange format. We do not read another application's database.
// Keep the selected file in the main process. The renderer receives a bounded
// column summary, never the original file or a set of arbitrary source rows.
const Papa = require('./vendor/papaparse.min.js');
const maxBytes = 2 * 1024 * 1024;
const maxTypes = 32;
const types = new Set(['income', 'expense', 'invoice', 'bill', 'opening']);
const targets = [
  'date',
  'amount',
  'type',
  'party',
  'reference',
  'description',
  'category',
  'due',
  'currency',
  'id',
];
const object = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function check(ok, message) {
  if (!ok) throw Error(message);
}
function typeKey(s) {
  return s.trim().normalize('NFC');
}

// Detect a separator from the headings, not the numbers. For example, a comma
// decimal in a semicolon file must not be mistaken for another column.
function delimiter(source) {
  const first = source.match(/\S[^\r\n]*/)?.[0] || '';
  check(first.length <= 32768, 'Shorten the CSV headings and try again.');
  const found = new Set();
  let inQuote = false;
  for (const ch of first) {
    if (ch === '"') inQuote = !inQuote;
    else if (!inQuote && ',;\t|'.includes(ch)) found.add(ch);
  }
  check(
    !inQuote && found.size === 1,
    'Use a heading row with commas, semicolons, tabs or pipes. Quote any separator inside a heading.',
  );
  return [...found][0];
}
function read(text) {
  check(
    typeof text === 'string' && Buffer.byteLength(text, 'utf8') <= maxBytes,
    'Choose a UTF-8 CSV file up to 2 MiB.',
  );
  check(!/[\0\uFFFD]/.test(text), 'Save the file as UTF-8 CSV and try again.');
  const source = text.replace(/^\uFEFF/, '');
  const separator = delimiter(source);
  let names,
    cursor = 0,
    line = 1;
  const rows = [];
  Papa.parse(source, {
    delimiter: separator,
    dynamicTyping: false,
    step({ data, errors, meta }) {
      const start = line;
      line += (source.slice(cursor, meta.cursor).match(/\r\n|\r|\n/g) || []).length;
      cursor = meta.cursor;
      check(!errors.length, 'Check the quotation marks near row ' + start + '.');
      if (data.length === 1 && !data[0].trim()) return;
      if (!names) {
        check(data.length >= 2 && data.length <= 128, 'Use between 2 and 128 CSV columns.');
        names = data.map(typeKey);
        check(
          names.every((n) => n.length > 0 && n.length <= 160 && !/[\x00-\x1f\x7f]/.test(n)),
          'Give every column a short, single-line heading.',
        );
        const fields = new Set(names.map((n) => n.toLowerCase()));
        check(fields.size === names.length, 'Use a different heading for each CSV column.');
        check(
          !['date', 'type', 'amount', 'against', 'items'].every((n) => fields.has(n)),
          'This looks like an SJ Books export. Use Choose CSV to keep line items and check linked entries.',
        );
        return;
      }
      check(rows.length < 2000, 'Import up to 2,000 rows at a time.');
      check(
        data.length === names.length,
        'The number of columns changes at row ' + start + '. Check separators and quotation marks.',
      );
      rows.push({ line: start, data });
    },
  });
  check(rows.length, 'Add one row per transaction below the headings.');
  return { names, rows, separator };
}

function labels(rows, i) {
  const values = new Set();
  for (const row of rows) {
    const value = typeKey(row.data[i]);
    if (!value || value.length > 64 || /[\x00-\x1f\x7f]/.test(value)) return null;
    values.add(value);
    if (values.size > maxTypes) return null;
  }
  return [...values];
}
function headers(text) {
  const { names, rows, separator } = read(text);
  return {
    separator,
    count: rows.length,
    columns: names.map((name, i) => {
      const first = rows.find((r) => r.data[i].trim())?.data[i].trim() || '';
      return {
        name,
        example: first.slice(0, 48).replace(/[\x00-\x1f\x7f]/g, ' ') + (first.length > 48 ? '…' : ''),
        values: labels(rows, i),
      };
    }),
  };
}

function typeSelector(mapping, rows, index) {
  if (index === undefined) {
    check(types.has(mapping.fixedType), 'Choose the transaction type for this file.');
    return () => mapping.fixedType;
  }
  const expected = labels(rows, index);
  check(expected, 'Choose a type column with 1 to 32 short labels and no blank values.');
  const pairs = mapping.types;
  check(
    Array.isArray(pairs) && pairs.length === expected.length,
    'Choose an SJ Books type for every source label.',
  );
  const mapped = new Map();
  for (const pair of pairs) {
    check(
      Array.isArray(pair) &&
        pair.length === 2 &&
        expected.includes(pair[0]) &&
        !mapped.has(pair[0]) &&
        types.has(pair[1]),
      'Check each type mapping. Use income, expense, invoice, bill or opening.',
    );
    mapped.set(pair[0], pair[1]);
  }
  return (row) => mapped.get(typeKey(row.data[index]));
}

function dateValue(value, format, line) {
  if (!value) return '';
  const match = /^(\d{1,4})([./-])(\d{1,2})\2(\d{1,4})$/.exec(value);
  const year = match?.[format === 'ymd' ? 1 : 4];
  const month = match?.[format === 'mdy' ? 1 : 3];
  const day = match?.[format === 'ymd' ? 4 : format === 'dmy' ? 1 : 3];
  check(
    year?.length === 4 && month.length <= 2 && day.length <= 2,
    'Check the date order at row ' + line + '. Use a four-digit year and one date format throughout.',
  );
  // Date validity, including leap years, is checked in the standard preview.
  return year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
}

// mapping.columns contains zero-based column indexes. Keep the output as text:
// csv.preview owns currency, precision, ledger rules and duplicate detection.
function transform(text, mapping) {
  check(object(mapping) && object(mapping.columns), 'Choose the source columns.');
  const { names, rows } = read(text);
  const { columns, dateFormat, amountFormat } = mapping;
  check(['ymd', 'dmy', 'mdy'].includes(dateFormat), 'Choose the source date order.');
  check(['dot', 'comma'].includes(amountFormat), 'Choose the source decimal separator.');
  const used = new Set();
  for (const [name, index] of Object.entries(columns)) {
    check(
      targets.includes(name) && Number.isInteger(index) && index >= 0 && index < names.length,
      'Choose valid CSV columns.',
    );
    check(!used.has(index), 'Each source column can be used only once.');
    used.add(index);
  }
  check(
    Object.hasOwn(columns, 'date') && Object.hasOwn(columns, 'amount'),
    'Choose the date and amount columns.',
  );
  const select = typeSelector(mapping, rows, columns.type);
  const chosen = targets.filter((k) => k === 'type' || Object.hasOwn(columns, k));
  const encode = (cells) => Papa.unparse([cells], { delimiter: ',', quotes: true, newline: '\r\n' });
  let result = encode(chosen);
  let previous = 1;
  for (const row of rows) {
    const encoded = encode(
      chosen.map((k) => {
        if (k === 'type') return select(row);
        const value = row.data[columns[k]].trim();
        if (k === 'date' || k === 'due') return dateValue(value, dateFormat, row.line);
        if (k === 'amount' && amountFormat === 'comma')
          return value.replace(/[.,]/g, (ch) => (ch === ',' ? '.' : ','));
        return value;
      }),
    );
    // A dropped notes column can contain newlines. Preserve the source row
    // numbers shown by the standard review even after ignoring that column.
    result += '\r\n'.repeat(row.line - previous) + encoded;
    previous = row.line + (encoded.match(/\r\n|\r|\n/g) || []).length;
  }
  check(
    Buffer.byteLength(result, 'utf8') <= maxBytes,
    'The mapped CSV exceeds 2 MiB. Import fewer rows at a time.',
  );
  return result;
}
module.exports = { headers, transform };
