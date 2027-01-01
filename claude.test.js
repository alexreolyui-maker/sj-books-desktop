'use strict';

// Offline only. Every client receives a local fake transport and key store.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createClaude } = require('./app/claude');

const key = ['sk', 'ant', 'api03', 'example_for_testing_only'].join('-');
const question = {
  model: 'claude-example',
  instructions: 'Offer read-only help.',
  input: 'How do I export?',
};
const endpoint = 'https://api.anthropic.com/v1/';
const listing = (more = {}) =>
  Response.json({ data: [{ id: question.model, display_name: 'Example' }], has_more: false, ...more });
const answer = (text) => Response.json({ content: [{ type: 'text', text }], stop_reason: 'end_turn' });
function fixture(dispatch, initial = null) {
  let value = initial;
  const calls = [],
    writes = [];
  const client = createClaude({
    load: async () => value,
    save: async (next) => {
      writes.push(next);
      value = next;
    },
    fetch: async (url, options) => {
      calls.push({ url, options });
      return dispatch(url, options);
    },
  });
  return { client, calls, writes };
}
const noSecrets = (error) => {
  assert.equal(error.userSafe, true);
  const debug = error.stack + JSON.stringify(error);
  assert(!debug.includes(key));
  assert(!debug.includes('private data'));
  return true;
};

test('connect verifies a workspace key by listing models, then stores only the key', async () => {
  const { client, calls, writes } = fixture(() => listing());
  assert.deepEqual(await client.status(), { connected: false });
  assert.equal(calls.length, 0);
  assert.deepEqual(await client.connect({ key: ' ' + key + ' ' }), { connected: true });
  assert.deepEqual(writes, [key]);
  assert.equal(calls.length, 1);
  const { url, options } = calls[0];
  assert.equal(url, endpoint + 'models?limit=100');
  assert.equal(options.method, 'GET');
  assert.equal(options.redirect, 'error');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.headers['x-api-key'], key);
  assert.equal(options.headers['anthropic-version'], '2026-10-21');
  assert.equal(options.headers.authorization, undefined);
  assert.equal(options.body, undefined);
  assert.deepEqual(await client.status(), { connected: true });
  assert.equal(calls.length, 1);
  assert.deepEqual(await client.disconnect(), { connected: false });
  assert.deepEqual(writes, [key, null]);
  assert.deepEqual(await client.status(), { connected: false });
  await assert.rejects(client.ask(question), /connect/i);
  await assert.rejects(client.models(), /connect/i);
  assert.equal(calls.length, 1);
});

test('rejects OAuth, session and non-developer keys before calling the network', async () => {
  const { client, calls, writes } = fixture(() => listing());
  for (const bad of [
    null,
    42,
    {},
    '',
    'Bearer ' + key,
    key.replace('api03', 'oat01'),
    key.replace('api03', 'admin01'),
    key.replace('api03', 'ort01'),
    'sessionKey=example',
    key + '\r\nx-test: invalid',
  ]) {
    await assert.rejects(client.connect({ key: bad }), noSecrets);
  }
  assert.deepEqual(calls, []);
  assert.deepEqual(writes, []);
});

test('models are paginated, deduplicated and contain only display fields', async () => {
  const { client, calls } = fixture(
    (url) =>
      url.includes('after_id=')
        ? listing({
            data: [
              { id: 'claude-other', display_name: 'Second', private: 'private data' },
              { id: 'claude-bad-label', display_name: key },
              { id: 'claude-hidden', lifecycle: 'retired' },
              { id: 'not a model' },
              { id: 'claude-' + key },
              { id: question.model, display_name: 'Example' },
            ],
          })
        : listing({ has_more: true, last_id: question.model }),
    key,
  );
  const models = await client.models();
  assert.deepEqual(models, [
    { id: question.model, label: 'Example' },
    { id: 'claude-other', label: 'Second' },
    { id: 'claude-bad-label', label: 'claude-bad-label' },
  ]);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, endpoint + 'models?limit=100&after_id=claude-example');
});

test('failed key verification, redirect, empty results and repeated cursors cannot replace a working key', async () => {
  for (const reply of [
    () => Response.redirect('https://example.invalid/blocked'),
    () => Response.json({ error: { message: key } }, { status: 401 }),
    () => listing({ data: [] }),
    () => listing({ has_more: true, last_id: 'broken' }),
    () => listing({ has_more: true, last_id: 'https://example.invalid/blocked' }),
    () => Response.json({ other: 'private data' }),
  ]) {
    const { client, calls, writes } = fixture(reply, key);
    await assert.rejects(client.connect({ key: key + 'x' }), noSecrets);
    assert.deepEqual(writes, []);
    assert.deepEqual(await client.status(), { connected: true });
    assert(calls.length <= 2);
    assert(calls.every((c) => c.url.startsWith(endpoint + 'models?') && c.options.redirect === 'error'));
  }
});

