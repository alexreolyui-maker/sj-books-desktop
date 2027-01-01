const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path'),
  fs = require('node:fs');
const data = fs.mkdtempSync(path.resolve('check-'));
const save = async (name, p, view) => {
  await p.screenshot({ path: path.join(data, name + '.png') });
  if (view) console.log(name, await p.locator('body').innerText());
};
const test = async () => {
  let instance;
  const launch = async () => {
    let a = await _electron.launch({
      ...(process.env.SJ_BINARY ? { executablePath: process.env.SJ_BINARY } : {}),
      args: [...(!process.env.SJ_BINARY ? ['app'] : []), '--user-data-dir=' + data],
      timeout: 18000,
    });
    instance = a;
    let p = await a.firstWindow();
    p.setDefaultTimeout(5000);
    p.on('pageerror', console.error);
    p.on('console', (m) => {
      if (m.type() === 'error') console.log('CONSOLE', m.text());
    });
    await p.locator('#root > *').first().waitFor();
    return p;
  };
  let page;
  try {
    page = await launch();
    const p = page;
    const click = (action) =>
      p
        .locator('[data-do="' + action + '"]')
        .first()
        .click();
    const fill = (name, val) => p.locator('dialog [name="' + name + '"]').fill(val);
    const submit = () => p.locator('dialog [type=submit]').click();
    const waitModal = () => p.locator('dialog[open]').waitFor();
    const mockSave = async (file) =>
      instance.evaluate(
        ({ dialog }, file) => {
          dialog.showSaveDialog = async () => ({ filePath: file, canceled: false });
        },
        path.join(data, file),
      );
    const mockOpen = async (file) =>
      instance.evaluate(
        ({ dialog }, file) => {
          dialog.showOpenDialog = async () => ({ filePaths: [file], canceled: false });
        },
        path.join(data, file),
      );
    await save('welcome', p, true);
    await click('demo');
    await p.locator('.metrics').waitFor();
    await save('demo', p);
    await click('nav:learn');
    await click('lesson:1');
    await save('tutorial', p);
    await click('practiceInvoice');
    await waitModal();
    await save('invoice', p);
    await submit();
    await p.locator('#document').waitFor();
    await save('detail', p);
    await mockSave('invoice.pdf');
    await p.locator('[data-do^="pdf:"]').click();
    await p.locator('#toast:not([hidden])').waitFor();
    assert.ok(fs.statSync(path.join(data, 'invoice.pdf')).size > 1000);
    await p.locator('[data-do^="pay:"]').click();
    await fill('amount', '150');
    await submit();
    await p.locator('dialog').waitFor({ state: 'hidden' });
    await click('nav:invoice');
    await p.getByText('Willow Books', { exact: false }).first().waitFor();
    await save('paid', p);
    await click('nav:reports');
    await click('rep:trial');
    await save('trial', p);
    await click('nav:data');
    await save('data', p);
    await mockSave('demo.sjbooks');
    await click('backup');
    await p.getByText(/Backup saved/).waitFor();
    await click('leave');
    await fill('name', 'Test & Company');
    await fill('start', '1000');
    await fill('date', '2025-01-01');
    await submit();
    await p.locator('dialog').waitFor({ state: 'hidden' });
    await click('choose');
    await p.locator('dialog[open] [data-do="add:expense"]').click();
    await fill('party', 'Test shop');
    await fill('amount', '10.55');
    await submit();
    await p.locator('dialog').waitFor({ state: 'hidden' });
    await p
      .getByText(/989.45/)
      .first()
      .waitFor();
    await click('nav:data');
    await mockSave('example.csv');
    await click('template');
    await p.getByText('Saved example.csv').waitFor();
    await mockOpen('example.csv');
    await click('preview');
    await waitModal();
    await save('preview', p);
    await click('apply');
    await p.getByText(/Imported 4/).waitFor();
    await click('nav:data');
    await mockOpen('demo.sjbooks');
    await click('restore');
    await click('confirmRestore');
    await p.getByText(/Restored as/).waitFor();
    await click('switcher');
    await save('restore', p, true);
    await click('close');
    await click('nav:settings');
    await save('settings', p);
    await instance.close();
    page = await launch();
    await page.getByText('Maple Studio (restored 1)', { exact: true }).first().waitFor();
    console.log('SMOKE OK', data);
  } catch (e) {
    if (page) await save('error', page, true).catch(() => {});
    console.error('FAILED', data, e);
    process.exitCode = 1;
  } finally {
    if (instance) await instance.close().catch(() => {});
  }
};
test().catch(console.error);
