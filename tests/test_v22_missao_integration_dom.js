const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ui = require('../integrada/euplus-sync-ui.js');
const clientApi = require('../integrada/euplus-course-client.js');

const FRONT_ID = 'missao';
const tick = () => new Promise((resolve) => setImmediate(resolve));
const state = () => ({ modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} });

function strictClient(options = {}) {
  const calls = [];
  let account = null;
  let optedIn = false;
  const remote = options.remote || { found: false };
  const client = {
    isEnabled: true,
    setOptIn(value) { optedIn = value === true; },
    isOptedIn() { return optedIn; },
    getAccountState() { return account && account.state; },
    getSessionToken() { return account && account.sessionToken || ''; },
    clearSession() { account = null; optedIn = false; calls.push(['clearSession']); },
    requestRegistrationCode(email) { calls.push(['mfRequestRegistrationCode', { email }]); return Promise.resolve({ sent: true }); },
    registerAccount(email, code, profile, saveProgressConsent, newsConsent) {
      calls.push(['mfRegisterAccount', { email, code, profile, saveProgressConsent, newsConsent }]);
      account = { sessionToken: 'session-' + email, state: { email, emailVerified: true, saveProgressConsent, newsConsent } };
      return Promise.resolve({ signedIn: true, sessionToken: account.sessionToken, state: account.state, expiresAt: '2099-01-01T00:00:00.000Z' });
    },
    requestEmailCode(email) { calls.push(['mfRequestEmailCode', { email }]); return Promise.resolve({ sent: true }); },
    confirmEmailCode(email, code) {
      calls.push(['mfConfirmEmailCode', { email, code }]);
      const saveProgressConsent = options.loginSaveProgressConsent === true;
      account = { sessionToken: 'session-' + email, state: { email, emailVerified: true, saveProgressConsent, newsConsent: false } };
      return Promise.resolve({ signedIn: true, sessionToken: account.sessionToken, state: account.state, expiresAt: '2099-01-01T00:00:00.000Z' });
    },
    setConsentPreferences(saveProgressConsent, newsConsent) {
      calls.push(['mfSetConsentPreferences', { sessionToken: account && account.sessionToken, saveProgressConsent, newsConsent }]);
      account.state = { ...account.state, saveProgressConsent, newsConsent };
      optedIn = saveProgressConsent;
      return Promise.resolve({ saved: true, saveProgressConsent, newsConsent });
    },
    setCertificateConsent(consent) {
      calls.push(['mfSetCertificateConsent', { sessionToken: account && account.sessionToken, consent }]);
      return Promise.resolve(options.certificateConsentResult || { saved: true, certificateConsent: consent, certificateIssueConsent: consent });
    },
    setCertificateDisplayConsent(consent) {
      calls.push(['mfSetCertificateDisplayConsent', { sessionToken: account && account.sessionToken, consent }]);
      return Promise.resolve(options.certificateDisplayResult || { saved: true, certificateDisplayConsent: consent });
    },
    getLearningState() { calls.push(['mfGetLearningState', { sessionToken: account && account.sessionToken, frontId: FRONT_ID }]); return Promise.resolve(typeof remote === 'function' ? remote() : remote); },
    saveLearningState(snapshot, expectedRevision) {
      calls.push(['mfSaveLearningState', { sessionToken: account && account.sessionToken, frontId: FRONT_ID, state: snapshot, expectedRevision }]);
      return Promise.resolve(options.saveResult || { saved: true, revision: expectedRevision + 1 });
    },
    dispose() {},
  };
  const allowed = new Set(['mfRequestRegistrationCode', 'mfRegisterAccount', 'mfRequestEmailCode', 'mfConfirmEmailCode', 'mfSetConsentPreferences', 'mfSetCertificateConsent', 'mfSetCertificateDisplayConsent', 'mfGetLearningState', 'mfSaveLearningState', 'clearSession']);
  for (const name of Object.keys(client)) {
    if (typeof client[name] === 'function' && !['setOptIn', 'isOptedIn', 'getAccountState', 'getSessionToken', 'dispose'].includes(name)) {
      const original = client[name];
      client[name] = (...args) => { const before = calls.length; const result = original(...args); if (calls.length > before && !allowed.has(calls[calls.length - 1][0])) throw new Error('RPC não permitido: ' + calls[calls.length - 1][0]); return result; };
    }
  }
  client.calls = calls;
  return client;
}

