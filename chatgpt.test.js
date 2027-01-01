'use strict';

// Offline fixtures only. The temporary issuer is generated for this process.
// The browser simulation calls only the ephemeral loopback HTTP listener.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, generateKeyPairSync, sign, createHash } = require('node:crypto');
const http = require('node:http');
const { createChatGPT } = require('./app/chatgpt');
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture', alg: 'RS256', use: 'sig' };
const issuer = 'https://auth.openai.com',
  resource = 'https://api.openai.com/v1';
const scope = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const usageUrl = 'https://chatgpt.com/settings/usage';
const privateMarker = 'sensitive-fixture-' + randomUUID();
const payload = { model: 'sample-model', instructions: 'Reply briefly.', input: 'Show the total.' };
const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
function token(claims) {
  const input = encode({ alg: 'RS256', kid: 'fixture' }) + '.' + encode(claims);
  return input + '.' + sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url');
}
function callback(uri, values) {
  const url = new URL(uri);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.protocol, 'http:');
  url.search = new URLSearchParams(values).toString();
  return new Promise((resolve, reject) => {
    http
      .get(url, (r) => {
        let message = '';
        r.setEncoding('utf8');
        r.on('data', (d) => (message += d));
        r.on('end', () => resolve({ message, status: r.statusCode }));
      })
      .on('error', reject);
  });
}
const eventStream = (events) => {
  const bytes = Buffer.from(
    events.map((e) => 'event: ' + e.type + '\r\ndata: ' + JSON.stringify(e) + '\r\n\r\n').join(''),
  );
  return new Response(
    new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.subarray(i, i + 3));
        c.close();
      },
    }),
  );
};
const completed = [
  { type: 'response.output_text.delta', delta: 'Total €' },
  { type: 'response.output_text.delta', delta: '12.' },
  { type: 'response.completed' },
];
const safe = (error) => Boolean(error.userSafe && !error.message.includes(privateMarker));
function fixture() {
  const f = {
    calls: [],
    urls: [],
    saves: [],
    client: 'client_A',
    subject: 'user-a',
    email: 'demo@example.test',
    scope,
    claims: {},
    cb: {},
    access: privateMarker + 'access',
    refresh: privateMarker + 'refresh',
    results: completed,
  };
  f.options = {
    load: async () => structuredClone(f.saved),
    save: async (data) => {
      if (f.failSave) throw Error(privateMarker);
      await new Promise((resolve) => setImmediate(resolve));
      f.saved = structuredClone(data);
      f.saves.push(f.saved);
    },
    openBrowser: async (url) => {
      const { origin, pathname, searchParams } = new URL(url);
      const q = Object.fromEntries(searchParams);
      f.urls.push({ endpoint: origin + pathname, ...q });
      f.beforeBrowser = f.saved?.host;
      if (f.browser) return f.browser(q);
      const params = { code: privateMarker + '-code', state: q.state, ...f.cb };
      if (q.client_id === 'dynamic_agent_client' && !f.noClient) params.client_id = f.client;
      f.reply = await callback(q.redirect_uri, params);
    },
    fetch: async (url, options) => {
      const body =
        typeof options.body === 'string' && url.startsWith(issuer)
          ? Object.fromEntries(new URLSearchParams(options.body))
          : null;
      f.calls.push({ url, options, body });
      if (url === issuer + '/api/accounts/oauth/token') {
        const re = body.grant_type === 'refresh_token';
        f.savedBeforeExchange = f.saved.registrations.some((a) => a.client === body.client_id);
        if (f.tokenError)
          return Response.json(
            { error: f.tokenError, message: privateMarker },
            { status: f.httpStatus || 400 },
          );
        const seconds = Math.floor(Date.now() / 1000);
        const auth = f.urls.at(-1);
        const id_token = token({
          iss: issuer,
          aud: body.client_id,
          sub: f.subject,
          iat: seconds,
          exp: seconds + 3600,
          email: f.email,
          email_verified: true,
          nonce: auth?.nonce,
          ...f.claims,
        });
        return Response.json({
          token_type: 'Bearer',
          access_token: f.access + (re ? '2' : ''),
          refresh_token: f.refresh + (re ? '2' : ''),
          expires_in: 3600,
          scope: f.scope,
          ...(!re || f.refreshIdentity ? { id_token } : {}),
          ...f.tokenExtras,
        });
      }
      if (url === issuer + '/.well-known/jwks.json') return Response.json({ keys: [f.issuerKey || jwk] });
      if (url === issuer + '/.well-known/openid-configuration')
        return Response.json({ issuer, revocation_endpoint: f.revokeUrl || issuer + '/oauth/revoke' });
      if (url === issuer + '/oauth/revoke') return new Response(null, { status: f.revokeStatus || 200 });
      if (url === resource + '/models')
        return Response.json({
          models: [
            { slug: 'sample-model', display_name: 'Demo model', visibility: 'list' },
            { slug: 'internal', display_name: 'Hidden', visibility: 'hide' },
            { slug: 'other-model', display_name: 'Second', visibility: 'list' },
          ],
        });
      if (url === resource + '/responses') {
        if (f.responseError)
          return Response.json(
            { error: { message: privateMarker, code: f.responseError } },
            { status: f.httpStatus || 400 },
          );
        if (f.request) return f.request(options);
        return eventStream(f.results);
      }
      throw Error('Unexpected URL in isolated test');
    },
  };
  f.api = createChatGPT(f.options);
  return f;
}

