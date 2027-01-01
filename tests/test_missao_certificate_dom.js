const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const COURSE = { course_id: 'curso-teste', title: 'Curso teste', summary: 'Resumo', objective: 'Objetivo', estimated_workload_hours: 9, modules: Array.from({ length: 7 }, (_, i) => ({ number: i + 1, title: `M${i + 1}`, outcome: 'Resultado', lesson: 'Aula', activity: 'Atividade', book_prompt: 'Registro', quiz: { question: 'Q', options: ['A'], answer_index: 0 } })), final_assessment: { title: 'Avaliação', challenge: 'Desafio', deliverable: 'Entrega', rubric: ['Critério 1', 'Critério 2', 'Critério 3'] } };
const tick = () => new Promise((resolve) => setImmediate(resolve));
const ATTEMPT = 'b'.repeat(64);
const DISPLAY_TOKEN = 'd'.repeat(64);
const ISSUE = { issued: true, replayed: false, verificationCode: 'TESTE-EU-123', issuedAt: '2099-01-01T00:00:00Z', printedName: 'Pessoa Exemplo', displayRevocationToken: DISPLAY_TOKEN, operationalLink: 'https://private.example/operations' };

function makeClient(overrides = {}) {
  const calls = [];
  const client = {
    hasSession: () => overrides.hasSession !== false,
    getFinalAssessment: async (...args) => { calls.push(['getFinalAssessment', ...args]); return overrides.content || { available: true, mode: 'legacy_written', challenge: 'Desafio oficial', deliverable: 'Entrega oficial', rubric: ['Critério 1', 'Critério 2', 'Critério 3'], minTextChars: 150, minJustificationChars: 80 }; },
    startFinalAssessment: async (...args) => { calls.push(['startFinalAssessment', ...args]); return overrides.start || { started: true, attemptToken: ATTEMPT, expiresAt: '2099-01-01T00:00:00Z', mode: 'legacy_written', minTextChars: 150, minJustificationChars: 80 }; },
    submitFinalAssessment: async (...args) => { calls.push(['submitFinalAssessment', ...args]); return overrides.submit || { submitted: true, replayed: false, score: 85, passed: true, feedback: 'Aprovada.', status: { submitted: true, complete: true, passed: true, score: 85 } }; },
    setCertificateConsent: async (...args) => { calls.push(['setCertificateConsent', ...args]); return overrides.consent || { saved: true, certificateConsent: args[0] === true, certificateIssueConsent: args[0] === true }; },
    setCertificateDisplayConsent: async (...args) => { calls.push(['setCertificateDisplayConsent', ...args]); return overrides.display || { saved: true, certificateDisplayConsent: args[0], revocationTokens: args[0] ? [DISPLAY_TOKEN] : [] }; },
    getCourseCertificationStatus: async (...args) => { calls.push(['getCourseCertificationStatus', ...args]); return overrides.status || { courseId: args[0], eligible: true, certificateConsent: true, finalAssessment: { submitted: true, complete: true, passed: true, score: 85 } }; },
    issueCourseCertificate: async (...args) => { calls.push(['issueCourseCertificate', ...args]); return overrides.issue || ISSUE; },
  };
  return { client, calls };
}

async function setup({ gate = true, client, availability } = {}) {
  const dom = new JSDOM('<!doctype html><div id="app"></div><div id="save-status"></div><button id="export-backup"></button><button id="clear-data"></button>', { url: 'https://example.test/#prova/curso-teste', runScripts: 'outside-only' });
  const win = dom.window;
  win.HTMLElement.prototype.scrollIntoView = () => {};
  win.scrollTo = () => {};
  win.EUPlusProgress = {
    MIN_BOOK_CHARS: 80, MIN_ASSESSMENT_CHARS: 150, ASSESSMENT_JUSTIFICATION_MIN_CHARS: 80, ASSESSMENT_PASS_PERCENT: 70,
    hasMinimumText: (value, min) => String(value || '').trim().length >= min,
    courseProgress: () => ({ modules: 0, total: 7, books: 0, assessment: false, complete: false }),
    isValidOptionOrder: () => false, shuffleOptionOrder: () => [0],
  };
  win.EUPlusCertificateClient = client;
  win.EUPlusFinalAvailabilityClient = { getFinalAvailabilityReadOnly: async () => {
    if (availability instanceof Error) throw availability;
    return availability || { available: gate };
  } };
  const manifest = Array.from({ length: 10 }, (_, index) => ({ ...COURSE, course_id: index === 0 ? COURSE.course_id : `curso-${index + 1}`, module_files: Array.from({ length: 7 }, (_, module) => `fixture-${index + 1}-${module + 1}.json`) }));
  win.fetch = async (url) => ({ ok: true, json: async () => String(url).includes('cursos.json') ? manifest : COURSE.modules[Number(String(url).match(/-(\d+)\.json$/)?.[1] || 1) - 1] });
  let source = APP;
  if (!gate) source = source.replace('const CERTIFICATE_BACKEND_AVAILABLE = true;', 'const CERTIFICATE_BACKEND_AVAILABLE = false;');
  win.eval(source);
  await tick(); await tick();
  return { dom, win };
}

