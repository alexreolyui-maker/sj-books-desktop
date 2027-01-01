'use strict';

// Run with node sales-smoke.cjs after npm ci. All business data is fictional.
// Optional SJ_CAPTURE_DIR receives example screens and PDFs. SJ_BINARY selects
// a packaged build. Tests always use an isolated profile, including on restart.
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Store } = require('./app/store');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-preview-'));
  const captures = process.env.SJ_CAPTURE_DIR && path.resolve(process.env.SJ_CAPTURE_DIR);
  const errors = [];
  let electron,
    page,
    step = 'launch';
  const start = async () => {
    electron = await _electron.launch({
      executablePath: process.env.SJ_BINARY || process.env.SJ_ELECTRON || require('electron'),
      args: [...(!process.env.SJ_BINARY ? [path.join(__dirname, 'app')] : []), '--user-data-dir=' + dir],
      timeout: 20000,
    });
    const actual = await electron.evaluate(({ app }) => app.getPath('userData'));
    assert.equal(fs.realpathSync(actual), fs.realpathSync(dir), 'Unexpected application profile');
    page = await electron.firstWindow();
    page.setDefaultTimeout(25000);
    page.on('pageerror', (err) => errors.push(err.message));
    await page.locator('#root > *').first().waitFor();
  };
  const action = (key) => page.locator('[data-do="' + key + '"]').first();
  const click = (key) => action(key).click();
  const field = (key) => page.locator('dialog[open] [name="' + key + '"]').first();
  const fill = (key, value) => field(key).fill(value);
  const submit = () => page.locator('dialog[open] [type=submit]').click();
  const doc = () => page.locator('dialog[open] #document');
  const close = async () => {
    await page.locator('dialog[open] [data-do=close]').first().click();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  };
  const shot = async (name) => {
    if (!captures) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: path.join(captures, name + '.png'),
      animations: 'disabled',
      scale: 'css',
      caret: 'hide',
    });
  };
  const totals = async (cash, profit, receivable, entries) => {
    // Read the saved book through the same read-only IPC action as a new window.
    const response = await page.evaluate(() => window.sj.invoke('init', {}));
    assert.ok(!response.error, response.error);
    const { book, report } = response.value;
    assert.equal(book.entries.length, entries);
    assert.equal(report.cash, cash);
    assert.equal(report.income, profit);
    assert.equal(report.profit, profit);
    assert.equal(report.receivable, receivable);
    assert.equal(report.payable, 0);
    assert.equal(report.lines.length, entries * 2);
    assert.equal(
      report.trial.reduce((sum, line) => sum + line.debit - line.credit, 0),
      0,
    );
    return book;
  };
  const mock = async (name, open = false) => {
    const file = path.join(dir, name);
    await electron.evaluate(
      ({ dialog }, { file, open }) => {
        if (open) dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
        else dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
      },
      { file, open },
    );
    return file;
  };
  const pdf = async (name) => {
    const file = await mock(name);
    await page.locator('dialog[open] [data-do^="pdf:"]').click();
    await page.getByText('Saved ' + name, { exact: true }).waitFor({ timeout: 45000 });
    const bytes = fs.readFileSync(file);
    assert.ok(bytes.length > 1000 && bytes.subarray(0, 5).toString() === '%PDF-');
    if (captures) fs.copyFileSync(file, path.join(captures, name));
  };
  const item = async (name, qty, price, add = false) => {
    if (add) await click('line');
    const row = page.locator('#items .itemRow').last();
    await row.locator('[name=line]').fill(name);
    await row.locator('[name=qty]').fill(String(qty));
    await row.locator('[name=price]').fill(price);
  };
  const toggle = async (invoices) => {
    await click('nav:settings');
    await page.locator('#profile [name=invoices]').setChecked(invoices);
    await page.locator('#profile [type=submit]').click();
    await page.locator('#toast:not([hidden])').waitFor();
    await action('nav:invoice').waitFor({ state: invoices ? 'visible' : 'hidden' });
  };
  try {
    if (captures) fs.mkdirSync(captures, { recursive: true });
    const s = new Store(path.join(dir, 'businesses.sqlite'));
    s.set('updates', 'no');
    s.close();
    await start();
    step = 'mixed business setup';
    await click('create');
    await fill('name', 'Juniper Bakehouse');
    await fill('start', '100.00');
    const preset = field('businessType');
    for (const [kind, wanted] of [
      ['retail', [true, false, false]],
      ['services', [false, true, false]],
      ['delivery', [false, true, true]],
      ['other', [false, false, false]],
      ['mixed', [true, true, true]],
    ]) {
      await preset.selectOption(kind);
      assert.deepEqual(
        await Promise.all(['cashier', 'invoices', 'deliveries'].map((k) => field(k).isChecked())),
        wanted,
      );
    }
    await shot('01-setup');
    await submit();
    await page.locator('.metrics').waitFor();
    const initial = await totals(10000, 0, 0, 1);
    assert.equal(initial.businessType, 'mixed');
    assert.deepEqual(initial.features, { cashier: true, invoices: true, deliveries: true });
    console.log('PASS Business presets and mixed setup');
    step = 'cashier change and underpayment';
    await click('nav:cashier');
    await click('cashSale');
    await item('Sourdough loaf', 2, '12.50');
    await item('Butter croissant', 3, '3.20', true);
    await fill('tendered', '30');
    assert.match(await page.locator('#changeLabel').innerText(), /Still due/i);
    assert.match(await page.locator('#changeDue').innerText(), /4\.60/);
    await submit();
    await page.locator('dialog .form-error:not(:empty)').waitFor();
    await totals(10000, 0, 0, 1);
    await fill('tendered', '50.00');
    assert.match(await page.locator('#changeDue').innerText(), /15\.40/);
    // Reopen the form for a clean capture after validation.
    await close();
    await click('cashSale');
    await item('Sourdough loaf', 2, '12.50');
    await item('Butter croissant', 3, '3.20', true);
    await fill('tendered', '50.00');
    await shot('02-change');
    await submit();
    assert.match(await doc().innerText(), /15\.40/);
    assert.match(await doc().innerText(), /Sourdough loaf/);
    const sale = await totals(13460, 3460, 0, 2);
    assert.equal(sale.sales.length, 1);
    assert.equal(sale.sales[0].tendered, 5000);
    assert.equal(sale.sales[0].entryId, sale.entries[1].id);
    await shot('03-receipt');
    await pdf('cash-receipt.pdf');
    await close();
    step = 'exact cash';
    await click('cashSale');
    await item('Iced latte', 1, '8.40');
    await click('exactCash');
    assert.equal(await field('tendered').inputValue(), '8.40');
    assert.match(await page.locator('#changeDue').innerText(), /0\.00/);
    await submit();
    await doc().waitFor();
    await close();
    const exact = await totals(14300, 4300, 0, 3);
    assert.equal(exact.sales.length, 2);
    assert.equal(exact.sales[1].tendered, 840);
    console.log('PASS Underpayment, cash change, receipt PDF and exact payment');
    step = 'delivery slip';
    await click('nav:orders');
    await click('newOrder');
    await fill('party', 'Fern & Finch Café');
    await fill('address', '18 Orchard Walk, Example City');
    await fill('description', 'Hand to the front counter.');
    await item('Sourdough loaf', 6, '15.50');
    await item('Cinnamon roll box', 2, '9.90', true);
    await submit();
    const slip = await doc().innerText();
    assert.match(slip, /Received by/);
    assert.match(slip, /Cinnamon roll box/);
    assert.doesNotMatch(slip, /15\.50|9\.90|112\.80|MYR|Unit price/i);
    const ready = await totals(14300, 4300, 0, 3);
    const order = ready.orders[0];
    assert.equal(order.amount, 11280);
    assert.equal(order.invoiceId, '');
    await shot('04-delivery');
    await pdf('delivery-slip.pdf');
    await close();
    step = 'invoice visibility';
    await toggle(false);
    await click('nav:orders');
    await click('order:' + order.id);
    await doc().waitFor();
    assert.equal(await action('invoiceOrder:' + order.id).count(), 0);
    await close();
    await toggle(true);
    step = 'delivery conversion';
    await click('nav:orders');
    await click('order:' + order.id);
    await click('invoiceOrder:' + order.id);
    await page.locator('form#invoiceOrder').waitFor();
    await shot('05-conversion');
    await submit();
    assert.match(await doc().innerText(), /112\.80/);
    const converted = await totals(14300, 15580, 11280, 4);
    const invoice = converted.entries.at(-1);
    assert.equal(invoice.type, 'invoice');
    assert.equal(converted.orders[0].invoiceId, invoice.id);
    assert.deepEqual(invoice.items, order.items);
    await shot('06-invoice');
    await pdf('delivery-invoice.pdf');
    await close();
    await click('nav:orders');
    await click('order:' + order.id);
    await doc().waitFor();
    assert.equal(await action('invoiceOrder:' + order.id).count(), 0);
    assert.equal(await action('voidOrder:' + order.id).count(), 0);
    await click('detail:' + invoice.id);
    await click('pay:' + invoice.id);
    await fill('amount', '50.00');
    await submit();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    const paid = await totals(19300, 15580, 6280, 5);
    assert.equal(paid.entries.at(-1).against, invoice.id);
    console.log('PASS Price-free delivery, tool settings, one conversion, invoice PDF and partial payment');
    step = 'delivery cancellation';
    await click('nav:orders');
    await click('newOrder');
    await fill('party', 'Sample Deli');
    await item('Sandwich tray', 1, '25.00');
    await submit();
    await doc().waitFor();
    const next = (await totals(19300, 15580, 6280, 5)).orders.at(-1);
    await click('voidOrder:' + next.id);
    await click('confirmVoid:' + next.id);
    await page.locator('tr.clickable').filter({ hasText: 'Cancelled' }).waitFor();
    const final = await totals(19300, 15580, 6280, 5);
    assert.equal(final.orders.length, 2);
    assert.ok(final.orders[1].cancelled);
    await click('nav:home');
    await page
      .getByText(/193\.00/)
      .first()
      .waitFor();
    await shot('07-overview');
    step = 'backup restore';
    await click('nav:data');
    const file = await mock('preview.sjbooks');
    await click('backup');
    await page.getByText(/Backup saved/).waitFor();
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.schema, 3);
    assert.deepEqual(saved.book, final);
    await mock('preview.sjbooks', true);
    await click('restore');
    await click('confirmRestore');
    await page.getByText(/Restored as/).waitFor();
    const restored = await totals(19300, 15580, 6280, 5);
    assert.notEqual(restored.id, final.id);
    assert.deepEqual({ ...restored, id: final.id, name: final.name }, final);
    step = 'relaunch and restored book isolation';
    await electron.close();
    await start();
    await page.locator('.metrics').waitFor();
    assert.deepEqual(await totals(19300, 15580, 6280, 5), restored);
    await click('nav:cashier');
    await click('detail:' + restored.sales[1].entryId);
    await click('reverse:' + restored.sales[1].entryId);
    await fill('description', 'Duplicate at checkout');
    await submit();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    await totals(18460, 14740, 6280, 6);
    await click('switcher');
    await click('switch:' + final.id);
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    assert.deepEqual(await totals(19300, 15580, 6280, 5), final);
    assert.deepEqual(errors, []);
    console.log('PASS Delivery cancellation, backup, independent restore, reopening and cash sale reversal');
    console.log('SALES SMOKE OK');
  } catch (err) {
    console.error('Failed during ' + step, err);
    if (page) {
      console.error(
        await page
          .locator('dialog .form-error, #toast')
          .allTextContents()
          .catch(() => []),
      );
      await shot('failure').catch(() => {});
    }
    if (errors.length) console.error(errors);
    process.exitCode = 1;
  } finally {
    if (electron) await electron.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}
run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