test('registration persists host then issued client before token exchange and returns only safe status', async () => {
  const f = fixture();
  assert.deepEqual(await f.api.status(), { connected: false, sharing: false, email: '', usageUrl });
  assert.equal(f.saved, undefined);
  const result = await f.api.signIn();
  assert.deepEqual(result, { connected: true, sharing: true, email: f.email, usageUrl });
  assert.equal(f.reply.status, 200);
  assert(!f.reply.message.includes(privateMarker));
  assert.equal(f.savedBeforeExchange, true);
  const q = f.urls[0];
  assert.equal(q.endpoint, issuer + '/api/accounts/authorize');
  assert.equal(q.client_id, 'dynamic_agent_client');
  assert.equal(q.agent_name_hint, 'SJ Books Desktop');
  assert.equal(q.ext_agent_host_id, f.beforeBrowser);
  assert.match(q.ext_agent_host_id, /^urn:uuid:.{36}$/);
  assert.equal(q.scope, scope);
  assert.equal(q.resource, resource);
  assert.equal(q.response_type, 'code');
  assert.match(q.redirect_uri, /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
  assert.equal(q.code_challenge_method, 'S256');
  assert.notEqual(q.nonce, q.state);
  const exchange = f.calls[0];
  assert.equal(exchange.options.method, 'POST');
  assert.equal(exchange.body.client_id, f.client);
  assert.equal(exchange.body.redirect_uri, q.redirect_uri);
  assert.equal(exchange.body.resource, resource);
  assert.equal(exchange.body.grant_type, 'authorization_code');
  assert.equal(exchange.body.client_secret, undefined);
  assert.equal(
    createHash('sha256').update(exchange.body.code_verifier).digest('base64url'),
    q.code_challenge,
  );
  assert.deepEqual(await createChatGPT(f.options).status(), result);
  assert(!JSON.stringify(await f.api.accounts()).includes(privateMarker));
  assert(f.calls.every((c) => c.options.redirect === 'error' && c.options.credentials === 'omit'));
});

test('reauthorization reuses host/client, sends an ID hint and fresh state, nonce and PKCE', async () => {
  const f = fixture();
  await f.api.signIn();
  const prior = f.saved.registrations[0].token.id;
  await f.api.signIn();
  const [q, r] = f.urls;
  assert.equal(r.client_id, f.client);
  assert.equal(r.ext_agent_host_id, q.ext_agent_host_id);
  assert.equal(r.id_token_hint, prior);
  assert.equal(r.agent_name_hint, undefined);
  for (const key of ['state', 'nonce', 'code_challenge']) assert.notEqual(q[key], r[key]);
  assert.equal(f.saved.registrations.length, 1);
});

test('long ID hints can be omitted for Windows without changing the selected registration', async () => {
  const f = fixture();
  f.claims = { extra: 'x'.repeat(2200) };
  await f.api.signIn();
  assert(f.saved.registrations[0].token.id.length > 2081);
  await f.api.signIn();
  assert.equal(f.urls[1].id_token_hint, undefined);
  assert.equal(f.urls[1].client_id, f.client);
  assert.equal(f.saved.registrations.length, 1);
});

test('mismatched state, denied consent and missing issued clients never exchange a code', async () => {
  for (const opts of [
    { cb: { state: 'unrelated' } },
    { cb: { iss: 'https://example.invalid' } },
    { cb: { error: 'access_denied' } },
    { noClient: true },
    { client: 'dynamic_agent_client' },
  ]) {
    const f = Object.assign(fixture(), opts);
    await assert.rejects(f.api.signIn(), safe);
    assert.equal(f.calls.length, 0);
    assert.equal((await f.api.status()).connected, false);
  }
});

test('denied identity or storage failures cannot expose credentials or activate a pending account', async () => {
  for (const claims of [
    { nonce: 'bad' },
    { sub: '' },
    { exp: 1 },
    { aud: 'different' },
    { iss: 'https://example.invalid' },
    { azp: 'wrong' },
    { iat: Math.floor(Date.now() / 1000) + 120 },
  ]) {
    const f = fixture();
    f.claims = claims;
    await assert.rejects(f.api.signIn(), safe);
    assert.equal((await f.api.status()).connected, false);
    assert.equal(f.saved.registrations[0].token, undefined);
  }
  const f = fixture();
  f.failSave = true;
  await assert.rejects(f.api.signIn(), safe);
  assert.equal(f.urls.length, 0);
});

test('invalid first grant retains issued client for reauthorization and hides unverified email', async () => {
  const f = fixture();
  f.tokenError = 'invalid_grant';
  await assert.rejects(f.api.signIn(), safe);
  delete f.tokenError;
  f.claims = { email_verified: false };
  const signed = await f.api.signIn();
  assert.equal(f.urls[1].client_id, f.client);
  assert.equal(signed.email, '');
});

test('identity-only consent cannot send inference, reconsent is explicit', async () => {
  const f = fixture();
  f.scope = 'openid profile email';
  const signed = await f.api.signIn();
  assert.equal(signed.connected, true);
  assert.equal(signed.sharing, false);
  await assert.rejects(f.api.models(), safe);
  await assert.rejects(f.api.ask(payload), safe);
  assert.equal(f.calls.filter((e) => e.url.startsWith(resource)).length, 0);
  f.scope = scope;
  await f.api.signIn();
  assert.equal(f.urls.at(-1).prompt, 'consent');
});

test('catalog uses visible account-specific rows and streaming requests send only supported fields', async () => {
  const f = fixture();
  await f.api.signIn();
  assert.deepEqual(await f.api.models(), [
    { id: 'sample-model', label: 'Demo model' },
    { id: 'other-model', label: 'Second' },
  ]);
  assert.equal(await f.api.ask(payload), 'Total €12.');
  const req = f.calls.at(-1);
  assert.equal(req.url, resource + '/responses');
  assert.equal(req.options.headers.Authorization, 'Bearer ' + f.access);
  assert.deepEqual(JSON.parse(req.options.body), {
    model: payload.model,
    instructions: payload.instructions,
    input: [{ role: 'user', content: payload.input }],
    store: false,
    stream: true,
  });
});

test('same email in distinct workspaces, account switching and failed reauth leave other credentials untouched', async () => {
  const f = fixture();
  await f.api.signIn();
  const original = f.saved.registrations[0];
  f.client = 'client_B';
  f.subject = 'user-b';
  f.access = 'second';
  await f.api.signIn({ accountId: 'new' });
  const accounts = await f.api.accounts();
  assert.equal(accounts.length, 2);
  assert.notEqual(accounts[0].label, accounts[1].label);
  assert.equal(accounts[1].active, true);
  await f.api.select({ accountId: accounts[0].id });
  await f.api.models();
  assert.equal(f.calls.at(-1).options.headers.Authorization, 'Bearer ' + original.token.access);
  await assert.rejects(f.api.signIn(), safe);
  assert.deepEqual(f.saved.registrations[0], original);
  f.cb = { client_id: 'wrong' };
  await assert.rejects(f.api.signIn(), safe);
  assert.deepEqual(f.saved.registrations[0], original);
  await f.api.disconnect();
  assert.deepEqual(
    (await f.api.accounts()).map((a) => a.connected),
    [false, true],
  );
});

test('serialized refresh rotates access and refresh credentials across simultaneous requests', async () => {
  const f = fixture();
  await f.api.signIn();
  f.saved.registrations[0].token.expires = 0;
  await Promise.all([f.api.ask(payload), f.api.models(), f.api.ask(payload)]);
  const refresh = f.calls.filter((r) => r.body?.grant_type === 'refresh_token');
  assert.equal(refresh.length, 1);
  assert.deepEqual(refresh[0].body, {
    resource,
    client_id: f.client,
    grant_type: 'refresh_token',
    refresh_token: f.refresh,
  });
  assert.equal(f.saved.registrations[0].token.refresh, f.refresh + '2');
  assert(
    f.calls
      .filter((r) => r.url.startsWith(resource))
      .every((r) => r.options.headers.Authorization === 'Bearer ' + f.access + '2'),
  );
});

test('terminal refresh denial clears only invalid credentials, temporary outage preserves them', async () => {
  const f = fixture();
  await f.api.signIn();
  f.saved.registrations[0].token.expires = 0;
  f.tokenError = 'temporary_failure';
  f.httpStatus = 503;
  await assert.rejects(f.api.models(), safe);
  assert.equal(f.saved.registrations[0].token.refresh, f.refresh);
  f.tokenError = 'invalid_grant';
  f.httpStatus = 400;
  await assert.rejects(f.api.models(), safe);
  assert.equal(f.saved.registrations[0].token, undefined);
  assert.equal(f.saved.registrations[0].client, f.client);
});

test('partial text, incomplete streams and usage errors never return an answer or retry a paid request', async () => {
  const f = fixture();
  await f.api.signIn();
  for (const end of [
    [],
    [{ type: 'response.incomplete' }],
    [{ type: 'error', code: privateMarker }],
    [
      {
        type: 'response.failed',
        response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: privateMarker } },
      },
    ],
  ]) {
    f.results = [completed[0], ...end];
    const before = f.calls.length;
    await assert.rejects(f.api.ask(payload), (e) => safe(e) && (!end[0]?.response || e.status === 429));
    assert.equal(f.calls.length, before + 1);
  }
  f.httpStatus = 429;
  f.responseError = 'subscription_sharing_usage_limit_exceeded';
  await assert.rejects(f.api.ask(payload), (e) => safe(e) && e.status === 429);
});