function fillAssessment(win) {
  win.document.querySelector(`#assessment-curso-teste`).value = 'x'.repeat(160);
  win.document.querySelector(`#assessment-justification-curso-teste`).value = 'y'.repeat(90);
  win.document.querySelectorAll('.rubric input').forEach((input) => { input.checked = true; });
}

function fillOfficial(win) {
  win.document.querySelector('#official-assessment-curso-teste').value = 'x'.repeat(160);
  win.document.querySelector('#official-assessment-justification-curso-teste').value = 'y'.repeat(90);
  win.document.querySelector('#official-assessment-curso-teste').dispatchEvent(new win.Event('input', { bubbles: true }));
  win.document.querySelector('#official-assessment-justification-curso-teste').dispatchEvent(new win.Event('input', { bubbles: true }));
}

async function enterCertificate(win) {
  win.location.hash = '#certificado/curso-teste';
  win.dispatchEvent(new win.HashChangeEvent('hashchange'));
  await tick(); await tick();
}

test('avaliação oficial exige sessão e conteúdo do servidor, sem usar autoavaliação como prova', async () => {
  const { client, calls } = makeClient();
  const { dom, win } = await setup({ client });
  fillAssessment(win);
  win.document.querySelector('.official-assessment button').click();
  await tick();
  assert.equal(calls[0][0], 'getFinalAssessment');
  assert.match(win.document.querySelector('.official-assessment [role="status"]').textContent, /Conteúdo oficial carregado/);
  dom.window.close();
});

test('start/submit aceitam formato legacy_written V23 e enviam rubricSelections booleano', async () => {
  const { client, calls } = makeClient();
  const { dom, win } = await setup({ gate: true, client });
  const buttons = win.document.querySelectorAll('.official-assessment button');
  buttons[0].click(); await tick();
  assert.equal(calls[0][0], 'getFinalAssessment');
  fillOfficial(win);
  win.document.querySelectorAll('.official-assessment input[data-official-rubric]').forEach((input) => { input.checked = true; });
  buttons[1].click(); await tick();
  assert.equal(calls[1][0], 'startFinalAssessment');
  assert.equal(win.document.querySelector('.official-assessment').getAttribute('data-attempt-token'), null);
  buttons[2].click(); await tick();
  assert.equal(calls[2][0], 'submitFinalAssessment');
  assert.equal(calls[2][2], ATTEMPT);
  assert.deepEqual(Array.from(calls[2][3].rubricSelections), [true, true, true]);
  assert.equal(calls[2][3].text.length, 160);
  assert.equal(calls[2][3].justification.length, 90);
  assert.equal(win.document.documentElement.outerHTML.includes(ATTEMPT), false);
  assert.match(win.document.querySelector('.official-assessment [role="status"]').textContent, /submetida pelo servidor.*Aprovada/);
  dom.window.close();
});

test('botão oficial permanece desabilitado até tentativa, campos mínimos e rubrica preenchidos', async () => {
  const { client, calls } = makeClient();
  const { dom, win } = await setup({ gate: true, client });
  const buttons = win.document.querySelectorAll('.official-assessment button');
  buttons[0].click(); await tick();
  assert.equal(buttons[2].disabled, true);
  buttons[1].click(); await tick();
  assert.equal(buttons[2].disabled, true);
  fillOfficial(win);
  win.document.querySelectorAll('.official-assessment input[data-official-rubric]').forEach((input) => { input.checked = true; input.dispatchEvent(new win.Event('change', { bubbles: true })); });
  assert.equal(buttons[2].disabled, false, 'campos oficiais válidos e tentativa iniciada liberam o envio');
  win.document.querySelector(`#official-assessment-curso-teste`).value = 'curto';
  win.document.querySelector(`#official-assessment-curso-teste`).dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(buttons[2].disabled, true, 'reduzir a entrega desabilita novamente');
  assert.equal(calls.some((call) => call[0] === 'submitFinalAssessment'), false);
  dom.window.close();
});

