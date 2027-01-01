'use strict';

// All data is synthetic. No email client, real clipboard or network is used.
const assert = require('node:assert/strict');
const { _electron } = require('playwright-core');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { Store, newBook } = require('./app/store');
const ledger = require('./app/ledger');
const directory = require('./app/directory');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-mail-'));
  const file = path.join(dir, 'copy.eml');
  const errors = [];
  let electron;
  try {
    const s = new Store(path.join(dir, 'businesses.sqlite'));
    try {
      s.set('updates', 'no');
      const b = directory.apply(newBook({ name: 'Example Shop', currency: 'MYR' }), {
        action: 'contact',
        role: 'customer',
        name: 'Sample Tea',
        email: 'customer@example.org',
        notes: 'Private note',
      });
      s.insert(
        ledger.appendMany(b, [
          {
            id: 'doc',
            type: 'invoice',
            party: 'Sample Tea',
            date: '2021-05-01',
            due: '2021-05-15',
            reference: 'INV-01',
            amount: 12500,
          },
          { id: 'rc', type: 'receipt', against: 'doc', date: '2021-05-05', reference: 'RC-17', amount: 1010 },
        ]),
      );
    } finally {
      s.close();
    }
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
    page.setDefaultTimeout(6000);
    page.on('pageerror', (e) => errors.push(e.message));
    const click = (action) =>
      page
        .locator('[data-do="' + action + '"]')
        .first()
        .click();
    const input = (key) => page.locator('dialog [name="' + key + '"]');
    const close = () => page.locator('dialog [data-do=close]').first().click();
    const submit = () => page.locator('dialog [type=submit]').first().click();
    const state = () => page.evaluate(async () => (await window.sj.invoke('init', {})).value);
    await click('nav:moretools');
    await click('nav:mail');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            window.copied = text;
          },
        },
      });
    });
    const first = await state();
    await page.locator('#mailType [type=submit]').click();
    await input('subject').fill('Invoice {reference} for {contact}');
    await input('body').fill('Missing placeholder');
    await submit();
    await page.locator('dialog .form-error:not(:empty)').waitFor();
    await input('body').fill('Hello {contact},\n\n{details}\n\nThanks,\n{business}');
    await submit();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    assert.equal((await state()).rev, first.rev + 1);
    await click('mail:start:customer');
    await input('mailSearch').fill('Tea');
    await input('source').selectOption('0');
    await input('to').fill('2021-05-03');
    await submit();
    assert.match(await input('body').inputValue(), /Due from you: MYR 125.00/);
    assert.equal(await input('recipient').inputValue(), 'customer@example.org');
    await close();
    await click('nav:invoice');
    await click('detail:doc');
    await click('mail:draft:reminder:doc');
    assert.match(await input('body').inputValue(), /MYR 114.90/);
    await close();
    await click('detail:doc');
    await click('mail:draft:invoice:doc');
    assert.equal(await input('subject').inputValue(), 'Invoice INV-01 for Sample Tea');
    const body = (await input('body').inputValue()) + '\nPersonal note';
    assert.doesNotMatch(body, /Private note/);
    await input('body').fill(body);
    await click('mail:copy');
    assert.equal(await page.evaluate(() => window.copied), body);
    await submit();
    await page.getByText('Saved copy.eml', { exact: true }).waitFor();
    const [headers, payload] = fs.readFileSync(file, 'utf8').split('\r\n\r\n');
    assert.match(headers, /X-Unsent: 1/);
    assert.match(headers, /To: customer@example.org/);
    assert.equal(Buffer.from(payload, 'base64').toString('utf8').replaceAll('\r\n', '\n'), body);
    const last = await state();
    assert.equal(last.rev, first.rev + 1);
    assert.deepEqual(last.report, first.report);
    assert.deepEqual(errors, []);
    console.log(
      'PASS local templates, customer statement, reminder, editable invoice, mock clipboard and unsent EML',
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