test('disconnect revokes via discovery, clears tokens, and preserves the host and registration', async () => {
  const f = fixture();
  await f.api.signIn();
  const out = await f.api.disconnect();
  assert.equal(out.connected, false);
  assert.deepEqual(f.calls.at(-1).body, {
    token: f.refresh,
    token_type_hint: 'refresh_token',
    client_id: f.client,
  });
  assert.equal(f.saved.registrations[0].token, undefined);
  await f.api.signIn();
  assert.equal(f.urls.at(-1).id_token_hint, undefined);
  assert.equal(f.urls.at(-1).client_id, f.client);
  assert.equal(f.urls.at(-1).ext_agent_host_id, f.urls[0].ext_agent_host_id);
});

test('untrusted revocation targets and server outages warn after local cleanup', async () => {
  for (const opts of [{ revokeUrl: 'https://example.invalid/revoke' }, { revokeStatus: 503 }]) {
    const f = Object.assign(fixture(), opts);
    await f.api.signIn();
    await assert.rejects(f.api.disconnect(), /Remote sign-out was not confirmed/);
    assert.equal((await f.api.status()).connected, false);
    assert(f.calls.every((r) => r.url.startsWith(issuer + '/')));
    assert.equal(f.calls.filter((r) => r.url.endsWith('/oauth/revoke')).length, opts.revokeStatus ? 2 : 0);
  }
});

