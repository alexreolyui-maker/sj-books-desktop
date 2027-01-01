'use strict';

// Main process only. OpenID Connect for a public desktop client, using the
// protocol at https://developers.openai.com/siwc/token-sharing-open-source .
const http = require('node:http');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { jwtVerify, createLocalJWKSet } = require('./vendor/jose.cjs');
const issuer = 'https://auth.openai.com';
const authorize = issuer + '/api/accounts/authorize';
const exchange = issuer + '/api/accounts/oauth/token';
const resource = 'https://api.openai.com/v1';
const usageUrl = 'https://chatgpt.com/settings/usage';
const dynamic = 'dynamic_agent_client';
const usePlan = 'chatgpt.tokens.use.direct';
const scope = 'openid profile email offline_access resource.invoke ' + usePlan;
const terminal = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
]);
const loginRequired = 'Please sign in to ChatGPT again.';
const shareRequired = 'Enable ChatGPT plan usage to use this feature.';
const interrupted = 'The ChatGPT response was interrupted. No answer was saved.';
const invalidIdentity = 'Could not verify the ChatGPT account. Please sign in again.';
const networkFailure = 'Could not reach ChatGPT. Check your connection and try again.';
const random = () => randomBytes(32).toString('base64url');
const valid = (s, max = 65536) =>
  typeof s === 'string' && s.length > 0 && s.length <= max && !/[\x00-\x1f\x7f]/.test(s);
const clientId = (s) => valid(s, 512) && s !== dynamic && !/\s/.test(s);

class UserError extends Error {
  constructor(message, status) {
    super(message);
    this.userSafe = true;
    if (status) this.status = status;
  }
}
function verify(condition, reason = invalidIdentity) {
  if (!condition) throw new UserError(reason);
}
function failure(code, status) {
  if (status === 429 || code === 'subscription_sharing_usage_limit_exceeded')
    return new UserError('Usage limit reached. Choose Manage usage to review your ChatGPT limits.', 429);
  if (
    status === 503 ||
    ['subscription_sharing_usage_unavailable', 'subscription_sharing_user_unavailable'].includes(code)
  )
    return new UserError('ChatGPT usage is temporarily unavailable. Please try again later.', 503);
  if (status === 401 || terminal.has(code)) return new UserError(loginRequired, 401);
  if (code === 'subscription_sharing_user_not_eligible')
    return new UserError('This ChatGPT account or workspace is not eligible for plan usage.', 403);
  if (status === 403)
    return new UserError(
      'ChatGPT has not authorized this request. Check your account and plan permissions.',
      403,
    );
  return new UserError(
    'ChatGPT could not complete the request. Check the selected model and try again.',
    status,
  );
}

// Never put an SDK/network exception, URL, token or response body in an IPC error.
async function protect(signal, fn) {
  try {
    signal?.throwIfAborted();
    const value = await fn();
    signal?.throwIfAborted();
    return value;
  } catch (e) {
    if (signal?.aborted)
      throw new UserError(
        signal.reason?.name === 'TimeoutError'
          ? 'The ChatGPT request timed out. Please try again.'
          : 'ChatGPT request cancelled.',
      );
    if (e instanceof UserError) throw e;
    throw new UserError(networkFailure);
  }
}

async function* chunks(response, limit) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  verify(response.body && Number(response.headers.get('content-length') || 0) <= limit, interrupted);
  for await (const part of response.body) {
    limit -= part.byteLength;
    verify(limit >= 0, interrupted);
    yield decoder.decode(part, { stream: true });
  }
  yield decoder.decode();
}
async function json(response, limit = 1024 * 1024) {
  let text = '';
  for await (const part of chunks(response, limit)) text += part;
  const data = JSON.parse(text);
  verify(data && typeof data === 'object');
  return data;
}
async function errorCode(response) {
  try {
    const data = await json(response, 65536);
    return data.error?.code ?? data.error ?? data.code;
  } catch {
    return undefined;
  }
}

// A partial stream may end in a quota or authorization error. Never return
// partial output to the book, even if it looks like a complete answer.
async function answer(response) {
  let pending = '',
    text = '';
  for await (const chunk of chunks(response, 8 * 1024 * 1024)) {
    pending += chunk;
    let boundary;
    while ((boundary = pending.match(/\r?\n\r?\n/))) {
      const block = pending.slice(0, boundary.index);
      pending = pending.slice(boundary.index + boundary[0].length);
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (!data) continue;
      verify(data !== '[DONE]', interrupted);
      let e;
      try {
        e = JSON.parse(data);
      } catch {
        throw new UserError(interrupted);
      }
      if (e.type === 'response.output_text.delta' || e.type === 'response.refusal.delta') {
        verify(typeof e.delta === 'string' && text.length + e.delta.length <= 256000, interrupted);
        text += e.delta;
      } else if (e.type === 'response.failed' || e.type === 'error') {
        throw failure(e.response?.error?.code || e.error?.code || e.code);
      } else if (e.type === 'response.incomplete') throw new UserError(interrupted);
      else if (e.type === 'response.completed') {
        verify(!e.response?.status || e.response.status === 'completed', interrupted);
        if (!text && Array.isArray(e.response?.output)) {
          text = e.response.output
            .filter((item) => item.type === 'message')
            .flatMap((item) => item.content || [])
            .filter((item) => item.type === 'output_text')
            .map((item) => item.text)
            .join('');
        }
        verify(text.trim() && text.length <= 256000, 'ChatGPT returned no usable text. Please try again.');
        return text;
      }
    }
  }
  throw new UserError(interrupted);
}