test('autoavaliação local não permite concluir vazia e revalida ao editar', async () => {
  const { client } = makeClient();
  const { dom, win } = await setup({ client });
  const finish = win.document.querySelector('.assessment-card > button.button-primary');
  assert.equal(finish.disabled, true);
  fillAssessment(win);
  win.document.querySelector(`#assessment-curso-teste`).dispatchEvent(new win.Event('input', { bubbles: true }));
  win.document.querySelector(`#assessment-justification-curso-teste`).dispatchEvent(new win.Event('input', { bubbles: true }));
  win.document.querySelectorAll('.assessment-card > .rubric input').forEach((input) => input.dispatchEvent(new win.Event('change', { bubbles: true })));
  assert.equal(finish.disabled, false);
  win.document.querySelector(`#assessment-justification-curso-teste`).value = '';
  win.document.querySelector(`#assessment-justification-curso-teste`).dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(finish.disabled, true);
  dom.window.close();
});

test('rubrica oficial criteria_scaled envia notas 0–10 e aceita reprovação confirmada', async () => {
  const { client, calls } = makeClient({
    content: { available: true, mode: 'legacy_written', challenge: 'Desafio oficial', deliverable: 'Entrega oficial', rubric: ['C1', 'C2', 'C3'], minTextChars: 150, minJustificationChars: 80, rubricScoring: { mode: 'criteria_scaled', criterionCount: 3, minScore: 0, maxScorePerCriterion: 10, step: 1 } },
    submit: { submitted: true, replayed: false, score: 0, passed: false, feedback: 'Não aprovada.' }
  });
  const { dom, win } = await setup({ gate: true, client });
  const buttons = win.document.querySelectorAll('.official-assessment button');
  buttons[0].click(); await tick();
  fillOfficial(win);
  buttons[1].click(); await tick();
  const scores = win.document.querySelectorAll('.official-assessment select[data-official-rubric]');
  [0, 10, 5].forEach((value, index) => { scores[index].value = String(value); scores[index].dispatchEvent(new win.Event('change', { bubbles: true })); });
  assert.equal(buttons[2].disabled, false);
  buttons[2].click(); await tick();
  const submission = calls.find((call) => call[0] === 'submitFinalAssessment');
  assert.deepEqual(Array.from(submission[3].rubricScores), [0, 10, 5]);
  assert.match(win.document.querySelector('.official-assessment [role="status"]').textContent, /Não aprovada/);
  dom.window.close();
});

test('score oficial acima de 100 não é apresentado como aprovação', async () => {
  const { client, calls } = makeClient({ submit: { submitted: true, replayed: false, score: 101, passed: true } });
  const { dom, win } = await setup({ gate: true, client });
  const buttons = win.document.querySelectorAll('.official-assessment button');
  buttons[0].click(); await tick();
  fillOfficial(win);
  buttons[1].click(); await tick();
  win.document.querySelectorAll('.official-assessment input[data-official-rubric]').forEach((input) => { input.checked = true; input.dispatchEvent(new win.Event('change', { bubbles: true })); });
  buttons[2].click(); await tick();
  assert.equal(calls.some((call) => call[0] === 'submitFinalAssessment'), true);
  assert.doesNotMatch(win.document.querySelector('.official-assessment [role="status"]').textContent, /aprovada pelo servidor/i);
  dom.window.close();
});

test('start de modo não comprovado não libera envio', async () => {
  const { client, calls } = makeClient({ start: { started: true, attemptToken: ATTEMPT, mode: 'official', minTextChars: 150, minJustificationChars: 80 } });
  const { dom, win } = await setup({ gate: true, client });
  const buttons = win.document.querySelectorAll('.official-assessment button');
  buttons[0].click(); await tick();
  buttons[1].click(); await tick(); await tick();
  assert.equal(buttons[2].hidden, true);
  assert.equal(calls.some((call) => call[0] === 'submitFinalAssessment'), false);
  dom.window.close();
});

test('status incompatível e aprovação local não habilitam emissão; display continua opcional', async () => {
  const { client, calls } = makeClient({ status: { courseId: 'outro', eligible: true, certificateConsent: true, finalAssessment: { submitted: true, complete: true, passed: true, score: 90 } } });
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  const display = win.document.querySelector('#certificate-public-consent-curso-teste');
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
  consent.checked = true; consent.dispatchEvent(new win.Event('change', { bubbles: true })); await tick();
  assert.equal(calls.some((call) => call[0] === 'setCertificateDisplayConsent'), false);
  display.checked = true; display.dispatchEvent(new win.Event('change', { bubbles: true })); await tick();
  assert.equal(calls.some((call) => call[0] === 'setCertificateDisplayConsent'), true);
  win.document.querySelector('.certificate-wrap button.button-primary').click(); await tick(); await tick();
  assert.equal(calls.some((call) => call[0] === 'getCourseCertificationStatus'), true);
  assert.equal(calls.some((call) => call[0] === 'issueCourseCertificate'), false);
  assert.equal(win.document.body.textContent.includes(DISPLAY_TOKEN), false);
  dom.window.close();
});

