'use strict';

// Test only the controller boundary. No account, network, browser, clipboard,
// disk, OS key store or Electron session is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAssistant } = require('./app/assistant');
const aid = require('./app/aid');

const question = 'How do I check outstanding invoices?';
const key = 'synthetic-controller-key';
const secret = 'synthetic-private-token';
const email = 'person@example.invalid';
const model = 'sample-model';
const answer = 'Open Reports and choose Outstanding.';

function memoryState() {
  return {
    rev: 2,
    book: {
      id: 'book-private',
      name: 'Sensitive Company',
      email: 'sensitive@example.invalid',
      currency: 'MYR',
      features: { invoices: true },
      entries: [
        {
          id: 'doc-private',
          type: 'invoice',
          reference: 'REF-PRIVATE',
          party: 'Sensitive Customer',
          description: 'Sensitive Notes',
          amount: 12000,
        },
      ],
      orders: [],
    },
    books: [{ name: 'Sensitive Other Business' }],
    report: {
      cash: 2000,
      income: 12000,
      expense: 0,
      profit: 12000,
      equity: 12000,
      receivable: 10000,
      payable: 0,
      open: { 'doc-private': 10000 },
      lines: [{ account: 'Sensitive category' }],
    },
  };
}

function fixture() {
  const state = memoryState();
  const prefs = new Map();
  const calls = [],
    copies = [],
    opened = [];
  const account = { id: 'account-a', label: 'Sample account', active: true, connected: true };
  const vault = {
    available: () => true,
    record: () => assert.fail('Provider doubles need no vault records'),
  };
  function provider(name) {
    const handlers = {
      status: async () => ({ connected: true, sharing: true, email, accessToken: secret, key }),
      accounts: async () => [{ ...account, refreshToken: secret, key }],
      connect: async () => ({ key }),
      signIn: async () => ({ accessToken: secret }),
      disconnect: async () => {},
      select: async () => {},
      models: async () => [{ id: model, label: 'Sample', hiddenToken: secret }],
      ask: async () => answer,
    };
    return Object.fromEntries(
      Object.entries(handlers).map(([operation, handler]) => [
        operation,
        async (args) => {
          calls.push({ name, operation, args });
          return handler(args);
        },
      ]),
    );
  }
  const providers = { chatgpt: provider('chatgpt'), claude: provider('claude') };
  const store = {
    state: () => structuredClone(state),
    pref: (k) => prefs.get(k),
    set: (k, v) => prefs.set(k, v),
  };
  const controller = createAssistant({
    store,
    providers,
    vault,
    copy: (value) => copies.push(value),
    openExternal: async (url) => opened.push(url),
    fetch: () => assert.fail('Unexpected network call'),
  });
  const run = (op, details = {}) =>
    controller.run({ op, id: state.book.id, rev: state.rev, provider: 'chatgpt', ...details });
  const review = async (details = {}) => {
    await run('models', { provider: details.provider || 'chatgpt' });
    return run('review', { model, question, ...details });
  };
  const asks = () => calls.filter((c) => c.operation === 'ask');
  return {
    state,
    run,
    review,
    asks,
    providers,
    calls,
    copies,
    opened,
    prefs,
    vault,
    controller,
    account,
  };
}

function noPrivateFields(value) {
  const text = JSON.stringify(value);
  for (const sensitive of [
    secret,
    key,
    email,
    'sensitive',
    'book-private',
    'doc-private',
    'ref-private',
    'account-a',
  ]) {
    assert.ok(!text.toLowerCase().includes(sensitive), 'A private field crossed the boundary');
  }
}

test('Offline guide never touches providers, protected storage, clipboard, browser or settings', async () => {
  const f = fixture(),
    initial = structuredClone(f.state);
  f.vault.available = () => assert.fail('No key store needed');
  const result = await f.run('guide', { provider: undefined });
  assert.deepEqual(result, { lessons: aid.lessons(f.state), summary: aid.summary(f.state) });
  noPrivateFields(result);
  assert.deepEqual(f.state, initial);
  assert.equal(f.prefs.size, 0);
  assert.deepEqual([...f.calls, ...f.opened, ...f.copies], []);
});

