'use strict';

// Offline Electron exercise with an isolated business and simulated save dialogs.
// Run from the checkout with node documents-smoke.cjs after installing development packages.
const { _electron } = require('playwright-core');
const { Store, newBook } = require('./app/store');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-documents-'));
  const errors = [];
  let electron, page;
  try {
    const s = new Store(path.join(dir, 'businesses.sqlite'));
    try {
      s.set('updates', 'no');
      s.insert(
        newBook({
          name: 'Paper Birch',
          currency: 'MYR',
          businessType: 'mixed',
          features: { cashier: true, invoices: true, deliveries: true },
          tools: { quotes: true, purchases: true, repeat: true, stock: true },
        }),
      );
    } finally {
      s.close();
    }

    electron = await _electron.launch({
      executablePath: process.env.SJ_ELECTRON || require('electron'),
      args: [path.join(__dirname, 'app'), '--user-data-dir=' + dir],
    });
    const actual = await electron.evaluate(({ app }) => app.getPath('userData'));
    assert.equal(fs.realpathSync(actual), fs.realpathSync(dir));
    page = await electron.firstWindow();
    page.setDefaultTimeout(5500);
    page.on('pageerror', (error) => errors.push(error.message));
    await page.locator('#root > *').first().waitFor();
    const button = (key) => page.locator('[data-do="' + key + '"]:visible').first();
    const click = (key) => button(key).click();
    const field = (name) => page.locator('dialog[open] [name="' + name + '"]').first();
    const submit = async () => {
      await page.locator('dialog[open] [type=submit]').click();
      await page.locator('dialog[open] form').waitFor({ state: 'hidden' });
    };
    const close = async () => {
      await page.locator('dialog[open] [data-do="close"]').first().click();
      await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    };
    const view = async (key) => {
      if (!(await button('nav:' + key).count())) await click('nav:moretools');
      await click('nav:' + key);
      await page.locator('#docsRows').waitFor();
    };
    const doc = page.locator('dialog[open] #document');
    const check = async (text) => {
      await doc.waitFor();
      assert.match(await doc.innerText(), text);
      assert.equal(
        await page.locator('dialog').evaluate((el) => el.scrollWidth > el.clientWidth + 1),
        false,
        'Dialog overflow',
      );
    };
    const save = async (name, locator) => {
      const filename = path.join(dir, name);
      await electron.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
      }, filename);
      await locator.click();
      await page.getByText('Saved ' + name, { exact: true }).waitFor();
      const data = fs.readFileSync(filename);
      if (name.endsWith('.pdf')) assert(data.length > 1200 && data.subarray(0, 5).toString() === '%PDF-');
      else assert.match(data.toString(), /Paper clips/);
    };
    const create = async (key) => {
      await view(key);
      await click('docs:new:' + key);
      await field('party').fill('Fictional & Co.');
      await field('line').fill('Paper clips');
      await field('qty').fill('3');
      await field('price').fill('2.14');
      await submit();
      await check(/6\.42/);
    };
    const convert = async (kind, expected, supplierRef) => {
      await page.locator('dialog [data-do^="docs:convert:"][data-do$=":' + kind + '"]').click();
      if (supplierRef) await field('reference').fill(supplierRef);
      await submit();
      await check(expected);
    };
    const state = async () => {
      const result = await page.evaluate(() => window.sj.invoke('init', {}));
      assert(!result.error, result.error);
      return result.value;
    };
    await create('quotes');
    await save('quotation.pdf', page.locator('dialog [data-do^="pdf:"]'));
    await convert('salesorders', /Sales order/);
    await convert('orders', /Delivery order/);
    assert.equal((await state()).book.entries.length, 0);
    await page.locator('dialog [data-do^="invoiceOrder:"]').click();
    await submit();
    await check(/Invoice/);
    assert.equal((await state()).report.receivable, 642);
    await close();
    await view('quotes');
    await page.locator('#docsSearch').fill('missing row');
    await page.getByText('No matches', { exact: true }).waitFor();
    await page.locator('#docsSearch').fill('clips');
    await page.locator('[name="docsFilter"]').selectOption('closed');
    assert.match(await page.locator('#docsRows').innerText(), /Invoiced/);
    await save('quotes.csv', button('export:quotes'));
    console.log('PASS Quotation, sales order, delivery, invoice, status, search, PDF and CSV');

    await create('purchaserequests');
    await convert('purchaseorders', /Purchase order/);
    await convert('goods', /Goods receipt/);
    assert.equal((await state()).report.payable, 0);
    await convert('bill', /Bill/, 'BILL-1');
    assert.equal((await state()).report.payable, 642);
    await page.locator('dialog [data-do^="docs:detail:"]').first().click();
    await check(/Goods receipt/);
    assert.match(await doc.innerText(), /Billed/);
    await close();
    console.log('PASS Purchase request, purchase order, goods receipt, bill and reverse link');

    for (const key of ['recurring', 'recurringbills']) {
      await create(key);
      await convert(key === 'recurring' ? 'invoice' : 'bill', /6\.42/, key === 'recurring' ? '' : 'BILL-2');
      await page.locator('dialog [data-do^="docs:detail:"]').first().click();
      await check(/Scheduled/);
      assert.equal(await page.locator('dialog [data-do^="docs:convert:"]').count(), 0);
      await page.locator('dialog [data-do^="docs:cancel:"]').click();
      await submit();
      await page.locator('dialog[open]').waitFor({ state: 'hidden' });
      assert.match(await page.locator('#docsRows').innerText(), /Cancelled/);
    }
    const result = await state();
    assert.equal(result.report.receivable, 1284);
    assert.equal(result.report.payable, 1284);
    assert.equal(result.report.profit, 0);
    assert.equal(result.book.entries.length, 4);
    assert.equal(result.book.documents.length, 7);
    console.log('PASS Scheduled invoice, recurring bill, stopping schedules and trial totals');

    const verifyClosed = async (d, status) => {
      await view(d.kind);
      const row = page.locator('#docsRows [data-do="docs:detail:' + d.id + '"]');
      assert.match(await row.innerText(), status);
      await row.click();
      await check(status);
      assert.equal(await page.locator('dialog [data-do^="docs:convert:"]').count(), 0);
      assert.equal(await page.locator('dialog [data-do^="docs:cancel:"]').count(), 0);
      await close();
    };
    const reverse = async () => {
      await page.locator('dialog [data-do^="reverse:"]').click();
      await field('description').fill('Correct sample posting');
      await submit();
      await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    };
    // Traverse the entire chain from the quotation to the posted invoice.
    const [quote, order, request, purchase, goods] = result.book.documents;
    await view('quotes');
    await click('docs:detail:' + quote.id);
    await page.locator('dialog [data-do="docs:detail:' + order.id + '"]').click();
    await page.locator('dialog [data-do="order:' + order.target + '"]').click();
    await page.locator('dialog [data-do="detail:' + result.book.orders[0].invoiceId + '"]').click();
    await reverse();
    for (const d of [quote, order]) await verifyClosed(d, /Invoice reversed/);
    await view('goods');
    await click('docs:detail:' + goods.id);
    await page.locator('dialog [data-do="detail:' + goods.target + '"]').click();
    await reverse();
    for (const d of [request, purchase, goods]) await verifyClosed(d, /Bill reversed/);
    const reversed = await state();
    assert.deepEqual(reversed.book.documents, result.book.documents);
    assert.deepEqual(reversed.book.orders, result.book.orders);
    assert.equal(reversed.report.receivable, 642);
    assert.equal(reversed.report.payable, 642);
    console.log(
      'PASS Invoice and bill reversals propagate to all five original records and retain references',
    );

    await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(940, 660));
    await create('quotes');
    await convert('salesorders', /Sales order/);
    await convert('orders', /Delivery order/);
    const before = await state();
    await page.locator('dialog [data-do^="voidOrder:"]').click();
    await page.locator('dialog [data-do^="confirmVoid:"]').click();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    const after = await state();
    assert.equal(after.book.orders.at(-1).cancelled, true);
    assert.deepEqual(after.book.documents, before.book.documents);
    assert.deepEqual(after.report, before.report);
    for (const d of after.book.documents.slice(-2)) await verifyClosed(d, /Delivery order cancelled/);
    console.log('PASS Delivery cancellation propagates to original quote and order at smallest window size');
    assert.deepEqual(errors, []);
  } catch (err) {
    if (page)
      console.error(
        'UI errors',
        errors,
        await page
          .locator('.form-error')
          .allTextContents()
          .catch(() => []),
      );
    throw err;
  } finally {
    if (electron) await electron.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
