'use strict';

// Main process only. The renderer never chooses a host, authorization header or
// API operation. Developer keys must be scoped to one Anthropic workspace.
// https://platform.claude.com/docs/en/api/overview
const BASE = 'https://api.anthropic.com/v1/';
const VERSION = '2026-10-21';
const MAX_RESPONSE = 1024 * 1024;
const MAX_PROMPT = 256 * 1024;
const MODEL = /^claude-[a-z0-9][a-z0-9._-]{0,119}$/i;
const isKey = (s) => typeof s === 'string' && /^sk-ant-api\d{0,3}-[A-Za-z0-9_-]{8,500}={0,2}$/.test(s);

class ClaudeError extends Error {
  constructor(message, status) {
    super(message);
    this.userSafe = true;
    if (status) this.status = status;
  }
}
function check(signal) {
  if (signal.aborted) {
    const e = new ClaudeError('The Claude request was cancelled.');
    e.name = 'AbortError';
    throw e;
  }
}
function responseError(status) {
  if (!Number.isInteger(status) || status < 100 || status > 599) return malformed();
  const messages = {
    400: 'Claude declined the request. Check the workspace, model and message size.',
    401: 'Claude rejected the API key. Check your key or connect a new one.',
    402: 'Check billing and API credits in the Claude Console.',
    403: 'This API key does not have permission. Check the workspace and model.',
    404: 'The selected Claude model is unavailable. Refresh the model list.',
    413: 'That request is too large for Claude. Try a shorter selection.',
    429: 'Claude has reached a usage limit. Try again later.',
    529: 'Claude is busy. Try again later.',
  };
  return new ClaudeError(
    messages[status] || 'Claude could not complete this request. Try again later.',
    status,
  );
}
function malformed() {
  return new ClaudeError('Claude returned an unreadable response. Please try again.');
}

// Bound the decoded stream, including when Content-Length is absent or reflects
// compressed bytes. Never surface a remote error body or raw transport failure.
async function readJson(response, signal) {
  const tooLarge = () => new ClaudeError('The Claude response is too large. Ask for a shorter answer.');
  if (
    response.status !== 200 ||
    response.redirected ||
    !response.body ||
    Number(response.headers.get('content-length')) > MAX_RESPONSE
  ) {
    await response.body?.cancel().catch(() => {});
    if (response.status !== 200) throw responseError(response.status);
    if (response.redirected || !response.body) throw malformed();
    throw tooLarge();
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    check(signal);
    bytes += chunk.byteLength;
    if (bytes > MAX_RESPONSE) throw tooLarge();
    chunks.push(chunk);
  }
  check(signal);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
  } catch {
    throw malformed();
  }
}

