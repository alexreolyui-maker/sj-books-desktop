'use strict';

// Everything in a question belongs to this view only. Returning to the assistant
// starts a fresh local session. Switching business discards any request.
const helpDesk = (() => {
  const labels = { local: 'Local guide', chatgpt: 'ChatGPT', claude: 'Claude' };
  let session;
  function destroy() {
    if (!session) return;
    session = null;
    call('assistant', { op: 'cancel' }).catch(() => {});
  }
  function template() {
    return `<section id="assistant" aria-label="Bookkeeping assistant"><div class="assistTabs">
      ${Object.entries(labels)
        .map(
          ([id, label]) =>
            `<button data-help="provider" data-id="${id}" aria-pressed="${id === 'local'}">${label}</button>`,
        )
        .join('')}
      <span class="spacer"></span><span class="fine">${icon('lock-keyhole', 14)} Read only</span></div>
      <div class="assistantBody"></div>
      <div role="status" id="assistantStatus"></div></section>`;
  }
  const send = (s, op, fields = {}) => call('assistant', { op, provider: s.provider, ...fields });
  const button = (op, label, kind = '', id = '') =>
    `<button type="button" class="${kind}" data-help="${op}" data-id="${esc(id)}">${label}</button>`;
  function status(s, text, error = false) {
    if (s !== session) return;
    const area = $('#assistantStatus');
    area.className = error ? 'notice failure' : 'notice';
    area.textContent = text;
    if (error && s.provider === 'chatgpt' && text.startsWith('Usage limit reached'))
      area.insertAdjacentHTML('beforeend', button('usage', 'Manage usage', 'primary'));
    if (error) area.scrollIntoView({ block: 'nearest' });
  }
  async function operation(s, label, fn) {
    if (s !== session || s.busy) return;
    s.busy = true;
    const area = $('#assistantStatus');
    area.className = 'notice';
    area.innerHTML = `<span>${esc(label)}</span> ${button('cancel', 'Cancel', 'link')}`;
    $('#assistant').classList.add('waiting');
    try {
      await fn();
      if (s === session && area.querySelector('button')) status(s, '');
    } catch (e) {
      if (s === session) {
        if (s.guide && s.provider !== 'local') {
          try {
            s.account = await send(s, 'status');
          } catch {}
          if (s !== session) return;
          if (!s.account?.connected) s.models = [];
          s.review = null;
          draw(s);
        }
        status(s, e.message, true);
      }
    } finally {
      s.busy = false;
      if (session === s) $('#assistant').classList.remove('waiting');
    }
  }
  function local(s) {
    const item = s.guide.lessons.find((v) => v.id === s.lesson) || s.guide.lessons[0];
    const targets = {
      snapshot: 'reports',
      cashier: book.features.cashier ? 'cashier' : 'settings',
      delivery: book.features.deliveries ? 'orders' : 'settings',
      invoice: book.features.invoices ? 'invoice' : 'settings',
      csv: 'data',
      backup: 'data',
      corrections: 'entries',
      setup: 'settings',
      quote: 'quotes',
      inventory: 'stock',
      buy: 'purchaseorders',
      matching: 'bank',
      month: 'accountant',
      connect: 'assistant',
    };
    const target = targets[item.id];
    return `<section class="guideGrid card">
      <div class="guideList"><h6>Common questions</h6>
      ${s.guide.lessons.map((v) => button('lesson', esc(v.title), item.id === v.id ? 'chosen' : '', v.id)).join('')}</div>
      <div class="guideAnswer">
        <span class="aiCaption">${icon('cloud-off', 16)} Available offline</span>
        <h2>${esc(item.title)}</h2><div class="localText">${esc(item.answer)}</div>
        ${item.id === 'connect' ? button('provider', 'ChatGPT', 'primary', 'chatgpt') + ' ' + button('provider', 'Claude', '', 'claude') : btn('nav:' + target, 'Open ' + esc(nav.find((n) => n[0] === target)?.[1]), 'arrow-right', 'primary')}
      </div>
    </section>
    <p class="assistFoot">These answers come from SJ Books on this device. For a custom question, choose ChatGPT or Claude. Nothing is sent to an AI service here.</p>`;
  }
  function profile(s) {
    const a = s.account;
    if (!a.connected) return '';
    return `<div class="linkedProvider"><div><b>${esc(a.email || labels[s.provider])}</b><p>${s.provider === 'claude' ? 'Connected · Anthropic API billing' : a.sharing ? 'Using ChatGPT plan' : 'Plan usage is off'}</p></div>
    ${s.provider === 'chatgpt' ? button('usage', 'Manage usage', 'link') : ''}
    ${button('disconnect', s.provider === 'chatgpt' ? 'Sign out' : 'Remove key', 'link danger')}</div>`;
  }
  function providerPanel(s) {
    const g = s.provider === 'chatgpt',
      a = s.account || {},
      ready = a.connected && (!g || a.sharing);
    const profiles =
      g && a.accounts?.length
        ? `<div class="profiles">
      <label>ChatGPT account ${select(
        'connection',
        a.accounts.map((c) => [c.id, c.label + (c.connected ? '' : ' · signed out')]),
        a.accounts.find((c) => c.active)?.id,
      )}</label>
      ${button('addAccount', 'Add account', 'link')}</div>`
        : '';
    return `<section class="card assistCard">
      <span class="aiCaption">${icon('sparkles')} ${labels[s.provider]} in SJ Books</span>
      ${profile(s)}
      ${profiles}
      ${
        !ready
          ? g
            ? `<h2>Connect your ChatGPT plan</h2>
        <p>Eligible Plus and Pro users can approve plan usage or credits for SJ Books. Sign in on OpenAI’s website in your default browser.</p>
        ${button('connect', 'Continue with ChatGPT', 'chatgptConnect')}`
            : `<h2>Connect Claude</h2>
        <p>Use a workspace-scoped Anthropic Developer API key. API charges apply separately from a Claude subscription.</p>
        <label>Developer API key<input type="password" autocomplete="off" spellcheck="false" name="claudeKey" maxlength="512" placeholder="Paste your API key here"></label>
        <div class="assistActions">${button('connect', 'Verify and save key', 'primary')}${button('keys', 'Get an API key', 'link')}</div>`
          : `<div class="modelRow">${
              s.models.length
                ? `<label>Model ${select(
                    'aiModel',
                    s.models.map((m) => [m.id, m.label]),
                    s.model,
                  )}</label>`
                : ''
            }
        ${button('models', s.models.length ? 'Refresh models' : 'Load models', s.models.length ? 'link' : 'primary')}</div>`
      }
      <p class="assistFoot">Connections use this computer account’s protected storage and are available across its businesses. They are excluded from backups.</p>
    </section>`;
  }
  function compose(s) {
    const name = labels[s.provider];
    return `<section class="card assistCard composer">
      <h3>Ask about a task</h3>
      <p>Try a sample question or enter your own. Each question stands alone.</p>
      <div class="examples">${['Explain my cash and profit', 'How do I invoice a delivery?', 'Draft a polite payment reminder', 'Help set up my business'].map((t, i) => button('example', t, '', String(i))).join('')}</div>
      <label>Your question<textarea maxlength="3000" rows="3" id="aiQuestion" placeholder="How do I record a partial payment?" spellcheck="false">${esc(s.question)}</textarea></label>
      <label class="check"><input id="aiTotals" type="checkbox" ${s.include ? 'checked' : ''} ${!s.guide.summary ? 'disabled' : ''}>Include totals from this business for this question</label>
      <pre id="shareSummary" ${s.include ? '' : 'hidden'}>${esc(s.guide.summary)}</pre>
      <p class="assistFoot">Use examples. Omit names, private records and credentials. A model can make mistakes. Check any advice before acting.</p>
      <div class="assistActions">
        ${s.models.length ? button('review', 'Review question', 'primary') : ''}
        ${button('copy', 'Copy question')}${button('browser', 'Open ' + name + ' in browser', 'link')}
      </div>
      <p class="assistFoot">Browser option · Sign in there and paste the question yourself. Opening the site sends no question or totals. Copy places your selected text on the system clipboard.</p>
    </section>`;
  }
  function confirm(s) {
    return `<section class="card assistCard"><h2>Review before sending</h2>
      <p>To ${labels[s.provider]} · ${esc(s.models.find((m) => m.id === s.model)?.label)} · ${s.provider === 'claude' ? 'Anthropic API billing' : 'Using ChatGPT plan'}</p>
      <pre>${esc(s.review.input)}</pre>
      <details><summary>View the SJ Books instructions sent with this question</summary><pre>${esc(s.review.instructions)}</pre></details>
      <p>Only this question, any totals shown above and the instructions will be sent. The provider processes them under its terms.</p>
      <div class="assistActions">${button('edit', 'Back to edit')}${button('send', 'Send to ' + labels[s.provider], 'primary')}</div></section>`;
  }
  function draw(s) {
    if (s !== session) return;
    for (const b of el('[data-help=provider]'))
      b.setAttribute('aria-pressed', String(b.dataset.id === s.provider));
    $('.assistantBody').innerHTML =
      s.provider === 'local'
        ? local(s)
        : `
    ${
      s.answer
        ? `<section class="card assistCard aiResponse"><div class="spread"><h3>${labels[s.provider]} reply</h3>${button('clear', 'Clear', 'link')}</div><p>${esc(s.asked)}</p><div class="aiText">${esc(s.answer)}</div>
    <p class="assistFoot">Check the figures before acting. No records were changed. Leaving this page clears the answer from SJ Books.</p></section>`
        : ''
    }
    ${s.review ? confirm(s) : providerPanel(s) + compose(s)}`;
  }
  async function mount(provider = 'local') {
    destroy();
    const s = (session = {
      provider,
      lesson: 'snapshot',
      account: {},
      models: [],
      question: '',
      include: false,
      answer: '',
      busy: false,
    });
    $('.assistantBody').replaceChildren();
    await operation(s, 'Opening assistant…', async () => {
      s.guide = await send(s, 'guide');
      if (session !== s) return;
      if (provider !== 'local') s.account = await send(s, 'status');
      draw(s);
    });
  }
  async function loadModels(s) {
    s.models = [];
    s.models = await send(s, 'models');
    s.model = s.models[0].id;
    draw(s);
  }
  async function connect(s, accountId, selectOnly = false) {
    const key = $('[name=claudeKey]');
    const fields = s.provider === 'chatgpt' ? { accountId } : { key: key.value };
    if (key) key.value = '';
    if (accountId) {
      s.question = s.answer = s.asked = '';
      s.include = false;
      draw(s);
    }
    s.account = await send(s, selectOnly ? 'select' : 'connect', fields);
    if (session !== s) return;
    s.models = [];
    s.answer = '';
    s.include = false;
    draw(s);
    if (s.provider === 'chatgpt' && s.account.sharing && (await send(s, 'welcome')) && s === session)
      modal(
        'ChatGPT plan connected',
        '<p>Eligible requests in SJ Books will use your ChatGPT plan or credits. You can review limits and manage usage in ChatGPT settings.</p>',
        '',
        button('usage', 'Manage usage', 'link') + primary('close', 'Got it', 'check'),
      );
    if (s.account.connected && (s.provider === 'claude' || s.account.sharing)) await loadModels(s);
  }
  async function handle(b) {
    const s = session;
    if (!s) return;
    const op = b.dataset.help,
      id = b.dataset.id;
    if (op === 'cancel') {
      await send(s, 'cancel').catch(() => {});
      if (s === session) await mount(s.provider);
      return;
    }
    if (s.busy && op !== 'usage') return;
    if (op === 'provider') {
      if (id !== s.provider) await mount(id);
      return;
    }
    if (op === 'lesson') {
      s.lesson = id;
      draw(s);
      return;
    }
    if (op === 'example') {
      s.question = [
        'Explain the difference between cash and profit. What should I check in Reports?',
        'How do I invoice a delivery order without recording the sale twice?',
        'Draft a short, friendly reminder for an overdue invoice. Use placeholders for names, dates and amounts.',
        'Walk me through the first week in SJ Books for a ' +
          businessNatures.list.find((r) => r[0] === book.businessType)[1].toLowerCase() +
          '. Which tools should I enable? Use fictional examples.',
      ][Number(id)];
      $('#aiQuestion').value = s.question;
      $('#aiQuestion').focus();
      return;
    }
    if (['usage', 'keys', 'browser'].includes(op)) {
      try {
        await send(s, 'open', { page: op === 'browser' ? s.provider : op });
      } catch (e) {
        status(s, e.message, true);
      }
      return;
    }
    const fields = { question: s.question, include: s.include, model: s.model };
    await operation(
      s,
      op === 'connect' && s.provider === 'chatgpt'
        ? 'Finish sign-in in your browser…'
        : op === 'send'
          ? 'Waiting for ' + labels[s.provider] + '…'
          : 'Working…',
      async () => {
        switch (op) {
          case 'connect':
            return connect(s);
          case 'addAccount':
            return connect(s, 'new');
          case 'switch':
            return connect(s, id, s.account.accounts.find((c) => c.id === id)?.connected);
          case 'models':
            return loadModels(s);
          case 'disconnect':
            // Revoke may fail remotely after the local credentials are gone.
            s.question = s.answer = s.asked = '';
            s.include = false;
            s.models = [];
            draw(s);
            s.account = await send(s, 'disconnect');
            break;
          case 'copy':
            await send(s, 'copy', fields);
            status(s, 'Question copied. Paste it in your browser when ready.');
            return;
          case 'review':
            s.review = await send(s, 'review', fields);
            s.answer = '';
            break;
          case 'edit':
            await send(s, 'discard');
            s.review = null;
            break;
          case 'send': {
            const reply = await send(s, 'send', { token: s.review.token });
            s.answer = reply.answer;
            s.asked = s.question;
            s.review = null;
            s.question = '';
            s.include = false;
            break;
          }
          case 'clear':
            s.answer = '';
            s.asked = '';
            break;
          default:
            return;
        }
        draw(s);
        if (s === session && ['send', 'review', 'edit'].includes(op)) $('main').scrollTop = 0;
      },
    );
  }
  document.addEventListener('input', (e) => {
    if (!session) return;
    if (e.target.id === 'aiQuestion') session.question = e.target.value;
    if (e.target.id === 'aiTotals') {
      session.include = e.target.checked;
      $('#shareSummary').hidden = !session.include;
    }
    if (e.target.name === 'aiModel') session.model = e.target.value;
  });
  document.addEventListener('change', (e) => {
    if (session && e.target.name === 'connection')
      handle({ dataset: { help: 'switch', id: e.target.value } });
  });
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-help]');
    if (target) handle(target);
  });
  return { mount, destroy, template };
})();