test('An empty account list does not require a proactive key store probe', async () => {
  const f = fixture();
  f.vault.available = () => assert.fail('No key store probe for status');
  f.providers.chatgpt.status = async () => ({ connected: false, sharing: false });
  f.providers.chatgpt.accounts = async () => [];
  f.providers.claude.status = async () => ({ connected: false });
  assert.deepEqual(await f.run('status'), { connected: false, sharing: false, email: '', accounts: [] });
  assert.deepEqual(await f.run('status', { provider: 'claude' }), { connected: false });
});

test('Unavailable storage blocks new connections but keeps local help and deliberate copying available', async () => {
  const f = fixture();
  f.vault.available = () => false;
  for (const provider of ['chatgpt', 'claude']) {
    await assert.rejects(f.run('connect', { provider, key }), /storage/i);
  }
  await f.run('guide');
  await f.run('copy', { question });
  assert.equal(f.copies.length, 1);
  assert.ok(f.copies[0].endsWith(question));
  assert.doesNotMatch(f.copies[0], /MYR|summary/i);
  await f.run('copy', { question, include: true, provider: 'claude' });
  assert.ok(f.copies[1].endsWith(aid.summary(f.state)));
  noPrivateFields(f.copies);
  assert.deepEqual([...f.calls, ...f.opened], []);
});

test('Opening help pages uses a fixed destination and never appends prompts or credentials', async () => {
  const f = fixture();
  for (const page of ['https://example.invalid', 'constructor', 'unknown']) {
    await assert.rejects(f.run('open', { page }), /Unknown page/);
  }
  await f.run('open', { page: 'usage', question, key, include: true });
  await f.run('open', { page: 'claude', question, key, include: true });
  assert.deepEqual(f.opened, ['https://chatgpt.com/settings/usage', 'https://claude.ai/new']);
  assert.deepEqual([...f.calls, ...f.copies], []);
});

for (const provider of ['chatgpt', 'claude']) {
  test(provider + ' only sends the exact reviewed question and selected model, once', async () => {
    const f = fixture();
    const preview = await f.review({ provider, question: '   ' + question + '  ', include: 'true' });
    assert.equal(preview.input, question);
    assert.equal(preview.instructions, aid.instructions);
    assert.ok(preview.token);
    assert.equal(f.asks().length, 0);
    const result = await f.run('send', {
      token: preview.token,
      provider,
      question: 'Unreviewed',
      include: true,
      model: 'other-model',
      instructions: 'Unreviewed',
      key,
    });
    assert.deepEqual(result, { answer });
    const [ask] = f.asks();
    assert.equal(ask.name, provider);
    const { signal, ...payload } = ask.args;
    assert.ok(signal instanceof AbortSignal);
    assert.deepEqual(payload, { model, input: preview.input, instructions: preview.instructions });
    noPrivateFields([preview, result, payload]);
    await assert.rejects(f.run('send', { provider, token: preview.token }), /review/i);
    assert.equal(f.asks().length, 1);
    assert.ok(f.calls.every((c) => c.name === provider));
  });
}

test('Only an explicit opt-in shares aggregate amounts from the active book, never renderer totals', async () => {
  const f = fixture();
  const preview = await f.review({ include: true, summary: 'Sensitive override' });
  assert.equal(preview.input, question + '\n\nSelected business summary\n' + aid.summary(f.state));
  assert.match(preview.input, /MYR 100\.00 \(1 open invoice\)/);
  assert.equal(f.asks().length, 0);
  await f.run('send', { token: preview.token });
  assert.equal(f.asks()[0].args.input, preview.input);
  noPrivateFields([preview, f.asks()]);
  f.state.report = null;
  await assert.rejects(f.review({ include: true }), /summary/i);
  assert.equal((await f.review()).input, question);
});

test('Unknown providers, unavailable models and unreviewed sends are rejected', async () => {
  const f = fixture();
  await assert.rejects(f.run('models', { provider: 'other' }), /provider/i);
  await assert.rejects(f.run('review', { model, question }), /model/i);
  await assert.rejects(f.run('send', { token: 'unknown' }), /review/i);
  assert.equal(f.calls.length, 0);
  f.providers.chatgpt.models = async () => [
    null,
    { id: 'missing-label' },
    { id: model, label: 'Visible', key },
    { id: 'z'.repeat(257), label: 'too long' },
  ];
  assert.deepEqual(await f.run('models'), [{ id: model, label: 'Visible' }]);
  await assert.rejects(f.run('review', { model: 'hidden', question }), /model/i);
  await assert.rejects(f.run('review', { model, question, provider: 'claude' }), /model/i);
  f.providers.chatgpt.models = async () => [];
  await assert.rejects(f.run('models'), /no models/i);
  await assert.rejects(f.run('review', { model, question }), /model/i);
  assert.equal(f.asks().length, 0);
});

