const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ui = require('../integrada/euplus-sync-ui.js');
const { createClient } = require('../integrada/euplus-course-client.js');

const FRONT_ID = 'missao';
const future = new Date(Date.now() + 86400000).toISOString();
const tick = () => new Promise((resolve) => setImmediate(resolve));

class MapStorage {
  constructor() { this.data = new Map(); }
  getItem(key) { return this.data.has(key) ? this.data.get(key) : null; }
  setItem(key, value) { this.data.set(key, String(value)); }
  removeItem(key) { this.data.delete(key); }
}

function clientStub(overrides = {}) {
  let optedIn = false;
  return {
    isEnabled: true,
    setOptIn: (value) => { optedIn = value; },
    isOptedIn: () => optedIn,
    clearSession: () => { clientStub.cleared += 1; },
    requestEmailCode: async () => ({ sent: true }),
    confirmEmailCode: async (email) => ({ accountId: email, state: { saveProgressConsent: false, newsConsent: false } }),
    getAccountState: () => ({ saveProgressConsent: false, newsConsent: false }),
    setConsentPreferences: async () => ({ saved: true }),
    ...overrides,
  };
}
clientStub.cleared = 0;
function setup(storage, client) {
  const dom = new JSDOM('<!doctype html><section id="root"></section>');
  const mounted = ui.mount({ root: dom.window.document.getElementById('root'), storage, frontId: FRONT_ID, client, title: 'EU+' });
  return { dom, mounted };
}

async function login(mounted) {
  const panel = mounted.panel;
  const win = panel.ownerDocument.defaultView;
  panel.querySelector('[data-action="open-login"]').click();
  panel.querySelector('[data-login] input[name=email]').value = 'aluno@example.com';
  panel.querySelector('[data-login]').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  panel.querySelector('[data-login] input[name=code]').value = '123456';
  panel.querySelector('[data-login]').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
}

test('cliente desativado ainda permite estudo público e não expõe integração funcional', () => {
  const client = createClient({ frontId: FRONT_ID, enabled: false });
  const { dom, mounted } = setup(new MapStorage(), client);
  assert.ok(mounted.panel.querySelector('[data-action="logout"]'));
  mounted.panel.querySelector('[data-action="study"]').click();
  assert.match(mounted.panel.querySelector('[data-status]').textContent, /sem conta e sem código/);
  assert.throws(() => client.getLearningState(), /Opt-in explícito/);
  mounted.destroy(); dom.window.close();
});

test('logout DOM invalida a sessão sem depender de reload e permite continuar estudando', async () => {
  const storage = new MapStorage();
  const client = clientStub();
  const { dom, mounted } = setup(storage, client);
  await login(mounted);
  mounted.panel.querySelector('[data-action="logout"]').click();
  assert.equal(clientStub.cleared > 0, true);
  assert.equal(mounted.panel.querySelector('[data-entry]').hidden, false);
  assert.match(mounted.panel.querySelector('[data-status]').textContent, /continuar estudando ou entrar novamente/);
  mounted.panel.querySelector('[data-action="study"]').click();
  assert.match(mounted.panel.querySelector('[data-status]').textContent, /sem conta e sem código/);
  mounted.destroy(); dom.window.close();
});

test('cadastro público exige código e mantém separadas as escolhas de consentimento', async () => {
  const calls = [];
  const client = clientStub({
    requestRegistrationCode: async (email) => { calls.push(['request', email]); return { sent: true }; },
    registerAccount: async (...args) => { calls.push(['register', ...args]); return { accountId: args[0], saveProgressConsent: args[3], newsConsent: args[4] }; },
    getAccountState: () => ({ saveProgressConsent: true, newsConsent: false }),
    setOptIn() {}, isOptedIn: () => true, getLearningState: async () => ({ found: false }), saveLearningState: async () => ({ saved: true, revision: 1 }),
  });
  const { dom, mounted } = setup(new MapStorage(), client);
  const form = mounted.panel.querySelector('[data-register]');
  mounted.panel.querySelector('[data-action="open-register"]').click();
  for (const [name, value] of [['firstName', 'Ana'], ['currentRole', 'Analista'], ['desiredRole', 'Gestora'], ['email', 'ana@example.com']]) form.elements[name].value = value;
  form.elements.saveProgress.checked = true;
  form.elements.materialsOptIn.checked = false;
  form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick();
  assert.deepEqual(calls[0], ['request', 'ana@example.com']);
  form.elements.registrationCode.value = '123456';
  form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick();
  assert.equal(calls[1][4], true); assert.equal(calls[1][5], false);
  mounted.destroy(); dom.window.close();
});
