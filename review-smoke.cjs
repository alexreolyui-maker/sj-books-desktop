'use strict';

// Launch the real desktop renderer with a disposable book. The only mocked
// native operation is the path chosen in the Save PDF dialog.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');
const { Store, newBook } = require('./app/store');
const ledger = require('./app/ledger');

function createExample(dir) {
  const book = newBook({ name: 'Practice & Partners', currency: 'USD', start: '100', date: '2021-01-01' });
  book.controls.audit.push(
    { at: '2021-01-15T13:23:01.000Z', event: 'Example log', detail: 'Include this event', ref: 'c1' },
    { at: '2021-02-01T00:00:00.000Z', event: 'Next month', detail: 'Outside audit period', ref: 'i1' },
  );
  const cash = { type: 'income', date: '2021-01-03', reference: 'Test-02', amount: 500, party: 'Practice' };
  const b = ledger.appendMany(book, [
    { ...cash, id: 'c1' },
    { ...cash, id: 'c2' },
    {
      id: 'i1',
      type: 'invoice',
      party: '<img src=x>',
      reference: 'I-23',
      date: '2021-01-10',
      due: '2021-01-15',
      amount: 10000,
    },
    { id: 'p1', type: 'receipt', against: 'i1', date: '2021-02-05', amount: 10000 },
    { id: 'later', type: 'expense', date: '2099-01-03', amount: 12500 },
    ...Array.from({ length: 3001 }, (_, i) => ({
      id: 'row' + i,
      type: 'expense',
      date: '2021-03-01',
      amount: 1,
    })),
  ]);
  const s = new Store(path.join(dir, 'businesses.sqlite'));
  try {
    s.set('updates', 'no');
    return s.insert(b);
  } finally {
    s.close();
  }
}
async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-review-'));
  const errors = [];
  let electron;
  try {
    const before = createExample(dir);
    const file = path.join(dir, 'auditor.pdf');
    electron = await _electron.launch({
      executablePath: process.env.SJ_ELECTRON || require('electron'),
      args: [path.join(__dirname, 'app'), '--user-data-dir=' + dir, '--disable-background-networking'],
      timeout: 20000,
    });
    assert.equal(
      fs.realpathSync(await electron.evaluate(({ app }) => app.getPath('userData'))),
      fs.realpathSync(dir),
    );
    await electron.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, file);
    const page = await electron.firstWindow();
    page.setDefaultTimeout(7000);
    page.on('pageerror', (e) => errors.push(e.message));
    const click = (action) =>
      page
        .locator('[data-do="' + action + '"]')
        .first()
        .click();
    const input = (name) => page.locator('#revPeriod [name="' + name + '"]');
    const preview = () => page.locator('#revPeriod [type=submit]').click();
    await click('nav:accountant');
    await page.locator('#content [data-do="rev:repeat"]').waitFor();
    await click('rev:repeat');
    assert.equal(await page.locator('dialog tr[data-do]').count(), 2);
    await page.locator('dialog [data-do=close]').first().click();
    await click('rev:future');
    assert.equal(await page.locator('dialog tr[data-do]').count(), 1);
    await page.locator('dialog [data-do=close]').first().click();
    await click('nav:pack');
    assert.equal(await input('journal').isChecked(), false);
    await input('journal').check();
    await click('rev:save');
    await page
      .locator('#revPeriod .form-error')
      .getByText(/3,000 detail rows/)
      .waitFor();
    assert.equal(fs.existsSync(file), false);
    console.log('PASS review checks, duplicate and future entries, and large PDF protection');
    await input('from').fill('2021-01-02');
    await input('to').fill('2021-01-01');
    await preview();
    await page
      .locator('#revPeriod .form-error')
      .getByText(/Start date/)
      .waitFor();
    await input('to').fill('2021-01-31');
    await preview();
    await page
      .locator('#content')
      .getByText(/3 transactions/)
      .waitFor();
    assert.equal(await input('journal').isChecked(), true);
    await page.evaluate(() => {
      new MutationObserver((changes) => {
        for (const change of changes)
          for (const el of change.addedNodes)
            if (el.matches?.('.printed')) {
              window.printed = { text: el.textContent, images: el.querySelectorAll('img').length };
            }
      }).observe(document.querySelector('#paper'), { childList: true });
    });
    await click('rev:save');
    await page.getByText('Saved auditor.pdf', { exact: true }).waitFor();
    const capture = await page.evaluate(() => window.printed);
    assert.equal(capture.images, 0);
    assert.match(capture.text, /<img src=x>/);
    assert.match(capture.text, /Closing trial balance/);
    assert.match(capture.text, /Open invoices & bills/);
    assert.match(capture.text, /Transaction journal/);
    assert.match(capture.text, /Change history/);
    assert.match(capture.text, /Include this event/);
    assert.doesNotMatch(capture.text, /Outside audit period/);
    assert.match(capture.text, /Income110\.00/);
    assert.match(capture.text, /Cash & bank110\.00/);
    assert.match(capture.text, /Receivables100\.00/);
    const content = fs.readFileSync(file);
    assert.ok(content.length > 1000 && content.subarray(0, 5).toString() === '%PDF-');
    assert.equal(await page.locator('#paper > *').count(), 0);
    const result = await page.evaluate(() => window.sj.invoke('init', {}));
    assert.equal(result.value.rev, before.rev);
    assert.deepEqual(result.value.book, before.book);
    assert.deepEqual(errors, []);
    console.log(
      'PASS period income and ending balances, audit cutoff, escaped output, real PDF, unchanged book',
    );
  } finally {
    if (electron) await electron.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
