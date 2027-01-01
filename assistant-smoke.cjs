'use strict';

// Run with npm run smoke:assistant after npm ci. The same file is the isolated
// Electron entry point. Only this test process supplies mock providers. The
// desktop IPC handler, assistant, renderer, dialogs and SQLite store are real.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const fakeKey = 'only-for-offline-testing';
const untrusted = '<img id="untrusted" src="invalid"> & <script>bad()</script>';
const waitForCancellation = 'Keep this test request open';
const question = 'Which report should I use? ' + untrusted;

function launchFixture() {
  const { app, session } = require('electron');
  const dir = app.commandLine.getSwitchValue('user-data-dir');
  assert(dir && fs.existsSync(path.join(dir, 'assistant.fixture')));
  app.setPath('userData', dir);
  const trace = (app.assistantTest = {
    calls: [],
    opened: [],
    copied: [],
    blocked: [],
    disconnected: [],
    signIns: 0,
    cancelled: 0,
    probes: 0,
    models: 0,
  });
  function blocked() {
    trace.blocked.push('network');
    throw Error('Network access is disabled in this test.');
  }
  globalThis.fetch = blocked;
  app.whenReady().then(() => {
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => {
      trace.blocked.push('browser');
      done({ cancel: true });
    });
  });
  function provider(name) {
    let connected = false,
      sharing = false;
    return {
      async status() {
        return { connected, sharing, email: connected ? 'example@example.invalid' : '' };
      },
      async accounts() {
        return connected ? [{ id: 'fake', label: 'Offline test', active: true, connected }] : [];
      },
      async signIn() {
        trace.signIns++;
        if (trace.signIns === 1)
          throw Object.assign(new Error('ChatGPT sign-in was declined or cancelled.'), { userSafe: true });
        connected = true;
        sharing = trace.signIns >= 3;
      },
      async connect({ key }) {
        assert.equal(key, fakeKey);
        connected = true;
      },
      async disconnect() {
        connected = sharing = false;
        trace.disconnected.push(name);
        if (name === 'chatgpt')
          throw Object.assign(new Error('Signed out locally. Remote sign-out was not confirmed.'), {
            userSafe: true,
          });
      },
      async models() {
        assert(connected && (name !== 'chatgpt' || sharing));
        trace.models++;
        return [
          { id: 'test-default', label: 'Default test model' },
          { id: 'test-choice', label: 'Other ' + untrusted },
        ];
      },
      async ask({ input, instructions, model, signal }) {
        assert(connected && (name !== 'chatgpt' || sharing));
        trace.calls.push({ name, model, input, instructions });
        if (input === waitForCancellation) {
          return new Promise((_, reject) => {
            signal.addEventListener(
              'abort',
              () => {
                trace.cancelled++;
                reject(signal.reason);
              },
              { once: true },
            );
          });
        }
        return 'Offline ' + name + ' answer ' + untrusted;
      },
    };
  }
  const assistant = require('./app/assistant');
  const create = assistant.createAssistant;
  assistant.createAssistant = ({ store }) =>
    create({
      store,
      fetch: blocked,
      providers: { chatgpt: provider('chatgpt'), claude: provider('claude') },
      vault: {
        available() {
          trace.probes++;
          return true;
        },
      },
      openExternal: async (url) => {
        trace.opened.push(url);
      },
      copy: (text) => {
        trace.copied.push(text);
      },
    });
  require('./app/desktop')({ version: '0.3.0', ready() {}, check: blocked, install: blocked });
}