test('cancelling sign-in closes the local listener and disconnect interrupts outstanding work', async () => {
  const f = fixture();
  const ac = new AbortController();
  f.browser = () => {
    ac.abort();
  };
  await assert.rejects(f.api.signIn({ signal: ac.signal }), safe);
  await assert.rejects(callback(f.urls[0].redirect_uri, {}));
  delete f.browser;
  await f.api.signIn();
  let started;
  const active = new Promise((resolve) => {
    started = resolve;
  });
  f.request = (opts) =>
    new Promise((resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(new Error(privateMarker)), { once: true });
      started();
    });
  const result = assert.rejects(f.api.ask(payload), safe);
  await active;
  await f.api.disconnect();
  await result;
  assert.equal((await f.api.status()).connected, false);
});

test('rejects a token signed by a different issuer key and preserves an active account on failed registration', async () => {
  const f = fixture();
  await f.api.signIn();
  const active = f.saved.registrations[0];
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'jwk' });
  f.issuerKey = { ...other, kid: 'fixture', alg: 'RS256', use: 'sig' };
  f.client = 'client_B';
  f.subject = 'other-subject';
  await assert.rejects(f.api.signIn({ accountId: 'new' }), safe);
  assert.equal(f.saved.active, active.id);
  assert.deepEqual(f.saved.registrations[0], active);
  assert.equal(f.saved.registrations[1].token, undefined);
});