test('sem submitted=true no status remoto não emite; sem consentimento público pode emitir', async () => {
  const { client, calls } = makeClient({ status: { courseId: 'curso-teste', eligible: true, certificateConsent: true, finalAssessment: { complete: true, passed: true, score: 90 } } });
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
  consent.checked = true; consent.dispatchEvent(new win.Event('change', { bubbles: true })); await tick();
  win.document.querySelector('.certificate-wrap button.button-primary').click(); await tick(); await tick();
  assert.equal(calls.some((call) => call[0] === 'issueCourseCertificate'), false);
  assert.equal(calls.some((call) => call[0] === 'setCertificateDisplayConsent' && call[1] === true), false);
  dom.window.close();
});

test('resposta V23 entrega credencial privada fora do documento e não expõe link operacional', async () => {
  const { client, calls } = makeClient();
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
  consent.checked = true; consent.dispatchEvent(new win.Event('change', { bubbles: true })); await tick();
  win.document.querySelector('.certificate-wrap button.button-primary').click(); await tick(); await tick(); await tick();
  assert.equal(calls.some((call) => call[0] === 'issueCourseCertificate'), true);
  assert.match(win.document.body.textContent, /TESTE-EU-123/);
  assert.equal(win.document.querySelector('.private-credential-panel').textContent.includes(DISPLAY_TOKEN), true);
  assert.equal(win.document.querySelector('.certificate-paper').textContent.includes(DISPLAY_TOKEN), false);
  assert.equal(win.document.documentElement.outerHTML.includes('private.example'), false);
  dom.window.close();
});

test('certificado renderizado oferece consulta pública clicável sem alterar escopos de consentimento', async () => {
  const { client, calls } = makeClient();
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  const display = win.document.querySelector('#certificate-public-consent-curso-teste');
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
  consent.checked = true;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick();
  win.document.querySelector('.certificate-wrap button.button-primary').click();
  await tick(); await tick(); await tick();
  const verificationLink = win.document.querySelector('.certificate-paper .certificate-verification a');
  assert.ok(verificationLink);
  assert.equal(verificationLink.href, 'https://trilhas.eumaisempresa.com.br/missao/validar-certificado.html');
  assert.equal(verificationLink.textContent, 'validar certificado');
  assert.equal(display.checked, false, 'o link público não altera o consentimento público opcional');
  assert.equal(calls.some((call) => call[0] === 'setCertificateDisplayConsent' && call[1] === true), false);
  assert.match(win.document.querySelector('.certificate-paper').textContent, /Certificado emitido nos termos do art\. 42 da Lei nº 9\.394\/1996 \(LDB\)/);
  dom.window.close();
});

test('emissão privada aceita resposta sem token de display com a escolha pública desmarcada', async () => {
  const privateIssue = { issued: true, replayed: false, verificationCode: 'PRIVATE-EU-123', issuedAt: '2099-01-01T00:00:00Z', printedName: 'Pessoa Exemplo' };
  const { client, calls } = makeClient({ issue: privateIssue });
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  const display = win.document.querySelector('#certificate-public-consent-curso-teste');
  consent.checked = true; consent.dispatchEvent(new win.Event('change', { bubbles: true })); await tick();
  win.document.querySelector('.certificate-wrap button.button-primary').click(); await tick(); await tick(); await tick();
  assert.equal(display.checked, false);
  assert.equal(calls.some((call) => call[0] === 'setCertificateDisplayConsent' && call[1] === true), false);
  assert.match(win.document.body.textContent, /PRIVATE-EU-123/);
  dom.window.close();
});

