'use strict';
const { randomUUID } = require('node:crypto');
const aid = require('./aid');
const { createChatGPT } = require('./chatgpt');
const { createClaude } = require('./claude');
const { createVault } = require('./ai-vault');

const pages = Object.freeze({
  usage: 'https://chatgpt.com/settings/usage',
  keys: 'https://platform.claude.com/keys/api-keys',
  chatgpt: 'https://chatgpt.com/',
  claude: 'https://claude.ai/new',
});
function check(ok, message) {
  if (!ok) throw Object.assign(Error(message), { userSafe: true });
}
function prepare(question, include, summary) {
  check(
    typeof question === 'string' && question.trim() && question.length <= 3000,
    'Enter a question of up to 3,000 characters.',
  );
  check(
    !/(?:\bsk-[A-Za-z0-9_-]{8,}|\bgh[opusr]_[A-Za-z0-9_]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[a-z0-9._-]{12,})/i.test(
      question,
    ),
    'Remove credentials from your question.',
  );
  check(!include || summary, 'No summary is available. Turn off totals to ask without them.');
  return question.trim() + (include ? '\n\nSelected business summary\n' + summary : '');
}

// Only these display fields cross IPC. Keys and model clients stay in this process.
function createAssistant({
  store,
  dir,
  safeStorage,
  openExternal,
  copy,
  fetch = globalThis.fetch,
  providers,
  vault = createVault({ dir, safeStorage }),
}) {
  const openBrowser = async (address) => {
    const url = new URL(address);
    check(
      url.origin === 'https://auth.openai.com' &&
        url.pathname === '/api/accounts/authorize' &&
        !url.username &&
        !url.password &&
        !url.hash,
      'Unknown sign-in destination.',
    );
    await openExternal(url.href);
  };
  const clients = providers || {
    chatgpt: createChatGPT({ ...vault.record('chatgpt'), fetch, openBrowser }),
    claude: createClaude({ ...vault.record('claude'), fetch }),
  };
  let pending, job, catalog;
  function cancel() {
    pending = null;
    catalog = null;
    job?.abort();
  }
  const validate = (data) => {
    const s = store.state();
    check(s.book && s.book.id === data.id && s.rev === data.rev, 'Your books changed. Reopen the assistant.');
    return s;
  };
  async function connection(provider) {
    const client = clients[provider],
      status = await client.status();
    if (provider === 'claude') return { connected: status.connected === true };
    const accounts = await client.accounts();
    return {
      connected: !!status.connected,
      sharing: !!status.sharing,
      email: String(status.email || ''),
      accounts: accounts.map(({ id, label, active, connected }) => ({ id, label, active, connected })),
    };
  }
  async function invoke(data) {
    const { op, provider } = data;
    if (op === 'cancel') {
      cancel();
      return true;
    }
    const state = validate(data);
    if (op === 'guide') return { lessons: aid.lessons(state), summary: aid.summary(state) };
    if (op === 'open') {
      check(Object.hasOwn(pages, data.page), 'Unknown page.');
      await openExternal(pages[data.page]);
      return true;
    }
    check(provider === 'chatgpt' || provider === 'claude', 'Choose a provider.');
    const client = clients[provider];
    if (op === 'copy') {
      const prompt = prepare(data.question, data.include === true, aid.summary(state));
      copy('I am using SJ Books Desktop. Please give brief, practical guidance.\n\n' + prompt);
      return true;
    }
    check(!job, 'Please wait for the current request or cancel it.');
    if (op === 'discard') {
      pending = null;
      return true;
    }
    if (op === 'connect')
      check(
        vault.available(),
        'Protected storage is unavailable. Use the local guide or open the provider in your browser.',
      );
    const controller = new AbortController();
    job = controller;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(op === 'connect' ? 310000 : 125000),
    ]);
    try {
      const checkedConnection = async () => {
        const visible = await connection(provider);
        signal.throwIfAborted();
        validate(data);
        return visible;
      };
      if (op === 'status') return await checkedConnection();
      if (op === 'welcome') {
        if (
          provider === 'chatgpt' &&
          (await client.status()).sharing &&
          store.pref('chatgpt-welcome') !== 'yes'
        ) {
          signal.throwIfAborted();
          validate(data);
          store.set('chatgpt-welcome', 'yes');
          return true;
        }
        return false;
      }
      if (['connect', 'disconnect', 'select', 'models'].includes(op)) {
        pending = null;
        catalog = null;
        if (op === 'connect') {
          if (provider === 'claude') {
            check(typeof data.key === 'string' && data.key.length <= 1024, 'Enter your Claude API key.');
            await client.connect({ key: data.key.trim(), signal });
          } else await client.signIn({ signal, accountId: data.accountId });
        }
        if (op === 'disconnect') await client.disconnect();
        if (op === 'select') {
          check(provider === 'chatgpt', 'Account switching is available for ChatGPT.');
          await client.select({ accountId: data.accountId });
        }
        if (op !== 'models') return await checkedConnection();
        const list = await client.models({ signal });
        signal.throwIfAborted();
        validate(data);
        const choices = list
          .filter(
            (m) =>
              typeof m?.id === 'string' &&
              typeof m.label === 'string' &&
              m.id.length <= 256 &&
              m.label.length <= 256,
          )
          .map((m) => ({ id: m.id, label: m.label }));
        check(choices.length, 'No models available. Check your account permissions.');
        catalog = { provider, ids: new Set(choices.map((m) => m.id)), book: state.book.id };
        return choices;
      }
      if (op === 'review') {
        pending = null;
        check(
          catalog?.provider === provider && catalog.book === state.book.id && catalog.ids.has(data.model),
          'Load and choose a model first.',
        );
        const input = prepare(data.question, data.include === true, aid.summary(state));
        const token = randomUUID();
        pending = {
          token,
          id: state.book.id,
          rev: state.rev,
          provider,
          model: data.model,
          input,
          until: Date.now() + 300000,
        };
        return { token, input, instructions: aid.instructions };
      }
      if (op === 'send') {
        const request = pending;
        pending = null;
        check(
          request &&
            request.token === data.token &&
            request.id === state.book.id &&
            request.rev === state.rev &&
            request.provider === provider &&
            request.until >= Date.now(),
          'Review this question again before sending.',
        );
        const answer = await client.ask({
          model: request.model,
          instructions: aid.instructions,
          input: request.input,
          signal,
        });
        signal.throwIfAborted();
        validate(data);
        check(
          typeof answer === 'string' && answer.trim() && answer.length <= 100000,
          'The reply was empty or too long. Try a shorter question.',
        );
        return { answer };
      }
      throw Error('Unsupported operation');
    } finally {
      if (job === controller) job = null;
    }
  }
  return {
    cancel,
    async run(data) {
      try {
        return await invoke(data);
      } catch (e) {
        if (e?.userSafe === true) throw Error(e.message);
        if (e?.name === 'AbortError' || e?.name === 'TimeoutError')
          throw Error('Request cancelled or timed out.');
        throw Error('The assistant could not finish. Check your connection and try again.');
      }
    },
  };
}
module.exports = { createAssistant };
