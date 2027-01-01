'use strict';

// Run with node directory-smoke.cjs. Uses a temporary local business and
// intercepts Save dialogs so the user's real books and documents stay untouched.
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store, newBook } = require('./app/store');
const ledger = require('./app/ledger');
const directory = require('./app/directory');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-directory-'));
  let app, page;
  const errors = [];
  const action = (key) =>
    page
      .locator('[data-do="' + key + '"]')
      .first()
      .click();
  const input = (name) => page.locator('dialog [name="' + name + '"]').first();
  const fill = (name, text) => input(name).fill(text);
  const select = (name, value) => input(name).selectOption(value);
  const submit = async () => {
    await page.locator('dialog [type=submit]').click();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  };
  const close = () => page.locator('dialog [data-do=close]').first().click();
  const mock = async (key, name) => {
    const file = path.join(dir, name);
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ filePath: file, canceled: false });
    }, file);
    await action(key);
    await page.getByText('Saved ' + name, { exact: true }).waitFor();
    return fs.readFileSync(file);
  };
  try {
    const s = new Store(path.join(dir, 'businesses.sqlite'));
    s.set('updates', 'no');
    const party = 'Birch & Co.';
    const sample = newBook({ name: 'Fictional Lamp Store', businessType: 'mixed', currency: 'MYR' });
    s.insert(
      ledger.appendMany(sample, [
        {
          date: '2026-06-04',
          type: 'invoice',
          id: 'I',
          party,
          reference: 'INV-22',
          amount: 2400,
          items: [{ description: 'Reading lamp', qty: 2, price: 1200 }],
        },
        {
          date: '2026-06-06',
          type: 'receipt',
          id: 'R',
          against: 'I',
          amount: 400,
          reference: 'REC-31',
        },
        { date: '2026-06-08', type: 'bill', id: 'B', party, reference: 'BILL-11', amount: 3000 },
      ]),
    );
    s.close();
    app = await _electron.launch({
      executablePath: process.env.SJ_ELECTRON || require('electron'),
      args: [path.join(__dirname, 'app'), '--user-data-dir=' + dir],
    });
    assert.equal(
      fs.realpathSync(await app.evaluate(({ app }) => app.getPath('userData'))),
      fs.realpathSync(dir),
    );
    page = await app.firstWindow();
    page.setDefaultTimeout(3800);
    page.on('pageerror', (e) => errors.push(e.message));
    await action('nav:contacts');
    await action('dir:person:0');
    await action('dir:contact:0');
    await fill('notes', 'Do not print this');
    await fill('email', 'sample@example.invalid');
    await submit();
    await action('dir:person:0');
    await action('dir:statement:0:customer');
    await fill('from', '2026-06-05');
    const statement = await page.locator('#dirStatement').innerText();
    assert.match(statement, /24\.00/);
    assert.match(statement, /20\.00/);
    assert.doesNotMatch(statement, /Do not print|BILL-11/);
    const csv = (await mock('dir:export:statement', 'statement.csv')).toString();
    assert.match(csv, /REC-31/);
    assert.doesNotMatch(csv, /Do not print|BILL-11/);
    assert.equal((await mock('dir:pdf', 'statement.pdf')).subarray(0, 5).toString(), '%PDF-');
    await page.locator('dialog [data-do="dir:person:0"]').click();
    await action('dir:statement:0:supplier');
    assert.match(await page.locator('#dirStatement').innerText(), /BILL-11/);
    await close();
    console.log('PASS Contact details, dated statements, PDF and CSV');
    await action('nav:stock');
    await action('dir:item');
    await fill('code', 'L-1');
    await fill('name', 'Reading lamp');
    await fill('group', 'Lights');
    await fill('minimum', '8');
    await fill('opening', '10');
    await fill('date', '2026-06-01');
    await submit();
    await action('nav:moves');
    await action('dir:move');
    await select('source', 'I:0');
    assert.equal(await input('kind').inputValue(), 'out');
    assert.equal(await input('qty').inputValue(), '2');
    await submit();
    await action('dir:move');
    assert.equal(await input('source').count(), 0);
    await select('kind', 'transfer');
    await fill('destination', 'Front');
    await fill('qty', '4');
    await submit();
    await action('dir:move');
    await select('kind', 'count');
    await fill('location', 'Front');
    await fill('qty', '3');
    await submit();
    const moves = (await mock('dir:export:moves', 'moves.csv')).toString();
    assert.match(moves, /INV-22/);
    assert.match(moves, /Transfer/);
    await page.locator('#content [data-do="nav:stock"]').click();
    await page.getByText('Low stock', { exact: true }).waitFor();
    const stock = (await mock('dir:export:stock', 'stock.csv')).toString();
    assert.match(stock, /Front/);
    const { book, report } = (await page.evaluate(() => window.sj.invoke('init', {}))).value;
    assert.equal(report.receivable, 2000);
    assert.equal(report.payable, 3000);
    assert.equal(directory.inventory(book).items[0].balance, 7);
    assert.deepEqual(errors, []);
    console.log(
      'PASS Opening stock, document link, transfer, count, low stock, exports and ledger isolation',
    );
  } catch (e) {
    if (page)
      console.error(
        errors,
        await page
          .locator('body')
          .innerText()
          .catch(() => ''),
      );
    throw e;
  } finally {
    if (app) await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