function setup(client, local = state()) {
  const dom = new JSDOM('<!doctype html><section id="root"></section>', { url: 'https://trilhas.eumaisempresa.com.br/missao/' });
  const mounted = ui.mount({ root: dom.window.document.querySelector('#root'), frontId: FRONT_ID, client, getState: () => local, clearState: () => { Object.assign(local, state()); }, replaceState: (next, isCurrent) => isCurrent() && (Object.keys(local).forEach((key) => delete local[key]), Object.assign(local, next), true), eventTarget: dom.window, debounceMs: 1 });
  return { dom, mounted, local };
}

function fillRegistration(panel, values = {}) {
  const form = panel.querySelector('[data-register]');
  for (const [name, value] of Object.entries({ firstName: 'Ana', currentRole: 'Analista', desiredRole: 'Gestora', email: 'ana@example.com', whatsapp: '', ...values })) form.elements[name].value = value;
  return form;
}

async function submit(form, dom) { form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await tick(); }
async function requestCode(panel) { panel.querySelector('[data-action="request-registration-code"]').click(); await tick(); }
async function createAccount(panel) { panel.querySelector('[data-action="create-account"]').click(); await tick(); }

test('registro com progresso true usa exatamente payload V22 e sincroniza sem consentimento implícito', async () => {
  const client = strictClient(); const { dom, mounted } = setup(client, { ...state(), books: { curso: { '1': 'rascunho local' } } });
  mounted.panel.querySelector('[data-action="open-register"]').click();
  const form = fillRegistration(mounted.panel); form.elements.saveProgress.checked = true; form.elements.materialsOptIn.checked = false;
  await requestCode(mounted.panel); assert.equal(client.calls[0][0], 'mfRequestRegistrationCode');
  form.elements.registrationCode.value = '123456'; await createAccount(mounted.panel);
  const registration = client.calls.find((entry) => entry[0] === 'mfRegisterAccount')[1];
  assert.equal(registration.saveProgressConsent, true); assert.equal(registration.newsConsent, false); assert.equal(registration.code, '123456');
  assert.ok(client.calls.some((entry) => entry[0] === 'mfGetLearningState')); assert.ok(client.calls.some((entry) => entry[0] === 'mfSaveLearningState'));
  assert.equal(client.calls.some((entry) => entry[0] === 'mfConsentLearning'), false);
  mounted.destroy(); dom.window.close();
});

test('registro com progresso false mantém conta ativa sem RPC de leitura/gravação de andamento', async () => {
  const client = strictClient(); const { dom, mounted } = setup(client);
  mounted.panel.querySelector('[data-action="open-register"]').click();
  const form = fillRegistration(mounted.panel); form.elements.saveProgress.checked = false; form.elements.materialsOptIn.checked = true;
  await requestCode(mounted.panel); form.elements.registrationCode.value = '654321'; await createAccount(mounted.panel);
  assert.equal(client.calls.some((entry) => entry[0] === 'mfGetLearningState'), false);
  assert.equal(client.calls.some((entry) => entry[0] === 'mfSaveLearningState'), false);
  assert.equal(mounted.panel.querySelector('[data-news]').checked, true);
  mounted.destroy(); dom.window.close();
});