test('ask submits only the intended message and returns only text blocks', async () => {
  const { client, calls } = fixture(
    () =>
      Response.json({
        stop_reason: 'end_turn',
        content: [
          { type: 'thinking', thinking: 'private data' },
          { type: 'text', text: 'First part.' },
          { type: 'text', text: 'Second part.' },
        ],
      }),
    key,
  );
  assert.equal(
    await client.ask({ ...question, url: 'https://example.invalid', books: 'private data', tools: ['file'] }),
    'First part.\nSecond part.',
  );
  assert.equal(calls.length, 1);
  const { url, options } = calls[0];
  assert.equal(url, endpoint + 'messages');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers['content-type'], 'application/json');
  assert.equal(options.headers['x-api-key'], key);
  assert(!options.body.includes(key));
  assert.deepEqual(JSON.parse(options.body), {
    model: question.model,
    max_tokens: 4096,
    stream: false,
    system: question.instructions,
    messages: [{ role: 'user', content: question.input }],
  });
});

test('empty, malformed, oversized or credential-bearing requests stay local', async () => {
  const { client, calls } = fixture(() => answer('Unexpected'), key);
  for (const patch of [
    { model: '../other' },
    { model: 'https://example.invalid' },
    { input: ' ' },
    { input: key },
    { instructions: key },
    { input: [] },
    { input: '中'.repeat(90000) },
  ]) {
    await assert.rejects(client.ask({ ...question, ...patch }), noSecrets);
  }
  assert.deepEqual(calls, []);
});

test('never expose HTTP error bodies, transport errors, key storage exceptions or reflected credentials', async () => {
  for (const status of [400, 401, 402, 403, 404, 413, 429, 500, 529]) {
    const { client } = fixture(() => new Response('private data ' + key, { status }), key);
    await assert.rejects(client.ask(question), (e) => {
      assert.equal(e.status, status);
      return noSecrets(e);
    });
  }
  const fail = async () => {
    throw new Error('private data ' + key);
  };
  const client = createClaude({ load: fail, save: fail, fetch: async () => listing() });
  await assert.rejects(client.status(), noSecrets);
  await assert.rejects(client.connect({ key }), noSecrets);
  await assert.rejects(client.disconnect(), noSecrets);
  for (const reply of [
    fail,
    () => answer(key),
    () => new Response('invalid ' + key),
    () => new Response(new Uint8Array([255])),
    () => Response.json({ content: [{ type: 'thinking', thinking: 'private data' }] }),
    () => Response.json({ content: [{ type: 'text', text: 'partial' }], stop_reason: 'max_tokens' }),
    () => Response.json({ content: [{ type: 'text', text: 'partial' }], stop_reason: 'tool_use' }),
  ]) {
    await assert.rejects(fixture(reply, key).client.ask(question), noSecrets);
  }
});

test('response limit protects against both advertised size and oversized decoded streams', async () => {
  const oversized = fixture(
    () => new Response('{}', { headers: { 'content-length': String(2 ** 21) } }),
    key,
  );
  await assert.rejects(oversized.client.ask(question), /too large/);
  let cancelled = false;
  const stream = new ReadableStream({
    pull(c) {
      c.enqueue(new Uint8Array(65536));
    },
    cancel() {
      cancelled = true;
    },
  });
  await assert.rejects(fixture(() => new Response(stream), key).client.ask(question), /too large/);
  assert.equal(cancelled, true);
});

test('caller cancellation and disconnect stop requests without leaking abort reasons', async () => {
  const c = new AbortController();
  c.abort(new Error(key));
  const first = fixture(() => listing(), key);
  await assert.rejects(
    first.client.ask({ ...question, signal: c.signal }),
    (e) => e.name === 'AbortError' && noSecrets(e),
  );
  assert.equal(first.calls.length, 0);
  const began = Promise.withResolvers();
  const { client, writes } = fixture(
    (url, { signal }) =>
      new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('private data ' + key)), { once: true });
        began.resolve();
      }),
  );
  const pending = assert.rejects(client.connect({ key }), (e) => e.name === 'AbortError' && noSecrets(e));
  await began.promise;
  await client.disconnect();
  await pending;
  assert.deepEqual(writes, [null]);
});

test('disconnect wins even if a previous write to the key store is still running', async () => {
  const started = Promise.withResolvers(),
    release = Promise.withResolvers();
  let saved;
  const client = createClaude({
    load: async () => saved,
    fetch: async () => listing(),
    save: async (next) => {
      if (next) {
        started.resolve();
        await release.promise;
      }
      saved = next;
    },
  });
  const first = assert.rejects(client.connect({ key }), (e) => e.name === 'AbortError' && noSecrets(e));
  await started.promise;
  const second = client.disconnect();
  release.resolve();
  await Promise.all([first, second]);
  assert.equal(saved, null);
  assert.deepEqual(await client.status(), { connected: false });
});
