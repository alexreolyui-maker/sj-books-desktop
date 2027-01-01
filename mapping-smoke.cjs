'use strict';

// Offline Electron check. Only fictional CSVs and an isolated SQLite profile
// are created, and both are removed on exit.
const { _electron } = require('playwright-core');
const { Store, newBook } = require('./app/store');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-map-'));
  let electron, page;
  const errors = [];
  try {
    const s = new Store(path.join(dir, 'businesses.sqlite'));
    let other;
    try {
      s.set('updates', 'no');
      other = s.insert(newBook({ name: 'Sample South', currency: 'MYR' }));
      s.insert(newBook({ name: 'Sample North', currency: 'MYR' }));
    } finally {
      s.close();
    }
    const file = path.join(dir, 'Example export.csv');
    fs.writeFileSync(
      file,
      [
        'Doc Date;Doc Type;Company Name;Doc No;Net Amount;Currency;Record ID;Memo',
        '30/01/2024;<Job>;Fictional & Co.;INV-1;1.325,90;MYR;X-1;Print work',
        '02/02/2024;PAID;Coffee Shop;R-1;2,10;MYR;X-2;Tea',
      ].join('\r\n'),
    );
    electron = await _electron.launch({
      executablePath: process.env.SJ_ELECTRON || require('electron'),
      args: [path.join(__dirname, 'app'), '--user-data-dir=' + dir],
    });
    assert.equal(
      fs.realpathSync(await electron.evaluate(({ app }) => app.getPath('userData'))),
      fs.realpathSync(dir),
    );
    page = await electron.firstWindow();
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.locator('#root > *').first().waitFor();
    await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(940, 660));
    const pick = async (filename) =>
      electron.evaluate(({ dialog }, name) => {
        dialog.showOpenDialog = async () => ({ canceled: !name, filePaths: name ? [name] : [] });
      }, filename);
    const invoke = (action, data = {}) =>
      page.evaluate(([op, args]) => window.sj.invoke(op, args), [action, data]);
    const state = async () => (await invoke('init')).value;
    const click = (action) =>
      page
        .locator('[data-do="' + action + '"]:visible')
        .first()
        .click();
    const field = (name) => page.locator('dialog[open] [name="' + name + '"]');
    const set = (name, value) => field(name).selectOption(value);
    const submit = async () => {
      await page.locator('#mapColumns [type=submit]').click();
      await page.locator('dialog .preview').waitFor();
    };
    const classify = async () => {
      await set('dateFormat', 'dmy');
      await set('amountFormat', 'comma');
      await set('match0', 'invoice');
      await set('match1', 'expense');
    };
    await pick(file);
    await click('nav:data');
    await click('map:choose');
    assert.equal(await field('col_party').inputValue(), '2');
    assert.equal(await field('col_id').inputValue(), '6');
    assert.equal(await field('dateFormat').inputValue(), '');
    assert.match(await page.locator('#mapTypes').innerText(), /<Job>/);
    assert.equal(await page.locator('#mapTypes job').count(), 0);
    assert.equal(await page.locator('dialog').evaluate((el) => el.scrollWidth > el.clientWidth + 1), false);
    await classify();
    await pick('');
    await page.locator('dialog [data-do="map:choose"]').click();
    await pick(file);
    assert.equal(await field('match1').inputValue(), 'expense');
    await set('col_reference', '');
    await submit();
    assert.match(await page.locator('dialog .summary').innerText(), /1 invalid/);
    assert.equal(await page.locator('[data-do="apply"]').count(), 0);
    await click('map:edit');
    assert.equal(await field('match0').inputValue(), 'invoice');
    await set('col_reference', '3');
    await submit();
    assert.match(await page.locator('dialog .summary').innerText(), /2 ready/);
    assert.equal((await state()).book.entries.length, 0);
    await click('map:edit');
    await submit();
    await click('apply');
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    const saved = await state();
    assert.equal(saved.report.cash, -210);
    assert.equal(saved.report.receivable, 132590);
    assert.equal(saved.book.entries[1].sourceId, 'X-2');
    console.log(
      'PASS Custom types, escaped labels, date order, decimal comma, validation, edit and confirmation',
    );

    await click('nav:data');
    await click('map:choose');
    await classify();
    await submit();
    assert.match(await page.locator('dialog .summary').innerText(), /2 duplicates/);
    assert.equal(await page.locator('[data-do="apply"]').count(), 0);
    await page.locator('dialog[open] [data-do="close"]').first().click();
    const key = { id: saved.book.id, rev: saved.rev };
    const chosen = (await invoke('mapChoose', key)).value;
    assert(!Object.hasOwn(chosen, 'text'));
    const mapping = {
      columns: { date: 0, type: 1, party: 2, reference: 3, amount: 4, currency: 5, id: 6, description: 7 },
      types: [
        ['<Job>', 'invoice'],
        ['PAID', 'expense'],
      ],
      amountFormat: 'comma',
      dateFormat: 'dmy',
    };
    const pending = { ...key, token: chosen.token, mapping };
    assert.equal((await invoke('mapPreview', pending)).value.duplicates, 2);
    const edited = (await invoke('profile', { ...key, profile: { address: 'Fictional address' } })).value;
    assert((await invoke('mapPreview', { ...pending, rev: edited.rev })).error);
    const again = (await invoke('mapChoose', { ...key, rev: edited.rev })).value;
    const otherState = (await invoke('select', { id: other.book.id })).value;
    assert(
      (
        await invoke('mapPreview', {
          ...pending,
          token: again.token,
          id: otherState.book.id,
          rev: otherState.rev,
        })
      ).error,
    );
    assert.equal((await state()).book.entries.length, 0);
    assert.deepEqual(errors, []);
    console.log('PASS Cancelled file replacement, duplicate replay, stale revisions and business isolation');
  } catch (e) {
    if (page)
      console.error(
        'UI errors',
        errors,
        await page
          .locator('.form-error')
          .allTextContents()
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