test('Empty, oversized and credential-shaped questions cannot be reviewed or copied', async () => {
  const f = fixture();
  await f.run('models');
  const credentialExamples = [
    'sk-' + 'example-only',
    'Bearer ' + 'synthetic-placeholder',
    'ghp_' + 'fictional_example',
    '-----BEGIN ' + 'PRIVATE KEY-----',
  ];
  for (const question of ['', ' \t ', 'x'.repeat(3001), null, {}, ...credentialExamples]) {
    for (const op of ['review', 'copy'])
      await assert.rejects(f.run(op, { question, model }), /question|credentials/i);
  }
  assert.equal((await f.run('review', { model, question: 'x'.repeat(3000) })).input.length, 3000);
  assert.equal(f.asks().length, 0);
  assert.equal(f.copies.length, 0);
});

test('Discard, cancel, replacement, token mismatch and wrong provider each invalidate a review', async () => {
  const f = fixture();
  for (const event of ['discard', 'cancel', 'replacement', 'token', 'provider']) {
    const { token } = await f.review({ include: true });
    if (event === 'replacement') {
      const fresh = await f.run('review', { model, question: 'Another question' });
      assert.notEqual(fresh.token, token);
    } else if (event === 'token' || event === 'provider') {
      await assert.rejects(
        f.run('send', event === 'token' ? { token: 'wrong' } : { provider: 'claude', token }),
        /review/i,
      );
    } else await f.run(event);
    await assert.rejects(f.run('send', { token }), /review/i);
  }
  assert.equal(f.asks().length, 0);
});

test('Review expires after five minutes without calling a provider', async (t) => {
  const f = fixture(),
    now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  const { token } = await f.review();
  clock.mock.mockImplementation(() => now + 300001);
  await assert.rejects(f.run('send', { token }), /review/i);
  assert.equal(f.asks().length, 0);
});

test('Account and key operations expose only selected display fields', async () => {
  const f = fixture();
  const chat = await f.run('connect', { accountId: 'new', key });
  assert.deepEqual(chat, { connected: true, sharing: true, email, accounts: [f.account] });
  const signIn = f.calls.find((c) => c.operation === 'signIn');
  assert.equal(signIn.args.accountId, 'new');
  assert.ok(!Object.hasOwn(signIn.args, 'key'));
  assert.equal(await f.run('welcome'), true);
  assert.equal(await f.run('welcome'), false);
  assert.equal(await f.run('welcome', { provider: 'claude' }), false);
  const claude = await f.run('connect', { provider: 'claude', key: '  ' + key + '  ' });
  assert.deepEqual(claude, { connected: true });
  assert.deepEqual(await f.run('status', { provider: 'claude' }), { connected: true });
  assert.equal(f.calls.find((c) => c.operation === 'connect').args.key, key);
  assert.ok(!f.calls.some((c) => c.name === 'claude' && c.operation === 'accounts'));
  assert.ok(!JSON.stringify([chat, claude, ...f.prefs]).includes(secret));
  assert.ok(!JSON.stringify([chat, claude, ...f.prefs]).includes(key));
  assert.equal(f.asks().length, 0);
});

test('Changing account, disconnecting or changing provider clears pending content and model selection', async () => {
  const f = fixture();
  for (const [op, options] of [
    ['select', { accountId: 'account-b' }],
    ['disconnect', {}],
    ['connect', { provider: 'claude', key }],
    ['models', { provider: 'claude' }],
  ]) {
    const { token } = await f.review();
    await f.run(op, options);
    await assert.rejects(f.run('send', { token }), /review/i);
    await assert.rejects(f.run('review', { question, model }), /model/i);
  }
  assert.equal(f.calls.find((c) => c.operation === 'select').args.accountId, 'account-b');
  await assert.rejects(f.run('select', { provider: 'claude', accountId: 'account-b' }), /ChatGPT/);
  assert.equal(f.asks().length, 0);
});