async function smoke() {
  const { _electron } = require('playwright-core');
  const { Store, newBook } = require('./app/store');
  const { instructions, summary } = require('./app/aid');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-assistant-'));
  let app,
    page,
    step = 'launch';
  const errors = [];
  try {
    fs.writeFileSync(path.join(dir, 'assistant.fixture'), 'offline');
    const store = new Store(path.join(dir, 'businesses.sqlite'));
    store.set('updates', 'no');
    const other = store.insert(
      newBook({ name: 'Second Test Co', currency: 'USD', date: '2026-01-01', start: '9.00' }),
    );
    const initial = store.insert(
      newBook({ name: 'Hidden Test Co', currency: 'MYR', date: '2026-01-01', start: '123.45' }),
    );
    const first = store.post({
      id: initial.book.id,
      rev: initial.rev,
      entry: {
        type: 'income',
        date: '2026-01-02',
        amount: '25.00',
        party: 'Fictional Customer',
        description: 'Private test note',
        reference: 'HIDDEN-1',
      },
    });
    store.close();
    app = await _electron.launch({
      executablePath: process.env.SJ_ELECTRON || require('electron'),
      args: [
        __filename,
        '--user-data-dir=' + dir,
        '--use-mock-keychain',
        '--password-store=basic',
        '--disable-background-networking',
        '--disable-component-update',
      ],
      timeout: 20000,
    });
    assert.equal(
      fs.realpathSync(await app.evaluate(({ app }) => app.getPath('userData'))),
      fs.realpathSync(dir),
    );
    const trace = () => app.evaluate(({ app }) => app.assistantTest);
    page = await app.firstWindow();
    page.setDefaultTimeout(6000);
    page.on('pageerror', (e) => errors.push(e.message));
    const find = (s) => page.locator(s);
    const action = (key) =>
      find('[data-do="' + key + '"]')
        .first()
        .click();
    const help = (op, id) => find('[data-help="' + op + '"]' + (id ? '[data-id="' + id + '"]' : ''));
    const click = (op, id) => help(op, id).click();
    const ready = () => find('#assistant:not(.waiting) .assistantBody > section').first().waitFor();
    const local = async () => {
      await action('nav:assistant');
      await find('.guideAnswer').waitFor();
      assert.equal(await help('provider', 'local').getAttribute('aria-pressed'), 'true');
    };
    const questionBox = find('#aiQuestion');
    const totals = find('#aiTotals');
    const model = find('[name=aiModel]');
    const tab = async (id) => {
      await click('provider', id);
      await ready();
      assert.equal(await help('provider', id).getAttribute('aria-pressed'), 'true');
      assert.equal(await questionBox.inputValue(), '');
      assert.equal(await totals.isChecked(), false);
      assert.equal(await find('#shareSummary').isVisible(), false);
      assert.equal(await find('.aiResponse').count(), 0);
    };
    const review = async (text) => {
      await questionBox.fill(text);
      await click('review');
      await help('send').waitFor();
      await ready();
      return find('.assistCard pre').first().textContent();
    };
    const sent = async (name) => {
      await click('send');
      await find('.aiText').waitFor();
      assert.equal(await find('.aiText').textContent(), 'Offline ' + name + ' answer ' + untrusted);
      assert.equal(await find('#untrusted').count(), 0);
      assert.equal(await questionBox.inputValue(), '');
      assert.equal(await totals.isChecked(), false);
    };
    const state = async () => page.evaluate(async () => (await window.sj.invoke('init', {})).value);
    const dialog = find('dialog[open]');
    step = 'offline guide';
    await local();
    assert.equal(await find('.localText').textContent(), summary(first));
    await click('lesson', 'backup');
    assert.match(await find('.localText').innerText(), /Restore copy/);
    assert.equal((await trace()).probes, 0);
    assert.deepEqual((await trace()).calls, []);
    console.log('PASS Offline guide and zero initial provider requests');
    step = 'decline, plan sharing disabled, browser and clipboard';
    await tab('chatgpt');
    await questionBox.fill('A test question');
    await click('copy');
    await find('#assistantStatus').filter({ hasText: 'Question copied' }).waitFor();
    assert.match((await trace()).copied[0], /A test question$/);
    assert.doesNotMatch((await trace()).copied[0], /148\.45|Selected business/);
    await click('browser');
    await click('connect');
    await find('#assistantStatus').filter({ hasText: 'declined' }).waitFor();
    assert.equal(await dialog.count(), 0);
    await click('connect');
    await find('.linkedProvider').filter({ hasText: 'Plan usage is off' }).waitFor();
    assert.equal(await help('review').count(), 0);
    assert.equal((await trace()).models, 0);
    assert.equal(await dialog.count(), 0);
    step = 'welcome after consent';
    await click('connect');
    await dialog.filter({ hasText: 'ChatGPT plan connected' }).waitFor();
    await dialog.locator('[data-help=usage]').click();
    await dialog.locator('footer [data-do=close]').click();
    await model.waitFor();
    await ready();
    assert.deepEqual((await trace()).opened, ['https://chatgpt.com/', 'https://chatgpt.com/settings/usage']);
    assert.equal((await trace()).calls.length, 0);
    console.log('PASS Decline, sharing off, approval, welcome and mocked clipboard/browser');
    step = 'review, edit, consent and untrusted text';
    await model.selectOption('test-choice');
    assert.equal(await review(question), question);
    assert.equal(await find('#untrusted').count(), 0);
    assert.equal((await trace()).calls.length, 0);
    await click('edit');
    await ready();
    assert.equal(await questionBox.inputValue(), question);
    await totals.check();
    assert.equal(await find('#shareSummary').textContent(), summary(first));
    const explicit = await review(question);
    assert.equal(explicit, question + '\n\nSelected business summary\n' + summary(first));
    assert.doesNotMatch(explicit, /Hidden Test Co|Fictional Customer|Private test note|HIDDEN-1/);
    await find('.assistCard details summary').click();
    assert.equal(await find('.assistCard details pre').textContent(), instructions);
    assert.equal((await trace()).calls.length, 0);
    await sent('chatgpt');
    assert.deepEqual((await trace()).calls, [
      { name: 'chatgpt', model: 'test-choice', input: explicit, instructions },
    ]);
    console.log('PASS Explicit review and exact totals consent, escaped response, no implicit send');
    step = 'failed remote sign-out after local logout';
    await questionBox.fill('Sensitive draft');
    await totals.check();
    await click('disconnect');
    await find('#assistantStatus').filter({ hasText: 'Signed out locally' }).waitFor();
    await help('connect').waitFor();
    assert.equal(await questionBox.inputValue(), '');
    assert.equal(await totals.isChecked(), false);
    assert.equal(await find('.aiResponse').count(), 0);
    assert.deepEqual((await trace()).disconnected, ['chatgpt']);
    console.log('PASS Failed remote sign-out clears draft, previous reply and totals consent');
    step = 'clear on navigation and one-time welcome';
    await questionBox.fill('Leave this draft behind');
    await action('nav:home');
    await find('.metrics').waitFor();
    await local();
    await tab('chatgpt');
    await click('connect');
    await model.waitFor();
    await ready();
    assert.equal(await dialog.count(), 0);
    step = 'Claude verification, text only and clear';
    await tab('claude');
    const secret = find('input[name=claudeKey]');
    assert.equal(await secret.getAttribute('type'), 'password');
    await secret.fill(fakeKey);
    await click('connect');
    await model.waitFor();
    await ready();
    assert.equal(await secret.count(), 0);
    assert.equal(await review('A fresh question'), 'A fresh question');
    await sent('claude');
    assert.deepEqual((await trace()).calls[1], {
      name: 'claude',
      model: 'test-default',
      input: 'A fresh question',
      instructions,
    });
    await click('clear');
    await find('.aiResponse').waitFor({ state: 'detached' });
    await click('disconnect');
    await secret.waitFor();
    assert.equal(await secret.inputValue(), '');
    assert.deepEqual((await trace()).disconnected, ['chatgpt', 'claude']);
    console.log('PASS Navigation clears the draft, welcome appears once, Claude excludes totals by default');
    step = 'cancellation';
    await tab('chatgpt');
    await click('models');
    await model.waitFor();
    await ready();
    await review(waitForCancellation);
    await click('send');
    await help('cancel').waitFor();
    await click('cancel');
    await ready();
    assert.equal((await trace()).cancelled, 1);
    assert.equal(await find('.aiResponse').count(), 0);
    step = 'switch businesses';
    await click('models');
    await model.waitFor();
    await ready();
    await review('Question only for the first business');
    await sent('chatgpt');
    assert.deepEqual((await state()).book, first.book);
    await action('switcher');
    await action('switch:' + other.book.id);
    await find('.metrics').waitFor();
    await local();
    assert.equal(await find('.localText').textContent(), summary(other));
    await tab('chatgpt');
    assert.doesNotMatch(
      await find('#assistant').innerText(),
      /first business|148\.45|Offline chatgpt answer/,
    );
    assert.deepEqual((await state()).book, other.book);
    step = 'change business during a request';
    await click('models');
    await model.waitFor();
    await ready();
    await review(waitForCancellation);
    await click('send');
    await help('cancel').waitFor();
    await action('switcher');
    await action('switch:' + first.book.id);
    await find('.metrics').waitFor();
    await local();
    assert.equal(await find('.localText').textContent(), summary(first));
    assert.equal((await trace()).calls.length, 5);
    assert.equal((await trace()).cancelled, 2);
    assert.deepEqual((await state()).book, first.book);
    assert.deepEqual((await trace()).blocked, []);
    assert.equal(fs.existsSync(path.join(dir, 'assistant-connections')), false);
    assert.deepEqual(errors, []);
    console.log('PASS Cancellation and business isolation with unchanged books and no external requests');
    console.log('ASSISTANT SMOKE OK');
  } catch (e) {
    console.error('Failed during ' + step, e);
    if (page)
      console.error(
        await page
          .locator('#assistantStatus,dialog[open] h2')
          .allTextContents()
          .catch(() => []),
      );
    if (errors.length) console.error(errors);
    process.exitCode = 1;
  } finally {
    if (app) await app.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
if (process.versions.electron) launchFixture();
else
  smoke().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