test('cadastro exibe quatro escolhas opcionais desmarcadas e envia certificados somente após sessão', async () => {
  const client = strictClient(); const { dom, mounted } = setup(client);
  mounted.panel.querySelector('[data-action="open-register"]').click();
  const form = fillRegistration(mounted.panel);
  for (const name of ['saveProgress', 'materialsOptIn', 'certificateIssueConsent', 'certificateDisplayConsent']) assert.equal(form.elements[name].checked, false);
  form.elements.certificateIssueConsent.checked = true; form.elements.certificateDisplayConsent.checked = true;
  await requestCode(mounted.panel); form.elements.registrationCode.value = '234567'; await createAccount(mounted.panel); await tick();
  const registration = client.calls.find((entry) => entry[0] === 'mfRegisterAccount')[1];
  assert.deepEqual(Object.keys(registration).sort(), ['code', 'email', 'newsConsent', 'profile', 'saveProgressConsent'].sort());
  assert.deepEqual(client.calls.filter((entry) => entry[0].startsWith('mfSetCertificate')).map((entry) => entry[0]), ['mfSetCertificateConsent', 'mfSetCertificateDisplayConsent']);
  mounted.destroy(); dom.window.close();
});

test('falha de consentimento preserva apenas a chamada falhada e permite repetir sem novo cadastro', async () => {
  let attempts = 0;
  const client = strictClient({ certificateDisplayResult: { saved: false, certificateDisplayConsent: true } });
  const original = client.setCertificateDisplayConsent;
  client.setCertificateDisplayConsent = (...args) => { attempts += 1; return attempts === 1 ? Promise.reject(new Error('indisponível')) : original(...args); };
  const { dom, mounted } = setup(client); mounted.panel.querySelector('[data-action="open-register"]').click();
  const form = fillRegistration(mounted.panel); form.elements.certificateDisplayConsent.checked = true;
  await requestCode(mounted.panel); form.elements.registrationCode.value = '345678'; await createAccount(mounted.panel); await tick();
  assert.equal(client.calls.filter((entry) => entry[0] === 'mfRegisterAccount').length, 1);
  assert.equal(mounted.panel.querySelector('[data-action="retry-certificate-consents"]').hidden, false);
  mounted.panel.querySelector('[data-action="retry-certificate-consents"]').click(); await tick();
  assert.equal(client.calls.filter((entry) => entry[0] === 'mfRegisterAccount').length, 1);
  assert.equal(attempts, 2); mounted.destroy(); dom.window.close();
});

test('login, restauração remota, autosave, consentimento separado, logout e troca de conta não contaminam estado', async () => {
  const remote = { found: true, revision: 4, state: { ...state(), modules: { remoto: { '1': { passed: true } } } } };
  const client = strictClient({ remote, loginSaveProgressConsent: true }); const local = state(); const { dom, mounted } = setup(client, local);
  mounted.panel.querySelector('[data-action="open-login"]').click(); const form = mounted.panel.querySelector('[data-login]'); form.elements.email.value = 'aluno@example.com'; await submit(form, dom); form.elements.code.value = '111222'; await submit(form, dom);
  await tick(); assert.equal(local.modules.remoto['1'].passed, true);
  local.books.local = { '1': 'edicao' }; dom.window.dispatchEvent(new dom.window.CustomEvent('euplus:learning-change', { detail: { source: 'test' } })); await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(client.calls.some((entry) => entry[0] === 'mfSaveLearningState'));
  const account = mounted.panel.querySelector('[data-news]'); account.checked = true; mounted.panel.querySelector('[data-action="save-news"]').click(); await tick();
  assert.ok(client.calls.some((entry) => entry[0] === 'mfSetConsentPreferences'));
  mounted.panel.querySelector('[data-action="logout"]').click(); assert.deepEqual(local, state()); assert.equal(client.calls.at(-1)[0], 'clearSession');
  mounted.destroy(); dom.window.close();
});

test('conflito V22 é reportado sem sobrescrever e estado grande é rejeitado antes da ponte', async () => {
  const conflict = { conflict: true, revision: 9, state: { ...state(), modules: { remoto: { '1': { passed: true } } } } };
  const client = strictClient({ remote: { found: false }, saveResult: conflict }); const local = { ...state(), books: { local: { '1': 'texto' } } }; const coordinator = ui.createCoordinator({ client, getState: () => local, eventTarget: new (require('node:events').EventEmitter)() });
  coordinator.setIdentity('aluno@example.com'); await assert.rejects(coordinator.syncAll(), (error) => error.conflict === true); assert.equal(client.calls.filter((entry) => entry[0] === 'mfSaveLearningState').length, 1);
  const direct = clientApi.createClient({ frontId: FRONT_ID, enabled: false }); await assert.rejects(direct.saveLearningState('x'.repeat(18001), 0), /18\.000/);
  coordinator.close();
});

