const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const ADAPTER = fs.readFileSync(path.join(ROOT, 'euplus-sync-adapter.js'), 'utf8');
const COURSE = {
  course_id: 'curso-01', title: 'Curso teste', summary: 'Resumo', objective: 'Objetivo',
  modules: Array.from({ length: 7 }, (_, i) => ({ number: i + 1, title: `M${i + 1}`, outcome: 'Resultado', lesson: 'Aula', activity: 'Atividade', book_prompt: 'Registro', quiz: { question: 'Q', options: ['A'], answer_index: 0 } })),
  final_assessment: { title: 'Avaliação', challenge: 'Desafio', deliverable: 'Entrega', rubric: ['Critério 1', 'Critério 2', 'Critério 3'] }
};
const ATTEMPT = 'c'.repeat(64);
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function setup() {
  const dom = new JSDOM('<!doctype html><div id="euplus-sync-root"></div><div id="app"></div><div id="save-status"></div><button id="export-backup"></button><button id="clear-data"></button>', {
    url: 'https://trilhas.eumaisempresa.com.br/missao/#prova/curso-01', runScripts: 'outside-only'
  });
  const win = dom.window;
  win.HTMLElement.prototype.scrollIntoView = () => {};
  win.scrollTo = () => {};
  win.EUPlusMF_STAGING_ENABLED = true;
  win.EUPlusMF_CERTIFICATE_ENABLED = false;
  win.EUPlusMF_SITE_ORIGIN = 'https://trilhas.eumaisempresa.com.br';
  win.EUPlusFinalAvailabilityClient = { getFinalAvailabilityReadOnly: async () => ({ available: true }) };
  win.EUPlusMF_BRIDGE_URL = 'https://script.google.com/macros/s/test/exec';
  win.EUPlusMF_BRIDGE_ORIGIN = 'https://script.google.com';
  const calls = [];
  let sessionToken = '';
  const backendClient = {
    getSessionToken: () => sessionToken,
    revokeCertificateDisplayByToken: async (token) => { calls.push(['revoke', token]); return { revoked: true }; },
    getFinalAssessment: async (...args) => { calls.push(['get', ...args]); return { available: true, mode: 'legacy_written', challenge: 'Desafio oficial', deliverable: 'Entrega oficial', rubric: ['C1', 'C2', 'C3'], minTextChars: 150, minJustificationChars: 80 }; },
    startFinalAssessment: async (...args) => { calls.push(['start', ...args]); return { started: true, attemptToken: ATTEMPT, mode: 'legacy_written', expiresAt: '2099-01-01T00:00:00Z', minTextChars: 150, minJustificationChars: 80 }; },
    submitFinalAssessment: async (...args) => { calls.push(['submit', ...args]); return { submitted: true, replayed: false, score: 85, passed: true }; },
    dispose: () => {}
  };
  win.EUPlusCourseClient = { createClient: () => backendClient };
  win.EUPlusSyncUI = { mount: () => ({ destroy: () => {} }) };
  win.EUPlusFrontStagingBridge = { getMode: () => 'account', getLearningState: () => ({}), replaceLearningState: () => true, getCourses: () => [] };
  win.eval(ADAPTER);
  win.EUPlusAssessmentClientTest = { login: () => { sessionToken = 'synthetic-session'; } };
  win.EUPlusProgress = {
    MIN_BOOK_CHARS: 80, MIN_ASSESSMENT_CHARS: 150, ASSESSMENT_JUSTIFICATION_MIN_CHARS: 80, ASSESSMENT_PASS_PERCENT: 70,
    hasMinimumText: (value, min) => String(value || '').trim().length >= min,
    courseProgress: () => ({ modules: 0, total: 7, books: 0, assessment: false, complete: false }),
    isValidOptionOrder: () => false, shuffleOptionOrder: () => [0]
  };
  const manifest = Array.from({ length: 10 }, (_, index) => ({ ...COURSE, course_id: index === 0 ? COURSE.course_id : `curso-${index + 1}`, module_files: Array.from({ length: 7 }, (__, module) => `fixture-${index + 1}-${module + 1}.json`) }));
  win.fetch = async (url) => ({ ok: true, json: async () => String(url).includes('cursos.json') ? manifest : COURSE.modules[Number(String(url).match(/-(\d+)\.json$/)?.[1] || 1) - 1] });
  win.eval(APP);
  await tick(); await tick();
  return { dom, win, calls, login: () => { sessionToken = 'synthetic-session'; } };
}

function fillOfficial(win) {
  win.document.querySelector('#official-assessment-curso-01').value = 'x'.repeat(160);
  win.document.querySelector('#official-assessment-justification-curso-01').value = 'y'.repeat(90);
  win.document.querySelectorAll('.official-assessment input[data-official-rubric]').forEach((input) => {
    input.checked = true;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  });
  win.document.querySelector('#official-assessment-curso-01').dispatchEvent(new win.Event('input', { bubbles: true }));
  win.document.querySelector('#official-assessment-justification-curso-01').dispatchEvent(new win.Event('input', { bubbles: true }));
}

test('adapter real mantém certificado desligado e executa get/start/submit autenticados no DOM', async () => {
  const { dom, win, calls, login } = await setup();
  const official = win.document.querySelector('.official-assessment');
  const buttons = official.querySelectorAll('button');

  buttons[0].click();
  await tick();
  assert.equal(calls.length, 0, 'get não pode ocorrer sem sessão');
  assert.match(official.querySelector('[role="status"]').textContent, /Faça login|sessão autenticada/i);
  assert.equal(win.EUPlusCertificateClient, undefined, 'gate de certificado permanece desligado');

  login();
  buttons[0].click();
  await tick();
  assert.deepEqual(calls[0], ['get', 'curso-01']);
  assert.match(official.querySelector('[role="status"]').textContent, /Conteúdo oficial carregado/);

  buttons[1].click();
  await tick();
  assert.deepEqual(calls[1], ['start', 'curso-01']);
  fillOfficial(win);
  assert.equal(buttons[2].disabled, false);
  buttons[2].click();
  await tick();
  assert.equal(calls[2][0], 'submit');
  assert.equal(calls[2][1], 'curso-01');
  assert.equal(calls[2][2], ATTEMPT, 'attemptToken é preservado entre start e submit');
  assert.deepEqual(Array.from(calls[2][3].rubricSelections), [true, true, true]);
  assert.match(official.querySelector('[role="status"]').textContent, /submetida pelo servidor.*Aprovada/);
  assert.equal(win.document.documentElement.outerHTML.includes(ATTEMPT), false, 'attemptToken não é exposto no DOM');
  assert.equal(typeof win.EUPlusCertificateRevocationClient.revokeCertificateDisplayByToken, 'function', 'revogação privada permanece disponível com emissão desligada');
  await win.EUPlusCertificateRevocationClient.revokeCertificateDisplayByToken('d'.repeat(64));
  assert.deepEqual(calls[3], ['revoke', 'd'.repeat(64)]);
  dom.window.close();
});