test('the first sign-in is interrupted before exchange when client persistence fails', async () => {
  const f = fixture();
  f.browser = async (q) => {
    f.failSave = true;
    await callback(q.redirect_uri, { state: q.state, client_id: f.client, code: privateMarker });
  };
  await assert.rejects(f.api.signIn(), (e) => safe(e) && e.message.includes('protected'));
  assert.equal(f.calls.length, 0);
  assert.equal((await f.api.status()).connected, false);
});

test('a refresh cannot change identity or reuse plan access after a scope reduction', async () => {
  const f = fixture();
  await f.api.signIn();
  f.refreshIdentity = true;
  f.claims = { sub: 'wrong-user' };
  f.saved.registrations[0].token.expires = 0;
  await assert.rejects(f.api.ask(payload), safe);
  assert.equal(f.saved.registrations[0].subject, f.subject);
  f.claims = {};
  f.scope = 'openid profile email';
  await assert.rejects(f.api.ask(payload), safe);
  assert.equal((await f.api.status()).sharing, false);
  assert.equal(f.calls.filter((c) => c.url === resource + '/responses').length, 0);
});

test('honors refresh timing and expiry, and never retries expired credentials silently', async () => {
  const f = fixture();
  f.tokenExtras = { expires_in: 45, earliest_refresh_at: Math.floor(Date.now() / 1000) + 32 };
  await f.api.signIn();
  await f.api.models();
  assert.equal(f.calls.filter((c) => c.body?.grant_type === 'refresh_token').length, 0);
  const t = f.saved.registrations[0].token;
  t.expires = 0;
  t.refreshExpires = 0;
  assert.equal((await f.api.status()).connected, false);
  const before = f.calls.length;
  await assert.rejects(f.api.ask(payload), safe);
  assert.equal(f.calls.length, before);
});