test('status acima de 100 e emissão com token/data inválidos ficam bloqueados', async () => {
  const invalidStatus = { courseId: 'curso-teste', eligible: true, certificateConsent: true, finalAssessment: { submitted: true, complete: true, passed: true, score: 101 } };
  const { client, calls } = makeClient({ status: invalidStatus });
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  consent.checked = true; consent.dispatchEvent(new win.Event('change', { bubbles: true })); await tick();
  win.document.querySelector('.certificate-wrap button.button-primary').click(); await tick(); await tick();
  assert.equal(calls.some((call) => call[0] === 'issueCourseCertificate'), false);
  dom.window.close();

  for (const issue of [
    { ...ISSUE, verificationCode: 'BAD-TOKEN', displayRevocationToken: 'bad-token' },
    { ...ISSUE, verificationCode: 'BAD-DATE', issuedAt: 'data-inválida' }
  ]) {
    const fixture = makeClient({ issue });
    const invalidDom = await setup({ gate: true, client: fixture.client });
    await enterCertificate(invalidDom.win);
    invalidDom.win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
    const issueConsent = invalidDom.win.document.querySelector('#certificate-consent-curso-teste');
    issueConsent.checked = true; issueConsent.dispatchEvent(new invalidDom.win.Event('change', { bubbles: true })); await tick();
    invalidDom.win.document.querySelector('.certificate-wrap button.button-primary').click(); await tick(); await tick();
    assert.equal(invalidDom.win.document.querySelector('.certificate-paper').textContent, '');
    invalidDom.dom.window.close();
  }
});

test('revogar aceite remoto remove documento privado e bloqueia impressão, sem mudar display', async () => {
  const { client, calls } = makeClient();
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
  consent.checked = true; consent.dispatchEvent(new win.Event('change', { bubbles: true })); await tick();
  win.document.querySelector('.certificate-wrap button.button-primary').click(); await tick(); await tick(); await tick();
  consent.checked = false; consent.dispatchEvent(new win.Event('change', { bubbles: true })); await tick();
  assert.equal(calls.some((call) => call[0] === 'setCertificateConsent' && call[1] === false), true);
  assert.equal(win.document.querySelector('.certificate-paper').textContent, '');
  assert.equal(win.document.querySelector('.certificate-paper').classList.contains('hidden'), true);
  dom.window.close();
});


test('fixture de serviço desligado oculta controles de certificado e mantém acesso aberto', async () => {
  const { client } = makeClient();
  const { dom, win } = await setup({ gate: false, client });
  await enterCertificate(win);
  const form = win.document.querySelector('.certificate-wrap form, .certificate-wrap > .panel.no-print:not(.private-credential-panel)');
  assert.equal(form.hidden, true);
  assert.equal(win.document.querySelector('#certificate-name-curso-teste'), null);
  assert.match(APP, /serviço de certificado está indisponível/i);
  dom.window.close();
});

test('Book informa que é opcional e cards de curso têm interação de teclado', async () => {
  const { client } = makeClient();
  const { dom, win } = await setup({ client });
  win.location.hash = '#book/curso-teste';
  win.dispatchEvent(new win.HashChangeEvent('hashchange'));
  await tick(); await tick();
  assert.match(win.document.querySelector('.page-heading').textContent, /opcional/i);
  win.location.hash = '#trilha';
  win.dispatchEvent(new win.HashChangeEvent('hashchange'));
  await tick();
  const card = win.document.querySelector('.course-card[role="link"]');
  assert.ok(card);
  assert.equal(card.tabIndex, 0);
  card.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(win.location.hash, '#curso/curso-teste');
  dom.window.close();
});

test('nome de uma só palavra é rejeitado quando o serviço está ativo', async () => {
  const { client, calls } = makeClient();
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  const input = win.document.querySelector('#certificate-name-curso-teste');
  input.value = 'Bruno';
  consent.checked = true;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick();
  win.document.querySelector('.certificate-wrap button.button-primary').click();
  await tick();
  assert.equal(calls.some((call) => call[0] === 'issueCourseCertificate'), false);
  assert.match(win.document.querySelector('.certificate-wrap').textContent, /nome completo/i);
  dom.window.close();
});

test('botão de emissão permanece desabilitado sem nome completo ou aceite persistido', async () => {
  const { client, calls } = makeClient();
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const input = win.document.querySelector('#certificate-name-curso-teste');
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  const show = win.document.querySelector('.certificate-wrap button.button-primary');
  assert.equal(show.disabled, true);
  consent.checked = true;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick();
  assert.equal(show.disabled, true, 'aceite persistido não libera emissão com nome vazio');
  assert.equal(calls.some((call) => call[0] === 'issueCourseCertificate'), false);
  input.value = 'Pessoa Exemplo';
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(consent.checked, false, 'alterar o nome exige novo aceite explícito');
  assert.equal(show.disabled, true);
  consent.checked = true;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick();
  assert.equal(show.disabled, false, 'consentimento persistido renova a elegibilidade oficial remota e libera o pedido');
  dom.window.close();
});