test('estudo aberto não chama nenhuma RPC e cadastro não exige checkbox de progresso', async () => {
  const client = strictClient(); const { dom, mounted } = setup(client); mounted.panel.querySelector('[data-action="study"]').click(); assert.match(mounted.panel.querySelector('[data-status]').textContent, /sem conta e sem código/); assert.equal(client.calls.length, 0); mounted.destroy(); dom.window.close();
});

test('cadastro separa etapas, não afirma envio, mostra erro e ignora duplo clique', async () => {
  let requestCalls = 0;
  let rejectRequest;
  const requestPromise = new Promise((resolve, reject) => { rejectRequest = reject; });
  const client = strictClient();
  client.requestRegistrationCode = () => { requestCalls += 1; return requestPromise; };
  const { dom, mounted } = setup(client);
  const panel = mounted.panel;
  panel.querySelector('[data-action="open-register"]').click();
  const form = fillRegistration(panel);
  const request = panel.querySelector('[data-action="request-registration-code"]');
  const create = panel.querySelector('[data-action="create-account"]');
  assert.equal(request.hidden, false); assert.equal(create.hidden, false); assert.equal(create.disabled, true);
  request.click(); request.click();
  assert.equal(requestCalls, 1); assert.equal(request.disabled, true); assert.equal(create.disabled, true);
  rejectRequest(new Error('backend uniforme'));
  await tick();
  assert.match(panel.querySelector('[data-status]').textContent, /Não foi possível processar a solicitação/);
  assert.doesNotMatch(panel.querySelector('[data-status]').textContent, /enviado/i);
  assert.equal(request.disabled, false); assert.equal(create.disabled, true);
  mounted.destroy(); dom.window.close();
});

test('alteração autenticada de salvamento emite saveConsent após confirmação e preserva sessão', async () => {
  const client = strictClient({ loginSaveProgressConsent: false });
  const { dom, mounted } = setup(client);
  const events = [];
  dom.window.addEventListener('euplus:access-mode-changed', (event) => events.push(event.detail));
  mounted.panel.querySelector('[data-action="open-login"]').click();
  const form = mounted.panel.querySelector('[data-login]'); form.elements.email.value = 'aluno@example.com';
  await submit(form, dom); form.elements.code.value = '111222'; await submit(form, dom);
  const checkbox = mounted.panel.querySelector('[data-save-progress]');
  checkbox.checked = true; mounted.panel.querySelector('[data-action="save-progress"]').click(); await tick();
  assert.equal(client.calls.at(-1)[0], 'mfSetConsentPreferences');
  assert.equal(events.at(-1).saveConsent, true);
  checkbox.checked = false; mounted.panel.querySelector('[data-action="save-progress"]').click(); await tick();
  assert.equal(events.at(-1).saveConsent, false);
  assert.equal(client.getSessionToken(), 'session-aluno@example.com');
  mounted.destroy(); dom.window.close();
});

test('falha ao alterar salvamento desfaz checkbox e não emite saveConsent', async () => {
  const client = strictClient({ loginSaveProgressConsent: false });
  client.setConsentPreferences = () => Promise.reject(new Error('indisponível'));
  const { dom, mounted } = setup(client);
  const events = [];
  dom.window.addEventListener('euplus:access-mode-changed', (event) => events.push(event.detail));
  mounted.panel.querySelector('[data-action="open-login"]').click();
  const form = mounted.panel.querySelector('[data-login]'); form.elements.email.value = 'aluno@example.com';
  await submit(form, dom); form.elements.code.value = '111222'; await submit(form, dom);
  const checkbox = mounted.panel.querySelector('[data-save-progress]');
  checkbox.checked = true; mounted.panel.querySelector('[data-action="save-progress"]').click(); await tick();
  assert.equal(checkbox.checked, false);
  assert.deepEqual(events.map((event) => event.saveConsent), [false]);
  mounted.destroy(); dom.window.close();
});

