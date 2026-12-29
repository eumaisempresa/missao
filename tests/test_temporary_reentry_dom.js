const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ui = require('../integrada/euplus-sync-ui.js');

const tick = () => new Promise(resolve => setImmediate(resolve));
function clientStub(calls, saveProgressConsent) {
  let optedIn = false;
  return {
    isEnabled: true,
    setOptIn(value) { optedIn = value; },
    isOptedIn() { return optedIn; },
    requestRegistrationCode() { calls.request += 1; return Promise.resolve({ sent: true }); },
    registerAccount(email, code, profile, save, news) { calls.register += 1; calls.payload = { email, code, profile, save, news }; return Promise.resolve({ accountId: email, saveProgressConsent: save, newsConsent: news, state: { saveProgressConsent: save, newsConsent: news } }); },
    getAccountState() { return { saveProgressConsent }; },
    getLearningState() { calls.get += 1; return Promise.resolve({ found: false }); },
    saveLearningState() { calls.save += 1; return Promise.resolve({ saved: true, revision: 1 }); },
  };
}
function fill(form) {
  for (const [name, value] of [['firstName', 'Ana'], ['currentRole', 'Analista'], ['desiredRole', 'Gestora'], ['email', 'ana@example.com']]) form.elements[name].value = value;
}

test('estudo aberto não chama RPC e cadastro opt-in false não sincroniza', async () => {
  const dom = new JSDOM('<section id="root"></section>');
  const calls = { request: 0, register: 0, get: 0, save: 0 };
  const mounted = ui.mount({ root: dom.window.document.querySelector('#root'), frontId: 'missao', client: clientStub(calls, false), getState: () => ({ modules: { aula: { concluida: true } } }) });
  const panel = mounted.panel;
  panel.querySelector('[data-action="study"]').click();
  assert.equal(calls.get + calls.save, 0);
  panel.querySelector('[data-action="open-register"]').click();
  const form = panel.querySelector('[data-register]'); fill(form); form.elements.saveProgress.checked = false; form.elements.materialsOptIn.checked = true;
  form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick();
  form.elements.registrationCode.value = '123456'; form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick(); await tick();
  assert.equal(calls.register, 1); assert.equal(calls.payload.save, false); assert.equal(calls.payload.news, true); assert.equal(calls.get + calls.save, 0);
  mounted.destroy(); dom.window.close();
});