test('credencial entregue fica no painel privado, pode revogar sem sessão e não entra no progresso', async () => {
  const { client } = makeClient({ hasSession: false });
  const { dom, win } = await setup({ client });
  const calls = [];
  win.EUPlusCertificateRevocationClient = { revokeCertificateDisplayByToken: async (token) => { calls.push(token); return { revoked: true }; } };
  await enterCertificate(win);
  const input = win.document.querySelector('#revocation-credential-input');
  input.value = DISPLAY_TOKEN;
  win.document.querySelector('.private-credential-panel button').click();
  await tick();
  assert.deepEqual(calls, [DISPLAY_TOKEN]);
  assert.match(win.document.querySelector('.private-credential-panel [role="status"]').textContent, /revogada/i);
  assert.equal(input.value, '');
  assert.equal(JSON.stringify(win.EUPlusFrontStagingBridge.getLearningState()).includes(DISPLAY_TOKEN), false);
  dom.window.close();
});

test('resposta tardia de emissão não atravessa logout/troca de identidade', async () => {
  let resolveIssue;
  const delayedIssue = new Promise((resolve) => { resolveIssue = resolve; });
  const { client, calls } = makeClient({ issue: delayedIssue });
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  win.dispatchEvent(new win.CustomEvent('euplus:access-mode-changed', {
    detail: { mode: 'account', frontId: 'missao', identityKey: 'A' }
  }));
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  consent.checked = true;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick();
  win.document.querySelector('.certificate-wrap button.button-primary').click();
  await tick(); await tick();
  assert.equal(calls.some((call) => call[0] === 'issueCourseCertificate'), true);

  win.dispatchEvent(new win.CustomEvent('euplus:access-mode-changed', {
    detail: { mode: 'account', frontId: 'missao', identityKey: 'B' }
  }));
  resolveIssue(ISSUE);
  await tick(); await tick();
  assert.equal(win.document.body.textContent.includes(DISPLAY_TOKEN), false);
  assert.equal(win.document.querySelector('.certificate-paper').textContent, '');
  assert.equal(win.document.querySelector('.private-credential-reveal').textContent.includes(DISPLAY_TOKEN), false);

  const input = win.document.querySelector('#revocation-credential-input');
  const revoked = [];
  win.EUPlusCertificateRevocationClient = { revokeCertificateDisplayByToken: async (token) => { revoked.push(token); return { revoked: true }; } };
  input.value = DISPLAY_TOKEN;
  win.document.querySelector('.private-credential-panel button').click();
  await tick();
  assert.deepEqual(revoked, [DISPLAY_TOKEN], 'credencial guardada continua utilizável manualmente após a troca');
  dom.window.close();
});


test('gate remoto de disponibilidade bloqueia conteúdo e início quando indisponível', async () => {
  const { client, calls } = makeClient();
  const { dom, win } = await setup({ gate: false, client });
  const official = win.document.querySelector('.official-assessment');
  const buttons = official.querySelectorAll('button');
  assert.equal(buttons[0].disabled, true);
  assert.equal(buttons[1].disabled, true);
  buttons[0].click();
  await tick();
  assert.equal(calls.length, 0);
  assert.match(win.document.body.textContent, /não está disponível/i);
  dom.window.close();
});

test('falha transiente de disponibilidade mantém carregar conteúdo desabilitado e não chama backend oficial', async () => {
  const { client, calls } = makeClient();
  const { dom, win } = await setup({ client, availability: Error('backend temporariamente indisponível') });
  const official = win.document.querySelector('.official-assessment');
  const buttons = official.querySelectorAll('button');
  assert.equal(buttons[0].disabled, true);
  assert.equal(buttons[1].disabled, true);
  assert.match(win.document.querySelector('.page-heading [role="status"]').textContent, /Não foi possível confirmar a disponibilidade/i);
  buttons[0].click();
  await tick();
  assert.equal(calls.length, 0);
  dom.window.close();
});
test('troca do e-mail invalida a solicitação OTP anterior e exige novo pedido', async () => {
  const calls = [];
  const client = {
    isEnabled: true,
    requestRegistrationCode: async (email) => { calls.push(['request', email]); return { sent: true }; },
    registerAccount: async (...args) => { calls.push(['register', ...args]); return { accountId: args[0], state: { email: args[0] } }; }
  };
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test/' });
  const ui = require('../integrada/euplus-sync-ui.js');
  const mounted = ui.mount({ root: dom.window.document.querySelector('#root'), client, frontId: 'missao', eventTarget: dom.window });
  const panel = mounted.panel;
  panel.querySelector('[data-action="open-register"]').click();
  const form = panel.querySelector('[data-register]');
  for (const [name, value] of [['firstName', 'Ana'], ['currentRole', 'Analista'], ['desiredRole', 'Gestora'], ['email', 'a@example.com']]) form.elements[name].value = value;
  form.querySelector('[data-action="request-registration-code"]').click();
  await tick();
  assert.equal(form.querySelector('[data-action="create-account"]').disabled, false);
  form.elements.email.value = 'b@example.com';
  form.elements.email.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(form.querySelector('[data-action="create-account"]').disabled, true);
  form.elements.registrationCode.value = '123456';
  form.querySelector('[data-action="create-account"]').click();
  await tick();
  assert.equal(calls.filter((call) => call[0] === 'register').length, 0);
  assert.match(panel.querySelector('[data-status]').textContent, /e-mail corrente|novo código/i);
  assert.deepEqual(calls, [['request', 'a@example.com']]);
  mounted.destroy(); dom.window.close();
});

