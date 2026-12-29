const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ui = require('../integrada/euplus-sync-ui.js');
const FRONT_ID = 'missao';
const tick = () => new Promise(resolve => setImmediate(resolve));

function client(calls) {
  let optedIn = false;
  return {
    isEnabled: true,
    setOptIn(value) { optedIn = value; },
    isOptedIn() { return optedIn; },
    requestEmailCode() { calls.loginRequest += 1; return Promise.resolve({ sent: true }); },
    confirmEmailCode(email) { calls.loginConfirm += 1; return Promise.resolve({ accountId: email, state: { saveProgressConsent: true, newsConsent: false } }); },
    getAccountState() { return { saveProgressConsent: true, newsConsent: false }; },
    getLearningState() { calls.get += 1; return Promise.resolve({ found: false }); },
    saveLearningState() { calls.save += 1; return Promise.resolve({ saved: true, revision: 1 }); },
  };
}

async function login(mounted) {
  const p = mounted.panel; const w = p.ownerDocument.defaultView;
  p.querySelector('[data-action="open-login"]').click();
  p.querySelector('[data-login] input[name=email]').value = 'a@b.com';
  p.querySelector('[data-login]').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await tick();
  p.querySelector('[data-login] input[name=code]').value = '123456';
  p.querySelector('[data-login]').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await tick();
}

test('V22 conta cobre acesso público, login, sincronização, logout e troca de identidade', async () => {
  const calls = { loginRequest: 0, loginConfirm: 0, get: 0, save: 0 };
  let state = { modules: { aula: { concluida: true } }, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
  const dom = new JSDOM('<section id="root"></section>');
  const mounted = ui.mount({ root: dom.window.document.querySelector('#root'), frontId: FRONT_ID, client: client(calls), getState: () => state, clearState: () => { state = { modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} }; } });
  await login(mounted);
  assert.equal(calls.loginConfirm, 1); assert.ok(calls.get >= 1);
  mounted.panel.querySelector('[data-action="logout"]').click();
  assert.equal(mounted.panel.querySelector('[data-entry]').hidden, false);
  await login(mounted); assert.equal(calls.loginConfirm, 2);
  mounted.destroy(); dom.window.close();
});

test('coordenador mantém conflito explícito e limpa na troca de identidade', async () => {
  let state = { modules: { local: { concluida: true } }, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
  const remote = { modules: { remote: { concluida: true } }, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
  const co = ui.createCoordinator({ client: { getLearningState: () => Promise.resolve({ found: true, revision: 2, state: remote }), saveLearningState: () => Promise.resolve({ saved: true, revision: 3 }) }, getState: () => state, clearState: () => { state = { modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} }; }, replaceState: (next, guard) => { if (!guard()) return false; state = next; return true; } });
  co.setIdentity('A'); await assert.rejects(() => co.syncAll(), error => error.conflict === true); await co.resolveConflict('remote'); assert.deepEqual(state, remote); co.setIdentity('B'); assert.deepEqual(state, { modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} }); co.close();
});