test('OTP pendente permanece associado ao mesmo e-mail do perfil até criar cadastro', async () => {
  const client = strictClient(); const { dom, mounted } = setup(client);
  mounted.panel.querySelector('[data-action="open-register"]').click();
  const form = fillRegistration(mounted.panel, { email: 'same@example.com' });
  await requestCode(mounted.panel);
  form.elements.firstName.value = 'Beatriz';
  form.elements.registrationCode.value = '456789';
  await createAccount(mounted.panel);
  const registration = client.calls.find((entry) => entry[0] === 'mfRegisterAccount')[1];
  assert.equal(registration.email, 'same@example.com');
  assert.equal(client.calls.find((entry) => entry[0] === 'mfRequestRegistrationCode')[1].email, 'same@example.com');
  mounted.destroy(); dom.window.close();
});


test('login com saveProgressConsent false emite estado inicial saveConsent:false e indica andamento local', async () => {
  const client = strictClient({ loginSaveProgressConsent: false });
  const { dom, mounted } = setup(client);
  const events = [];
  dom.window.addEventListener('euplus:access-mode-changed', (event) => events.push(event.detail));
  mounted.panel.querySelector('[data-action="open-login"]').click();
  const form = mounted.panel.querySelector('[data-login]'); form.elements.email.value = 'local@example.com';
  await submit(form, dom); form.elements.code.value = '123456'; await submit(form, dom);
  assert.equal(events.at(-1).saveConsent, false);
  assert.match(mounted.panel.querySelector('[data-account-label]').textContent, /somente neste navegador|não autorizado/i);
  mounted.destroy(); dom.window.close();
});

test('callback de login atrasado após logout ou troca de conta não ativa identidade antiga', async () => {
  let resolveFirst;
  const first = new Promise((resolve) => { resolveFirst = resolve; });
  const client = strictClient();
  client.confirmEmailCode = (email, code) => {
    client.calls.push(['mfConfirmEmailCode', { email, code }]);
    return email === 'old@example.com' ? first : Promise.resolve({ signedIn: true, sessionToken: 'session-' + email, state: { email, emailVerified: true, saveProgressConsent: false, newsConsent: false } });
  };
  const { dom, mounted } = setup(client);
  const form = mounted.panel.querySelector('[data-login]');
  mounted.panel.querySelector('[data-action="open-login"]').click();
  form.elements.email.value = 'old@example.com'; await submit(form, dom); form.elements.code.value = '111111'; await submit(form, dom);
  mounted.panel.querySelector('[data-action="logout"]').click();
  mounted.panel.querySelector('[data-action="open-login"]').click();
  const current = mounted.panel.querySelector('[data-login]'); current.elements.email.value = 'new@example.com'; await submit(current, dom); current.elements.code.value = '222222'; await submit(current, dom);
  resolveFirst({ signedIn: true, sessionToken: 'session-old@example.com', state: { email: 'old@example.com', emailVerified: true, saveProgressConsent: true, newsConsent: false } });
  await tick(); await tick();
  assert.equal(mounted.panel.querySelector('[data-account-label]').textContent.includes('somente neste navegador'), true);
  assert.equal(client.calls.some((entry) => entry[0] === 'mfConfirmEmailCode' && entry[1].email === 'new@example.com'), true);
  mounted.destroy(); dom.window.close();
});

test('login exige novo OTP quando o endereço exato é alterado', async () => {
  const client = strictClient(); const { dom, mounted } = setup(client);
  mounted.panel.querySelector('[data-action="open-login"]').click();
  const form = mounted.panel.querySelector('[data-login]'); form.elements.email.value = 'a@example.com';
  await submit(form, dom); form.elements.email.value = 'b@example.com'; form.elements.email.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  form.elements.code.value = '123456'; await submit(form, dom);
  assert.equal(client.calls.some((entry) => entry[0] === 'mfConfirmEmailCode'), false);
  assert.match(mounted.panel.querySelector('[data-status]').textContent, /novo código|e-mail corrente/i);
  mounted.destroy(); dom.window.close();
});