function authorizeInBrowser(openBrowser, host, account, signal) {
  const verifier = random(),
    nonce = random(),
    state = random();
  return new Promise((resolve, reject) => {
    let origin,
      redirect,
      settled = false;
    const server = http.createServer({ maxHeaderSize: 32768, headersTimeout: 10000 }, (req, res) => {
      const finish = (status, message) => {
        res.writeHead(status, {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
          'x-content-type-options': 'nosniff',
          connection: 'close',
        });
        res.end(message);
      };
      if (
        settled ||
        req.method !== 'GET' ||
        req.headers.host !== serverHost() ||
        req.url.split('?')[0] !== '/auth/callback'
      )
        return finish(404, 'Not found.');
      try {
        const params = new URL(req.url, origin).searchParams;
        verify(params.getAll('state').length === 1 && params.get('state') === state);
        if (params.has('iss')) verify(params.getAll('iss').length === 1 && params.get('iss') === issuer);
        if (params.has('error')) throw new UserError('ChatGPT sign-in was declined or cancelled.');
        const client = params.has('client_id') ? params.get('client_id') : account?.client;
        verify(
          params.getAll('client_id').length <= 1 &&
            clientId(client) &&
            (!account || client === account.client),
        );
        const code = params.get('code');
        verify(params.getAll('code').length === 1 && valid(code, 16384));
        finish(200, 'Return to SJ Books to finish signing in. You can close this tab.');
        settle(null, { client, nonce, code, verifier, redirect });
      } catch (e) {
        finish(400, 'Sign-in did not complete. Return to SJ Books.');
        settle(e);
      }
    });
    function serverHost() {
      return '127.0.0.1:' + server.address()?.port;
    }
    const cancel = () => settle(new UserError('Sign-in cancelled.'));
    function settle(err, value) {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', cancel);
      server.close();
      server.closeIdleConnections();
      if (err) reject(err);
      else resolve(value);
    }
    server.on('error', () =>
      settle(new UserError('Could not open a local sign-in window. Please try again.')),
    );
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel, { once: true });
    server.listen(0, '127.0.0.1', () => {
      if (settled) {
        server.close();
        return;
      }
      origin = 'http://' + serverHost();
      redirect = origin + '/auth/callback';
      const params = new URLSearchParams({
        client_id: account?.client || dynamic,
        ext_agent_host_id: host,
        response_type: 'code',
        redirect_uri: redirect,
        scope,
        resource,
        state,
        nonce,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      });
      if (!account) params.set('agent_name_hint', 'SJ Books Desktop');
      else {
        if (account.token?.id) params.set('id_token_hint', account.token.id);
        if (account.token && !sharing(account.token)) params.set('prompt', 'consent');
        // Electron shell.openExternal allows 2081 characters on Windows. If
        // the optional hint won't fit, let OpenAI show the account selector.
        if ((authorize + '?' + params).length > 2081) params.delete('id_token_hint');
      }
      Promise.resolve()
        .then(() => openBrowser(authorize + '?' + params))
        .catch(() => settle(new UserError('Could not open your browser for ChatGPT sign-in.')));
    });
  });
}