test('consentimento de emissão expõe o link central de termos e privacidade', async () => {
  const { client } = makeClient();
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const link = win.document.querySelector('#certificate-consent-curso-teste ~ span a');
  assert.ok(link);
  assert.equal(link.href, 'https://ails.eumaisempresa.com.br/privacidade/');
  dom.window.close();
});


test('conta nova com certificateConsent falso renova elegibilidade após consentimento e habilita somente com confirmação remota', async () => {
  let consentPersisted = false;
  const { client, calls } = makeClient();
  client.setCertificateConsent = async (value) => {
    calls.push(['setCertificateConsent', value]);
    consentPersisted = value === true;
    return { saved: true, certificateConsent: value, certificateIssueConsent: value };
  };
  client.getCourseCertificationStatus = async (courseId) => {
    calls.push(['getCourseCertificationStatus', courseId]);
    return { courseId, eligible: consentPersisted, certificateConsent: consentPersisted,
      finalAssessment: { submitted: true, complete: true, passed: true, score: 85 } };
  };
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const input = win.document.querySelector('#certificate-name-curso-teste');
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  const show = win.document.querySelector('.certificate-wrap button.button-primary');
  input.value = 'Pessoa Exemplo';
  assert.equal(show.disabled, true, 'estado inicial sem consentimento remoto deve permanecer bloqueado');
  consent.checked = true;
  consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick(); await tick();
  assert.equal(calls.filter((call) => call[0] === 'getCourseCertificationStatus').length >= 2, true);
  assert.equal(show.disabled, false, 'o novo status oficial confirmado após o consentimento deve liberar');
  show.click();
  await tick(); await tick();
  assert.equal(calls.some((call) => call[0] === 'issueCourseCertificate'), true);
  dom.window.close();
});

test('consentimento local não habilita emissão quando RPC de elegibilidade não confirma', async () => {
  const { client, calls } = makeClient({ status: { courseId: 'curso-teste', eligible: false, certificateConsent: true,
    finalAssessment: { submitted: true, complete: true, passed: true, score: 90 } } });
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
  const consent = win.document.querySelector('#certificate-consent-curso-teste');
  consent.checked = true; consent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick(); await tick();
  assert.equal(win.document.querySelector('.certificate-wrap button.button-primary').disabled, true);
  assert.equal(calls.some((call) => call[0] === 'issueCourseCertificate'), false);
  dom.window.close();
});

test('gravação de aceite bloqueia consentimento público e emissão até a resposta do servidor', async () => {
  let resolveConsent;
  const pendingConsent = new Promise((resolve) => { resolveConsent = resolve; });
  const { client, calls } = makeClient();
  client.setCertificateConsent = async (value) => { calls.push(['setCertificateConsent', value]); return pendingConsent; };
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const issueConsent = win.document.querySelector('#certificate-consent-curso-teste');
  const displayConsent = win.document.querySelector('#certificate-public-consent-curso-teste');
  const show = win.document.querySelector('.certificate-wrap button.button-primary');
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';

  issueConsent.checked = true;
  issueConsent.dispatchEvent(new win.Event('change', { bubbles: true }));
  assert.equal(issueConsent.disabled, true);
  assert.equal(displayConsent.disabled, true);
  assert.equal(show.disabled, true);
  displayConsent.checked = true;
  displayConsent.dispatchEvent(new win.Event('change', { bubbles: true }));
  show.click();
  assert.deepEqual(calls.filter((call) => ['setCertificateConsent', 'setCertificateDisplayConsent', 'issueCourseCertificate'].includes(call[0])), [['setCertificateConsent', true]]);
  assert.equal(displayConsent.checked, false, 'uma alteração tentada durante a trava não vira consentimento local');

  resolveConsent({ saved: true, certificateConsent: true, certificateIssueConsent: true });
  await tick(); await tick();
  assert.equal(issueConsent.checked, true);
  assert.equal(issueConsent.disabled, false);
  assert.equal(displayConsent.disabled, false);
  assert.equal(show.disabled, false, 'a elegibilidade só libera depois da confirmação remota do aceite');
  displayConsent.checked = true;
  displayConsent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick();
  assert.equal(calls.filter((call) => call[0] === 'setCertificateDisplayConsent').length, 1);
  dom.window.close();
});

