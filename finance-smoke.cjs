'use strict';

// Offline Electron integration test, using only a temporary fictional business.
// Run with node finance-smoke.cjs after installing development dependencies.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');
const { Store, newBook } = require('./app/store');
const ledger = require('./app/ledger');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-finance-'));
  let electron, page;
  const errors = [];
  try {
    const s = new Store(path.join(dir, 'businesses.sqlite'));
    try {
      s.set('updates', 'no');
      s.insert(
        ledger.appendMany(
          newBook({ name: 'Training & Co', currency: 'MYR', start: '120', date: '2026-01-01' }),
          [
            {
              id: 'cash',
              type: 'income',
              category: 'Design',
              amount: 2500,
              date: '2026-01-02',
              reference: 'Deposit',
            },
            { id: 'rent', type: 'expense', category: 'Rent', amount: 1200, date: '2026-01-03' },
            {
              id: 'invoice',
              type: 'invoice',
              category: 'Design',
              party: 'Wine & Water',
              reference: 'INV1',
              amount: 31250,
              date: '2026-01-04',
              due: '2026-01-05',
            },
            {
              id: 'bill',
              type: 'bill',
              party: 'Sample Paper',
              reference: 'B1',
              amount: 2000,
              date: '2026-01-05',
            },
            { id: 'paid', type: 'receipt', against: 'invoice', amount: 31250, date: '2026-01-30' },
          ],
        ),
      );
    } finally {
      s.close();
    }
    const input = path.join(dir, 'Sample-bank.csv');
    fs.writeFileSync(
      input,
      'date,description,amount\n2026-01-03,<img src=x onerror=alert(1)>,25\n2026-01-04,=Failure,-12\n',
    );
    electron = await _electron.launch({
      executablePath: process.env.SJ_ELECTRON || require('electron'),
      args: [path.join(__dirname, 'app'), '--user-data-dir=' + dir, '--disable-background-networking'],
      timeout: 20000,
    });
    assert.equal(
      fs.realpathSync(await electron.evaluate(({ app }) => app.getPath('userData'))),
      fs.realpathSync(dir),
    );
    await electron.evaluate(({ dialog }, input) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [input] });
    }, input);
    page = await electron.firstWindow();
    page.setDefaultTimeout(6500);
    page.on('pageerror', (e) => errors.push(e.message));
    const click = (key) =>
      page
        .locator('[data-do="' + key + '"]')
        .first()
        .click();
    const fill = (name, value) => page.locator('dialog[open] [name="' + name + '"]').fill(value);
    const go = async (key) => {
      await click('nav:moretools');
      await click('nav:' + key);
    };
    const submit = () => page.locator('dialog[open] button[type=submit]').click();
    const saved = async () => {
      await submit();
      await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    };
    const text = (value) => page.locator('#content').getByText(value, { exact: true }).first().waitFor();
    const output = async (label, ext) => {
      const name = label + '.' + ext;
      const file = path.join(dir, name);
      await electron.evaluate(({ dialog }, file) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
      }, file);
      await click('fin:' + ext);
      await page.getByText('Saved ' + name, { exact: true }).waitFor();
      const bytes = fs.readFileSync(file);
      if (ext === 'pdf') {
        assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
        assert.ok(bytes.length > 1000);
      }
      return bytes.toString();
    };
    const getState = async () => {
      const result = await page.evaluate(() => window.sj.invoke('init', {}));
      assert.ok(!result.error, result.error);
      return result.value;
    };
    const before = await getState();
    await click('nav:bank');
    await click('fin:import');
    await click('fin:pick');
    await fill('from', '2026-01-01');
    await fill('opening', '120');
    await fill('closing', '999');
    await submit();
    await page.locator('dialog .form-error:not(:empty)').waitFor();
    assert.equal((await getState()).book.finance.statements.length, 0);
    await fill('closing', '133');
    await saved();
    await text('<img src=x onerror=alert(1)>');
    assert.equal(await page.locator('#content img').count(), 0);
    await click('fin:match:0');
    await page.selectOption('dialog [name=entryId]', 'cash');
    await saved();
    await text('Deposit');
    assert.match(await output('statement', 'csv'), /'=Failure/);
    await click('fin:match:0');
    await click('fin:unmatch:0');
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    await click('fin:tab:outstanding');
    await text('Deposit');
    await click('fin:tab:cash');
    await text('Cash book');
    await output('cash', 'pdf');
    assert.equal((await getState()).book.finance.statements[0].rows[0].entryId, '');
    console.log('PASS bank import, totals, matching, unmatching, cash book, PDF and safe CSV');

    await go('budgets');
    await click('fin:budget');
    await fill('month', '2026-01');
    await page.selectOption('dialog [name=kind]', 'income');
    await fill('category', 'Design');
    await fill('amount', '300');
    await saved();
    await text('37.50');
    await click('fin:price');
    await fill('cost', '10');
    await submit();
    await page.locator('#finPriceResult').getByText(/14.29/).first().waitFor();
    await page.locator('dialog [data-do=close]').first().click();
    await go('assets');
    await click('fin:asset');
    await fill('name', 'Computer');
    await fill('reference', 'D-12');
    await fill('date', '2026-12-15');
    await fill('months', '3');
    await fill('cost', '100');
    await saved();
    await page.locator('[data-do^="fin:schedule:"]').click();
    await text('33.34');
    await text('2027-02');
    await output('depreciation', 'pdf');
    assert.match(await output('depreciation', 'csv'), /33.34/);
    await click('fin:register');
    await text('Computer');
    console.log('PASS monthly targets, margins and exact depreciation schedule');

    await click('nav:ageing');
    await page.fill('#finFilter [name=asOf]', '2026-01-10');
    await page.locator('#finFilter button[type=submit]').click();
    await text('Wine & Water');
    await click('fin:tab:bill');
    await text('Sample Paper');
    await go('accounts');
    await click('fin:account:0');
    await text('Deposit');
    await page.fill('#finFilter [name=to]', '2026-01-02');
    await page.locator('#finFilter button[type=submit]').click();
    await text('Start to 2026-01-02 · MYR');
    await page.locator('#content [data-do="detail:cash"]').click();
    await page.locator('dialog[open]').waitFor();
    assert.deepEqual((await getState()).report, before.report);
    assert.deepEqual(errors, []);
    console.log('PASS historical receivables, payables and account drilldown with unchanged ledger');
  } catch (e) {
    if (page)
      console.error(
        await page
          .locator('main, dialog[open], #toast')
          .allInnerTexts()
          .catch(() => []),
      );
    throw e;
  } finally {
    if (electron) await electron.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