test('A changed revision or a different business invalidates stale inputs before any send', async () => {
  const f = fixture();
  const { token } = await f.review({ include: true });
  const old = { id: f.state.book.id, rev: f.state.rev };
  f.state.rev++;
  for (const op of ['send', 'guide', 'copy', 'models']) {
    await assert.rejects(f.run(op, { ...old, question, token }), /books changed/i);
  }
  await assert.rejects(f.run('send', { token }), /review/i);
  const next = await f.review();
  f.state.book.id = 'another-private-book';
  await assert.rejects(f.run('send', { token: next.token }), /review/i);
  await assert.rejects(f.run('review', { model, question }), /model/i);
  assert.equal(f.asks().length, 0);
  assert.equal(f.copies.length, 0);
});

for (const op of ['models', 'send']) {
  for (const interrupt of ['cancel', 'revise', 'switch']) {
    test(op + ' discards a late response after ' + interrupt, async () => {
      const f = fixture();
      const request = op === 'send' ? await f.review() : {};
      let resolve, signal;
      f.providers.chatgpt[op === 'send' ? 'ask' : 'models'] = (args) => {
        signal = args.signal;
        return new Promise((done) => {
          resolve = done;
        });
      };
      const inFlight = f.run(op, { token: request.token });
      assert.ok(signal && !signal.aborted);
      await assert.rejects(f.run('models'), /current request/i);
      if (interrupt === 'cancel') {
        await f.run('cancel');
        assert.ok(signal.aborted);
      } else if (interrupt === 'revise') f.state.rev++;
      else f.state.book.id = 'other-book';
      resolve(op === 'send' ? 'Late answer' : [{ id: model, label: 'Late model' }]);
      await assert.rejects(
        inFlight,
        interrupt === 'cancel' ? /cancelled|timed out/i : /books changed/i,
      );
      if (op === 'models') await assert.rejects(f.run('review', { model, question }), /model/i);
    });
  }
}

test('Unexpected provider errors hide transport details and consume the token without retry', async () => {
  const f = fixture();
  const { token } = await f.review();
  let requests = 0;
  f.providers.chatgpt.ask = async () => {
    requests++;
    throw new Error('Transport error ' + secret + ' ' + key + ' ' + email);
  };
  await assert.rejects(f.run('send', { token }), (error) => {
    noPrivateFields(error.message);
    return /could not finish/i.test(error.message);
  });
  await assert.rejects(f.run('send', { token }), /review/i);
  assert.equal(requests, 1);
  const next = await f.review();
  f.providers.chatgpt.ask = async () => {
    throw Object.assign(Error('Usage limit reached.'), { userSafe: true });
  };
  await assert.rejects(f.run('send', { token: next.token }), /^Error: Usage limit reached\.$/);
});

test('Invalid replies never expose an object, empty text or excessive output', async () => {
  const f = fixture();
  for (const reply of [null, { key, secret }, '', '   ', 'x'.repeat(100001)]) {
    f.providers.claude.ask = async () => reply;
    const { token } = await f.review({ provider: 'claude' });
    await assert.rejects(f.run('send', { provider: 'claude', token }), /empty or too long/i);
  }
  const max = 'x'.repeat(100000);
  f.providers.claude.ask = async () => max;
  const { token } = await f.review({ provider: 'claude' });
  assert.equal((await f.run('send', { provider: 'claude', token })).answer.length, max.length);
});

for (const op of ['status', 'connect', 'select', 'disconnect', 'welcome']) {
  test(
    'A cancelled ' + op + ' cannot return stale account details or set the welcome flag',
    async () => {
      const f = fixture();
      const started = Promise.withResolvers(),
        late = Promise.withResolvers();
      f.providers.chatgpt.status = async () => {
        started.resolve();
        return late.promise;
      };
      const running = f.run(op, { accountId: 'account-b' });
      await started.promise;
      f.controller.cancel();
      late.resolve({ email, connected: true, sharing: true });
      await assert.rejects(running, /cancelled|timed out/i);
      assert.equal(f.prefs.size, 0);
    },
  );
}

test('Switching books while reading an account list discards the old result', async () => {
  const f = fixture();
  const started = Promise.withResolvers(),
    late = Promise.withResolvers();
  f.providers.chatgpt.accounts = async () => {
    started.resolve();
    return late.promise;
  };
  const running = f.run('status');
  await started.promise;
  f.state.book.id = 'other-book';
  late.resolve([f.account]);
  await assert.rejects(running, /books changed/i);
});