test('emissão em andamento bloqueia revogação concorrente de emissão e exibição pública', async () => {
  let resolveIssue;
  const pendingIssue = new Promise((resolve) => { resolveIssue = resolve; });
  const { client, calls } = makeClient();
  client.issueCourseCertificate = async (...args) => { calls.push(['issueCourseCertificate', ...args]); return pendingIssue; };
  const { dom, win } = await setup({ gate: true, client });
  await enterCertificate(win);
  const issueConsent = win.document.querySelector('#certificate-consent-curso-teste');
  const displayConsent = win.document.querySelector('#certificate-public-consent-curso-teste');
  const show = win.document.querySelector('.certificate-wrap button.button-primary');
  win.document.querySelector('#certificate-name-curso-teste').value = 'Pessoa Exemplo';
  issueConsent.checked = true;
  issueConsent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick(); await tick();
  displayConsent.checked = true;
  displayConsent.dispatchEvent(new win.Event('change', { bubbles: true }));
  await tick();

  show.click();
  await tick(); await tick();
  assert.equal(calls.some((call) => call[0] === 'issueCourseCertificate'), true);
  assert.equal(issueConsent.disabled, true);
  assert.equal(displayConsent.disabled, true);
  assert.equal(show.disabled, true);
  issueConsent.checked = false;
  issueConsent.dispatchEvent(new win.Event('change', { bubbles: true }));
  displayConsent.checked = false;
  displayConsent.dispatchEvent(new win.Event('change', { bubbles: true }));
  assert.equal(issueConsent.checked, true, 'revogação em disputa não contradiz o aceite em processamento');
  assert.equal(displayConsent.checked, true, 'revogação pública em disputa não altera a autorização confirmada');
  assert.equal(calls.some((call) => call[0] === 'setCertificateConsent' && call[1] === false), false);
  assert.equal(calls.some((call) => call[0] === 'setCertificateDisplayConsent' && call[1] === false), false);

  resolveIssue(ISSUE);
  await tick(); await tick();
  assert.equal(issueConsent.disabled, false);
  assert.equal(displayConsent.disabled, false);
  assert.match(win.document.querySelector('.certificate-paper').textContent, /TESTE-EU-123/);
  dom.window.close();
});

test('resposta pendente de elegibilidade é ignorada após logout e troca de conta', async () => {
  let resolveA;
  const pendingA = new Promise((resolve) => { resolveA = resolve; });
  const { client, calls } = makeClient();
  let statusCalls = 0;
  const currentStatus = { courseId: 'curso-teste', eligible: true, certificateConsent: true, finalAssessment: { submitted: true, complete: true, passed: true, score: 85 } };
  client.getCourseCertificationStatus = async (courseId) => {
    calls.push(['getCourseCertificationStatus', courseId]);
    statusCalls += 1;
    return statusCalls === 1 ? pendingA : { ...currentStatus };
  };
  const { dom, win } = await setup({ gate: true, client });
  win.dispatchEvent(new win.CustomEvent('euplus:access-mode-changed', {
    detail: { mode: 'account', identityKey: 'conta-a', frontId: 'missao' }
  }));
  await tick();
  await enterCertificate(win);
  assert.ok(statusCalls >= 1, 'a consulta A deve permanecer pendente');

  win.dispatchEvent(new win.CustomEvent('euplus:access-mode-changed', {
    detail: { mode: 'temporary', frontId: 'missao' }
  }));
  win.dispatchEvent(new win.CustomEvent('euplus:access-mode-changed', {
    detail: { mode: 'account', identityKey: 'conta-b', frontId: 'missao' }
  }));
  await tick(); await tick();
  const statusBefore = win.document.querySelector('.certificate-wrap [role="status"]').textContent;
  const showBefore = win.document.querySelector('.certificate-wrap button.button-primary').disabled;
  const consentBefore = win.document.querySelector('#certificate-consent-curso-teste').checked;

  resolveA(currentStatus);
  await tick(); await tick();
  assert.equal(win.document.querySelector('.certificate-wrap [role="status"]').textContent, statusBefore);
  assert.equal(win.document.querySelector('.certificate-wrap button.button-primary').disabled, showBefore);
  assert.equal(win.document.querySelector('#certificate-consent-curso-teste').checked, consentBefore);
  dom.window.close();
});
