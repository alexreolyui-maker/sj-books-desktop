'use strict';
// Offline walkthrough. Never launches OAuth, sends AI requests or uses a real profile.
const { _electron } = require('playwright-core'),
  path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os'),
  assert = require('node:assert/strict');
const { Store, day } = require('./app/store');
const { defaults } = require('./app/nature');
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-workspace-'));
  const db = new Store(path.join(profile, 'businesses.sqlite'));
  db.set('updates', 'no');
  db.close();
  const shots = process.env.SJ_WORKSPACE_SHOTS;
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [path.resolve('app'), '--user-data-dir=' + profile],
  });
  let p,
    stage = '';
  try {
    p = await app.firstWindow();
    p.setDefaultTimeout(24000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const action = (a) =>
      p
        .locator('[data-do="' + a + '"]')
        .first()
        .click();
    const nav = async (key) => {
      await action('nav:moretools');
      await p.locator('.toolShelf').waitFor();
      await p
        .locator('.toolShelf [data-do="nav:' + key + '"]')
        .first()
        .click();
    };
    const field = (name) => p.locator('dialog[open] [name="' + name + '"]').first();
    const values = async (data) => {
      for (const [n, v] of Object.entries(data)) await field(n).fill(v);
    };
    const submit = () => p.locator('dialog[open] [type=submit]').click();
    const done = () => p.locator('dialog[open]').waitFor({ state: 'hidden' });
    const get = async () => p.evaluate(async () => (await window.sj.invoke('init', {})).value);
    const capture = async (name) => {
      if (!shots) return;
      fs.mkdirSync(shots, { recursive: true });
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: path.join(shots, name + '.png'), scale: 'css' });
    };
    const size = async (w, h) => {
      await app.evaluate(
        ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
        [w, h],
      );
      await p.waitForFunction((width) => innerWidth === width, w);
    };
    await size(1280, 844);
    stage = 'onboarding';
    await action('create');
    await values({ name: 'Willow Print Works', nature: 'Print and packaging' });
    for (const type of [
      'retail',
      'food',
      'rental',
      'online',
      'services',
      'trade',
      'contractor',
      'manufacturing',
      'mixed',
      'delivery',
    ]) {
      await field('businessType').selectOption(type);
      for (const [key, enabled] of Object.entries(defaults(type)))
        assert.equal(await field(key).isChecked(), enabled, key + ' in ' + type);
    }
    assert(await p.isChecked('input[value="local"]'));
    await p.check('input[value="chatgpt"]');
    await capture('setup');
    await submit();
    await p.locator('[data-help="connect"]').waitFor();
    assert.equal(await p.locator('[data-help="connect"]').innerText(), 'Continue with ChatGPT');
    assert.equal(await p.isChecked('#aiTotals'), false);
    await p.locator('[data-help="example"][data-id="3"]').click();
    assert.match(await p.inputValue('#aiQuestion'), /wholesale or delivery/);
    assert.doesNotMatch(await p.inputValue('#aiQuestion'), /Willow|packaging/i);
    await action('nav:home');
    await action('switcher');
    await p.locator('dialog [data-do=create]').click();
    await values({ name: 'Sample Coffee' });
    await field('businessType').selectOption('food');
    await p.check('input[value="claude"]');
    await submit();
    await p.locator('input[name=claudeKey]').waitFor();
    assert.equal(await p.inputValue('input[name=claudeKey]'), '');
    assert.equal(fs.existsSync(path.join(profile, 'assistant-connections')), false);
    await action('nav:home');
    await p.locator('.todayMetrics').waitFor();
    assert.equal(await p.locator('aside [data-do="nav:invoice"]').count(), 0);
    assert.equal(await p.locator('aside [data-do="nav:cashier"]').count(), 1);
    await action('switcher');
    await p.locator('dialog button').filter({ hasText: 'Willow Print Works' }).click();
    await p.locator('[data-do="docs:new:salesorders"]').first().waitFor();
    assert.equal((await get()).book.controls.settings.nature, 'Print and packaging');
    console.log(
      'PASS Business presets, custom activity, opt-in ChatGPT and Claude paths, offline defaults and business separation.',
    );
    stage = 'financial operations';
    const invoke = async (key, data) =>
      p.evaluate(
        async ({ key, data }) => {
          let s = (await window.sj.invoke('init', {})).value;
          const out = await window.sj.invoke(key, { ...data, id: s.book.id, rev: s.rev });
          if (out.error) throw Error(out.error);
        },
        { key, data },
      );
    const date = day();
    for (const type of ['invoice', 'bill'])
      await invoke('post', {
        entry: { type, date, due: date, reference: type + '-A', amount: '120.50', party: 'Pine Works' },
      });
    await p.reload();
    await p.locator('.metrics').waitFor();
    await nav('adjustments');
    await action('office:note:credit');
    await field('against').selectOption({ index: 1 });
    await values({ amount: '20.50', description: 'Packaging allowance' });
    await submit();
    await p.locator('#document').waitFor();
    await action('close');
    assert.equal((await get()).report.receivable, 10000);
    await nav('contra');
    await action('office:contra');
    await field('invoice').selectOption({ index: 1 });
    await field('bill').selectOption({ index: 1 });
    await values({ amount: '10', reference: 'OFF-1', description: 'Mutual offset' });
    await submit();
    await done();
    const snap = await get();
    assert.deepEqual([snap.report.cash, snap.report.payable, snap.report.receivable], [0, 11050, 9000]);
    await nav('journal');
    await action('office:journal');
    await values({
      amount: '75',
      reference: 'JR-1',
      description: 'Contributed equipment',
      dr: 'Asset · Equipment',
      cr: 'Equity · Capital',
    });
    await submit();
    await p.locator('#document').waitFor();
    await action('close');
    assert.equal((await get()).report.totalAssets, 16500);
    await nav('notes');
    await action('office:record:note');
    await values({ label: 'Check cutoff', detail: 'Test note' });
    await submit();
    await done();
    await nav('closebooks');
    await p.fill('#officeLock [name=date]', date);
    await p.fill('#officeLock [name=reason]', 'Review done');
    await p.click('#officeLock button[type=submit]');
    await submit();
    await done();
    await action('nav:home');
    await action('add:expense');
    await values({ amount: '44' });
    await submit();
    await p.locator('.form-error').filter({ hasText: 'locked' }).waitFor();
    await action('close');
    await nav('closebooks');
    await action('office:unlock');
    await values({ reason: 'Test again' });
    await submit();
    await done();
    console.log(
      'PASS Customer credit, linked offsets, manual journal, review notes, period lock, rejected expense and reopening.',
    );
    stage = 'local folder backup';
    const folder = fs.mkdtempSync(path.join(profile, 'copies-'));
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, folder);
    await nav('data');
    await action('folderIntro');
    await action('folderChoose');
    await done();
    await p.locator('#folderInfo [data-do=folderDisable]').waitFor();
    const files = fs.readdirSync(folder);
    assert.equal(files.length, 1);
    const copied = require('./app/store').readBackup(fs.readFileSync(path.join(folder, files[0]), 'utf8'));
    assert.deepEqual(copied, (await get()).book);
    await action('folderDisable');
    await p.locator('#folderInfo [data-do=folderDisable]').waitFor({ state: 'detached' });
    assert.deepEqual(fs.readdirSync(folder), files);
    console.log('PASS Daily backup snapshots only the chosen business and stopping keeps the copy.');
    stage = 'search and navigation';
    await p.fill('#finder', 'invoice-A');
    await p.locator('#results button').filter({ hasText: 'invoice-A' }).first().click();
    await p.locator('#document').waitFor();
    await action('close');
    await action('desk:theme');
    assert(await p.locator('html').evaluate((el) => el.classList.contains('night')));
    await action('desk:theme');
    await action('nav:moretools');
    const ids = await p
      .locator('.toolShelf [data-do^="nav:"]')
      .evaluateAll((ls) => ls.map((e) => e.dataset.do.split(':')[1]));
    assert(ids.length >= 35);
    await size(944, 660);
    for (const id of ids) {
      stage = 'view ' + id;
      await nav(id);
      await p.locator('main #content > *').first().waitFor();
      assert.equal(await p.locator('.toolShelf').count(), 0, 'failed to open ' + id);
      assert.equal(
        await p.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        true,
        'page overflow ' + id,
      );
    }
    assert.deepEqual(errors, []);
    console.log('PASS Global search, appearance and ' + ids.length + ' live views at compact desktop width.');
  } catch (e) {
    console.error('Stage', stage, await p?.locator('.form-error,#toast:not([hidden])').allTextContents());
    throw e;
  } finally {
    await app.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