function createClaude({ load, save, fetch: request = globalThis.fetch }) {
  // A disconnect supersedes any outstanding key verification or question.
  // Serialize the short storage operations so a late write cannot reconnect.
  let session = new AbortController();
  let writes = Promise.resolve();
  function newSession() {
    session.abort();
    session = new AbortController();
  }
  function signalFor(signal) {
    return signal ? AbortSignal.any([session.signal, signal]) : session.signal;
  }
  async function loaded() {
    await writes;
    try {
      const value = await load();
      return isKey(value) ? value : null;
    } catch {
      throw new ClaudeError('Could not read the saved Claude key. Check secure storage.');
    }
  }
  function persist(value, signal) {
    const job = writes.then(async () => {
      if (value !== null) check(signal);
      try {
        await save(value);
      } catch {
        throw new ClaudeError('Could not update the saved Claude key. Check secure storage.');
      }
    });
    writes = job.catch(() => {});
    return job;
  }
  async function connectedKey(signal) {
    check(signal);
    const key = await loaded();
    check(signal);
    if (!key) throw new ClaudeError('Connect a Claude API key first.');
    return key;
  }

  async function call(key, endpoint, signal, payload) {
    check(signal);
    try {
      const response = await request(BASE + endpoint, {
        method: payload ? 'POST' : 'GET',
        headers: {
          'x-api-key': key,
          'anthropic-version': VERSION,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: payload && JSON.stringify(payload),
        signal,
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
      check(signal);
      return await readJson(response, signal);
    } catch (error) {
      check(signal);
      if (error instanceof ClaudeError) throw error;
      throw new ClaudeError('Could not reach Claude. Check your internet connection and try again.');
    }
  }

  async function list(key, signal) {
    const result = new Map(),
      seen = new Set();
    let cursor = '';
    for (let page = 0; page < 10; page++) {
      const query = 'models?limit=100' + (cursor ? '&after_id=' + encodeURIComponent(cursor) : '');
      const data = await call(key, query, signal);
      if (!Array.isArray(data?.data) || data.data.length > 100) throw malformed();
      for (const item of data.data) {
        const id = item?.id;
        if (
          typeof id !== 'string' ||
          !MODEL.test(id) ||
          id.includes('sk-ant-') ||
          item.lifecycle === 'retired'
        )
          continue;
        const label = item.display_name;
        const usable =
          typeof label === 'string' &&
          label.trim() &&
          label.length <= 160 &&
          !/[\x00-\x1F\x7F<>]/.test(label) &&
          !label.includes('sk-ant-');
        result.set(id, { id, label: usable ? label.trim() : id });
      }
      if (!data.has_more) {
        if (!result.size) throw new ClaudeError('No Claude models are available for this API key.');
        return [...result.values()];
      }
      cursor = data.last_id;
      if (
        typeof cursor !== 'string' ||
        !/^[a-z0-9_.-]{1,180}$/i.test(cursor) ||
        cursor.includes('sk-ant-') ||
        seen.has(cursor)
      )
        throw malformed();
      seen.add(cursor);
    }
    throw malformed();
  }

  async function status() {
    return { connected: Boolean(await loaded()) };
  }
  async function connect({ key, signal } = {}) {
    key = typeof key === 'string' ? key.trim() : '';
    if (!isKey(key)) throw new ClaudeError('Enter a Claude Developer API key scoped to one workspace.');
    newSession();
    const active = signalFor(signal);
    await list(key, active);
    await persist(key, active);
    check(active);
    return { connected: true };
  }
  async function disconnect() {
    newSession();
    await persist(null, session.signal);
    return { connected: false };
  }
  async function models({ signal } = {}) {
    const active = signalFor(signal);
    return list(await connectedKey(active), active);
  }
  async function ask({ model, instructions = '', input, signal } = {}) {
    if (typeof model !== 'string' || !MODEL.test(model) || model.includes('sk-ant-'))
      throw new ClaudeError('Choose a Claude model.');
    if (typeof input !== 'string' || !input.trim() || typeof instructions !== 'string')
      throw new ClaudeError('Enter a question for Claude.');
    if (Buffer.byteLength(input) + Buffer.byteLength(instructions) > MAX_PROMPT)
      throw new ClaudeError('The question and selected data are too large. Use a smaller selection.');
    const active = signalFor(signal);
    const key = await connectedKey(active);
    if (/sk-ant-[a-z0-9]+-[A-Za-z0-9_-]{8}/i.test(input) || instructions.includes(key))
      throw new ClaudeError('Remove the API key from your message.');
    const reply = await call(key, 'messages', active, {
      model,
      max_tokens: 4096,
      stream: false,
      ...(instructions.trim() ? { system: instructions } : {}),
      messages: [{ role: 'user', content: input }],
    });
    if (reply?.stop_reason === 'max_tokens' || reply?.stop_reason === 'model_context_window_exceeded')
      throw new ClaudeError('Claude could not finish the answer. Ask a shorter question.');
    if (reply?.stop_reason === 'tool_use' || reply?.stop_reason === 'pause_turn') throw malformed();
    if (!Array.isArray(reply?.content)) throw malformed();
    const text = reply.content
      .filter((b) => b?.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
      .trim();
    if (!text || text.includes(key)) throw malformed();
    return text;
  }
  return { connect, status, ask, models, disconnect };
}
module.exports = { createClaude };
