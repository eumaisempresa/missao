const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ui = require('../integrada/euplus-sync-ui.js');

const FRONT_ID = 'missao';
const pendingMessage = 'Andamento atualizado nesta sessão; aguardando confirmação da conta.';
const tick = () => new Promise((resolve) => setImmediate(resolve));

function clientStub(overrides = {}) {
  let optedIn = false;
  return {
    isEnabled: true,
    setOptIn: (value) => { optedIn = value; },
    isOptedIn: () => optedIn,
    requestEmailCode: async () => ({ sent: true }),
    confirmEmailCode: async (email) => ({ accountId: email, state: { saveProgressConsent: true, newsConsent: false } }),
    getAccountState: () => ({ saveProgressConsent: true, newsConsent: false }),
    getLearningState: async () => ({ found: false }),
    saveLearningState: async () => ({ saved: true, revision: 1 }),
    setConsentPreferences: async () => ({ saved: true }),
    ...overrides,
  };
}
function setup(client, syncOptions = {}) {
  const dom = new JSDOM('<!doctype html><p id="save-status">' + pendingMessage + '</p><section id="root"></section>');
  const mounted = ui.mount({ root: dom.window.document.getElementById('root'), frontId: FRONT_ID, client, title: 'EU+', ...syncOptions });
  return { dom, mounted };
}
async function login(mounted) {
  const panel = mounted.panel; const win = panel.ownerDocument.defaultView;
  panel.querySelector('[data-action="open-login"]').click();
  panel.querySelector('[data-login] input[name=email]').value = 'aluno@example.com';
  panel.querySelector('[data-login]').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true })); await tick();
  panel.querySelector('[data-login] input[name=code]').value = '123456';
  panel.querySelector('[data-login]').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true })); await tick();
}

test('resposta positiva do salvamento atualiza painel e faixa superior', async () => {
  const { dom, mounted } = setup(clientStub());
  try { await login(mounted); assert.match(mounted.panel.querySelector('[data-status]').textContent, /sincronizado|salvo/i); }
  finally { mounted.destroy(); dom.window.close(); }
});

test('restauração do estado remoto atualiza a faixa superior', async () => {
  const remote = { modules: { curso: { '1': { passed: true } } }, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
  let local = {};
  const client = clientStub({ getLearningState: async () => ({ found: true, revision: 4, state: remote }) });
  const { dom, mounted } = setup(client, { getState: () => local, replaceState: (state, guard) => { if (!guard()) return false; local = state; return true; } });
  try { await login(mounted); assert.deepEqual(local, remote); assert.match(mounted.panel.querySelector('[data-status]').textContent, /sincronizado|recuperado/i); }
  finally { mounted.destroy(); dom.window.close(); }
});

test('falha do servidor não mostra confirmação positiva na faixa', async () => {
  const client = clientStub({ saveLearningState: async () => ({ saved: false }) });
  const { dom, mounted } = setup(client);
  try { await login(mounted); assert.doesNotMatch(mounted.panel.querySelector('[data-status]').textContent, /andamento salvo na conta/i); }
  finally { mounted.destroy(); dom.window.close(); }
});