function sharing(token) {
  return !!token && token.scopes.includes(usePlan) && token.scopes.includes('resource.invoke');
}
function connected(account) {
  const t = account?.token;
  return !!t && (t.expires > Date.now() || (!!t.refresh && t.refreshExpires > Date.now()));
}
function current(data) {
  return data.registrations.find((a) => a.id === data.active);
}
function summary(account) {
  const active = connected(account);
  return {
    connected: active,
    sharing: active && sharing(account.token),
    email: active ? account.email || '' : '',
    usageUrl,
  };
}
function createChatGPT({ load, save, openBrowser, fetch: request = globalThis.fetch }) {
  async function read() {
    let data;
    try {
      data = await load();
    } catch {
      throw new UserError('Could not open protected ChatGPT settings. Check your system keychain.');
    }
    if (!data) return { host: 'urn:uuid:' + randomUUID(), active: '', registrations: [] };
    verify(
      /^urn:uuid:[a-f0-9-]{36}$/.test(data.host) &&
        Array.isArray(data.registrations) &&
        data.registrations.every((a) => clientId(a.client) && valid(a.id, 128)),
      'Your protected ChatGPT settings could not be read.',
    );
    return structuredClone(data);
  }
  async function write(data) {
    try {
      await save(structuredClone(data));
    } catch {
      throw new UserError('Could not save protected ChatGPT settings. Check your system keychain.');
    }
  }
  const send = (url, signal, options = {}) => {
    signal.throwIfAborted();
    return request(url, {
      ...options,
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
  };
  const form = (url, signal, params) =>
    send(url, signal, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });

  async function verifyID(token, account, nonce, signal) {
    verify(valid(token));
    const response = await send(issuer + '/.well-known/jwks.json', signal);
    verify(response.ok);
    const keys = await json(response);
    try {
      const { protectedHeader, payload: p } = await jwtVerify(token, createLocalJWKSet(keys), {
        issuer,
        audience: account.client,
        algorithms: ['RS256'],
        requiredClaims: ['sub', 'iat', 'exp'],
      });
      verify(valid(protectedHeader.kid, 512) && valid(p.sub, 1024) && p.iat <= Date.now() / 1000 + 5);
      verify(!nonce || p.nonce === nonce);
      if (p.azp !== undefined || (Array.isArray(p.aud) && p.aud.length > 1)) verify(p.azp === account.client);
      if (account.subject) verify(account.subject === p.sub);
      account.subject = p.sub;
      if (nonce || p.email !== undefined)
        account.email = p.email_verified === true && valid(p.email, 320) ? p.email : '';
    } catch {
      throw new UserError(invalidIdentity);
    }
  }

  async function obtain(data, account, grant, signal) {
    const prior = grant ? null : account.token;
    const response = await form(exchange, signal, {
      client_id: account.client,
      resource,
      ...(grant
        ? {
            grant_type: 'authorization_code',
            code: grant.code,
            code_verifier: grant.verifier,
            redirect_uri: grant.redirect,
          }
        : { grant_type: 'refresh_token', refresh_token: prior.refresh }),
    });
    if (!response.ok) {
      const code = await errorCode(response);
      if (prior && response.status < 500 && terminal.has(code)) {
        delete account.token;
        await write(data);
      }
      if (code === 'invalid_client')
        throw new UserError('This ChatGPT registration is unavailable. Add an account to sign in again.');
      throw failure(code, response.status);
    }
    const result = await json(response);
    verify(
      valid(result.access_token) &&
        result.token_type?.toLowerCase() === 'bearer' &&
        Number.isSafeInteger(result.expires_in) &&
        result.expires_in > 0 &&
        result.expires_in <= 86400,
    );
    if (grant || result.id_token !== undefined)
      await verifyID(result.id_token, account, grant?.nonce, signal);
    const scopes =
      typeof result.scope === 'string' ? result.scope.split(/\s+/).filter(Boolean) : prior?.scopes || [];
    const refresh = result.refresh_token ?? prior?.refresh ?? '';
    verify(refresh === '' || valid(refresh));
    const now = Date.now();
    const timestamp = result.earliest_refresh_at;
    const earliest = /^\d+(?:\.\d+)?$/.test(String(timestamp))
      ? Number(timestamp) * (Number(timestamp) < 1e12 ? 1000 : 1)
      : Date.parse(timestamp);
    account.token = {
      id: result.id_token ?? prior?.id,
      access: result.access_token,
      refresh,
      scopes,
      expires: now + result.expires_in * 1000,
      earliest: Number.isFinite(earliest) ? earliest : 0,
      refreshExpires: result.refresh_token ? now + 30 * 86400000 : prior?.refreshExpires || 0,
    };
    // Never activate a cancelled sign-in. A successful rotating refresh,
    // however, must be committed even if its originating request was cancelled.
    if (grant) {
      signal.throwIfAborted();
      data.active = account.id;
    }
    await write(data);
  }

  async function signIn({ accountId }, signal) {
    const data = await read();
    const selected = accountId || data.active || data.registrations.at(-1)?.id;
    let account = data.registrations.find((a) => a.id === selected);
    verify(!selected || selected === 'new' || account, 'Select a saved ChatGPT account.');
    await write(data); // The host identity must survive a cancelled first registration.
    const grant = await authorizeInBrowser(openBrowser, data.host, account, signal);
    if (!account) {
      verify(
        !data.registrations.some((a) => a.client === grant.client),
        'Choose that saved ChatGPT account to sign in again.',
      );
      account = { id: randomUUID(), client: grant.client, email: '' };
      data.registrations.push(account);
      await write(data); // Retain an issued client even if its first code expires.
    }
    await obtain(data, account, grant, signal);
    return summary(account);
  }

  async function call(path, signal, body) {
    const data = await read(),
      account = current(data);
    verify(connected(account), loginRequired);
    verify(sharing(account.token), shareRequired);
    const t = account.token;
    if (
      t.expires <= Date.now() + 60000 &&
      t.refresh &&
      t.refreshExpires > Date.now() &&
      Date.now() >= t.earliest
    ) {
      await obtain(data, account, null, signal);
    }
    verify(account.token.expires > Date.now(), loginRequired);
    verify(sharing(account.token), shareRequired);
    const headers = { Authorization: 'Bearer ' + account.token.access };
    if (body) headers['Content-Type'] = 'application/json';
    const result = await send(resource + path, signal, {
      headers,
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    });
    if (!result.ok) {
      const code = await errorCode(result);
      if (result.status < 500 && terminal.has(code)) {
        delete account.token;
        await write(data);
      }
      throw failure(code, result.status);
    }
    return result;
  }

  async function revoke(account) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await delay(300);
      try {
        const signal = AbortSignal.timeout(5000);
        const discovery = await send(issuer + '/.well-known/openid-configuration', signal);
        if (!discovery.ok) continue;
        const config = await json(discovery);
        const target = new URL(config.revocation_endpoint);
        if (
          config.issuer !== issuer ||
          target.origin !== issuer ||
          target.username ||
          target.password ||
          target.search ||
          target.hash
        )
          return false;
        const result = await form(target.href, signal, {
          token: account.token.refresh,
          token_type_hint: 'refresh_token',
          client_id: account.client,
        });
        await result.body?.cancel();
        if (result.status === 200) return true;
        if (result.status < 500) return false;
      } catch {
        /* Do not let a network failure prevent local sign-out. */
      }
    }
    return false;
  }

  // Serialize operations across one encrypted store, including rotating refresh
  // tokens. Disconnect aborts pending sign-in and inference before clearing it.
  let tail = Promise.resolve(),
    session = new AbortController();
  function serial({ signal } = {}, fn, ms = 120000) {
    const combined = AbortSignal.any([session.signal, AbortSignal.timeout(ms), ...(signal ? [signal] : [])]);
    const result = tail.then(() => protect(combined, () => fn(combined)));
    tail = result.catch(() => {});
    return result;
  }
  return {
    status: () => protect(null, async () => summary(current(await read()))),
    accounts: () =>
      protect(null, async () => {
        const data = await read();
        return data.registrations.map((a, i) => ({
          id: a.id,
          label: 'Account ' + (i + 1) + (a.email ? ' · ' + a.email : ''),
          active: a.id === data.active,
          connected: connected(a),
        }));
      }),
    signIn: (args = {}) => serial(args, (signal) => signIn(args, signal), 300000),
    select: ({ accountId }) =>
      serial({}, async () => {
        const data = await read(),
          account = data.registrations.find((a) => a.id === accountId);
        verify(connected(account), loginRequired);
        data.active = accountId;
        await write(data);
        return summary(account);
      }),
    models: (args = {}) =>
      serial(args, async (signal) => {
        const response = await call('/models', signal);
        const catalog = await json(response, 4 * 1024 * 1024);
        verify(Array.isArray(catalog.models), 'ChatGPT did not return an available model list.');
        return catalog.models
          .filter((m) => m?.visibility === 'list' && valid(m.slug, 200) && valid(m.display_name, 200))
          .map((m) => ({ id: m.slug, label: m.display_name }));
      }),
    ask: ({ model, instructions = '', input, signal }) =>
      serial({ signal }, async (token) => {
        verify(
          valid(model, 200) && typeof instructions === 'string' && instructions.length <= 32000,
          'Check your ChatGPT request.',
        );
        const messages = typeof input === 'string' ? [{ role: 'user', content: input }] : input;
        verify(Array.isArray(messages) && messages.length > 0 && messages.length <= 100, 'Enter a message.');
        const rows = messages.map((item) => {
          verify(
            ['user', 'assistant'].includes(item?.role) &&
              typeof item.content === 'string' &&
              item.content.trim(),
            'Enter a message.',
          );
          return { role: item.role, content: item.content };
        });
        verify(JSON.stringify(rows).length <= 512000, 'Send a shorter message to ChatGPT.');
        return answer(
          await call('/responses', token, { model, instructions, input: rows, stream: true, store: false }),
        );
      }),
    disconnect: () => {
      session.abort();
      session = new AbortController();
      return serial({}, async () => {
        const data = await read(),
          account = current(data);
        if (!account?.token) return summary(account);
        const confirmed = !account.token.refresh || (await revoke(account));
        delete account.token;
        await write(data);
        verify(
          confirmed,
          'Signed out locally. Remote sign-out was not confirmed. Disconnect SJ Books in ChatGPT Settings.',
        );
        return summary(account);
      });
    },
  };
}

module.exports = { createChatGPT };
