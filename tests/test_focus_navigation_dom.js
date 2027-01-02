const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const PROGRESS = fs.readFileSync(path.join(ROOT, 'progress.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const SYNC_CSS = fs.readFileSync(path.join(ROOT, 'integrada', 'euplus-sync-ui.css'), 'utf8');
const EMPTY_STATE = () => ({ modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} });
const tick = () => new Promise((resolve) => setImmediate(resolve));

function curriculumFixture() {
  const modules = Array.from({ length: 7 }, (_, index) => ({
    number: index + 1,
    title: `Módulo ${index + 1}`,
    outcome: 'Resultado',
    lesson: 'Microaula',
    activity: 'Atividade',
    book_prompt: 'Registro',
    quiz: { question: 'Pergunta', options: ['A', 'B'], answer_index: 0, explanation: 'Explicação' },
    references: [],
  }));
  const manifest = Array.from({ length: 10 }, (_, courseIndex) => ({
    course_id: `curso-${String(courseIndex + 1).padStart(2, '0')}`,
    title: `Curso ${courseIndex + 1}`,
    summary: 'Resumo',
    objective: 'Objetivo',
    estimated_workload_hours: 9,
    module_files: Array.from({ length: 7 }, (_, moduleIndex) => `cursos-completos/curso-${courseIndex + 1}-${moduleIndex + 1}.json`),
    final_assessment: { title: 'Mini-prova', challenge: 'Desafio', deliverable: 'Entrega', rubric: ['Critério 1', 'Critério 2', 'Critério 3'] },
  }));
  return { manifest, modules };
}

async function loadApp(hash = '', { waitForRoute = true, includeAccessRoot = true } = {}) {
  const dom = new JSDOM(`<!doctype html><a class="skip-link" href="#public-course-summary">Pular para o catálogo</a>
    <header><nav><a href="#trilha">Trilha</a><a href="#volume">Meu volume</a></nav></header>
    <section id="public-course-summary"></section><div id="euplus-legacy-recovery"></div>
    <section id="euplus-sync-root" aria-label="Acesso"></section>
    <main id="app" tabindex="-1"></main><p id="save-status"></p>
    <button id="export-backup"></button><button id="clear-data"></button>`, {
    url: `https://example.test/missao/${hash}`,
    runScripts: 'outside-only',
  });
  const { window } = dom;
  if (!includeAccessRoot) window.document.getElementById('euplus-sync-root')?.remove();
  const focusCalls = [];
  const nativeFocus = window.HTMLElement.prototype.focus;
  window.HTMLElement.prototype.focus = function (...args) {
    if (this.id === 'app' || this.id === 'euplus-sync-root') focusCalls.push(this.id);
    return nativeFocus.apply(this, args);
  };
  window.scrollTo = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.confirm = () => true;
  const fixture = curriculumFixture();
  window.fetch = async (url) => ({
    ok: true,
    json: async () => {
      const value = String(url);
      if (value.includes('cursos.json')) return fixture.manifest;
      const moduleNumber = Number(value.match(/-(\d+)\.json$/)?.[1] || 1);
      return fixture.modules[moduleNumber - 1];
    },
  });
  window.eval(PROGRESS);
  window.eval(APP);
  const routeReady = hash && !['#trilha', '#acesso', '#euplus-sync-root'].includes(hash)
    ? '#app .page-heading, #app .book-page-title, #app .volume-chapter'
    : '#app .course-grid';
  if (waitForRoute) {
    for (let attempt = 0; attempt < 100 && !window.document.querySelector(routeReady); attempt += 1) await tick();
    assert.ok(window.document.querySelector(routeReady), 'a rota deve ser renderizada pelo fluxo real');
  }
  return { dom, window, focusCalls };
}

async function navigate(window, hash) {
  window.history.replaceState(null, '', hash);
  window.dispatchEvent(new window.HashChangeEvent('hashchange'));
  for (let attempt = 0; attempt < 20; attempt += 1) await tick();
}

test('catálogo inicial sem hash e com #trilha preserva o skip-link como primeiro foco', async (t) => {
  for (const hash of ['', '#trilha']) {
    await t.test(hash || 'URL sem hash', async () => {
      const { dom, window, focusCalls } = await loadApp(hash);
      const { document } = window;
      assert.notEqual(document.activeElement, document.getElementById('app'));
      assert.equal(focusCalls.includes('app'), false, 'a renderização inicial não chama focus em main');
      const firstTabbable = document.querySelector('.skip-link');
      assert.equal(firstTabbable.textContent, 'Pular para o catálogo');
      assert.equal(firstTabbable.getAttribute('href'), '#public-course-summary');

      const bridge = window.EUPlusFrontStagingBridge;
      assert.equal(bridge.replaceLearningState(EMPTY_STATE()), true);
      bridge.clearLearningState();
      assert.equal(focusCalls.includes('app'), false, 'rerenders automáticos do mesmo catálogo não focam main');
      dom.window.close();
    });
  }
});

test('hashes #acesso e #euplus-sync-root mantêm foco no destino correto inclusive após rerender', async (t) => {
  for (const hash of ['#acesso', '#euplus-sync-root']) {
    await t.test(hash, async () => {
      const { dom, window, focusCalls } = await loadApp(hash);
      const root = window.document.getElementById('euplus-sync-root');
      assert.equal(window.document.activeElement, root);
      assert.equal(focusCalls.filter((id) => id === 'euplus-sync-root').length, 1);
      assert.equal(focusCalls.includes('app'), false);
      assert.equal(window.EUPlusFrontStagingBridge.replaceLearningState(EMPTY_STATE()), true);
      assert.equal(window.document.activeElement, root);
      assert.equal(focusCalls.filter((id) => id === 'euplus-sync-root').length, 2);
      assert.equal(focusCalls.includes('app'), false);
      dom.window.close();
    });
  }
});

test('mudanças reais de rota mantêm foco em main para curso, Book, prova, volume e certificado', async () => {
  const { dom, window, focusCalls } = await loadApp('#trilha');
  for (const hash of ['#curso/curso-01', '#book/curso-01', '#prova/curso-01', '#volume', '#certificado/curso-01', '#trilha']) {
    await navigate(window, hash);
    assert.equal(window.document.activeElement, window.document.getElementById('app'), `${hash} foca main após mudança real de rota`);
    assert.equal(focusCalls.at(-1), 'app');
  }
  const callsBeforeAutomaticRender = focusCalls.filter((id) => id === 'app').length;
  assert.equal(window.EUPlusFrontStagingBridge.replaceLearningState(EMPTY_STATE()), true);
  assert.equal(focusCalls.filter((id) => id === 'app').length, callsBeforeAutomaticRender, 'rerender automático posterior não adiciona foco em main');
  dom.window.close();
});

test('deep link inicial para uma rota de curso conserva o foco programático de main', async () => {
  const { dom, window, focusCalls } = await loadApp('#curso/curso-01');
  assert.equal(window.document.activeElement, window.document.getElementById('app'));
  assert.equal(focusCalls.filter((id) => id === 'app').length, 1);
  dom.window.close();
});

test('regra global usa dourado escuro mantendo geometria; overrides não confirmados permanecem intocados', () => {
  assert.match(CSS, /a:focus-visible,button:focus-visible,input:focus-visible,textarea:focus-visible\{outline:3px solid #8A672D;outline-offset:3px\}/);
  assert.match(CSS, /\.course-card\[role="link"\]:focus-visible\{outline:3px solid #c4a265;outline-offset:4px\}/);
  assert.match(SYNC_CSS, /\.euplus-sync-panel input:focus, \.euplus-primary:focus, \.euplus-secondary:focus \{ outline: 3px solid #fff0a6; outline-offset: 2px; \}/);
});


async function waitForSelector(window, selector) {
  for (let attempt = 0; attempt < 100 && !window.document.querySelector(selector); attempt += 1) await tick();
  assert.ok(window.document.querySelector(selector), `esperado seletor final ${selector}`);
}

test('deep link inicial e hashchange durante currículo assíncrono aguardam a rota final para focar main', async () => {
  const direct = await loadApp('#curso/curso-01', { waitForRoute: false });
  const directMain = direct.window.document.getElementById('app');
  assert.notEqual(direct.window.document.activeElement, directMain, 'não focar conteúdo provisório');
  await waitForSelector(direct.window, '#app .page-heading');
  assert.equal(direct.window.document.activeElement, directMain);
  direct.window.close();

  const changing = await loadApp('', { waitForRoute: false });
  changing.window.location.hash = '#curso/curso-01';
  assert.notEqual(changing.window.document.activeElement, changing.window.document.getElementById('app'));
  await waitForSelector(changing.window, '#app .page-heading');
  assert.equal(changing.window.document.activeElement, changing.window.document.getElementById('app'));
  changing.window.close();
});

test('hashes #acesso e #euplus-sync-root usam fallback main quando o painel falta, no início e em transições', async () => {
  for (const hash of ['#acesso', '#euplus-sync-root']) {
    const initial = await loadApp(hash, { includeAccessRoot: false });
    assert.equal(initial.window.document.activeElement, initial.window.document.getElementById('app'));
    initial.window.close();

    const changed = await loadApp('', { includeAccessRoot: false });
    await waitForSelector(changed.window, '#app .course-grid');
    await navigate(changed.window, hash);
    assert.equal(changed.window.document.activeElement, changed.window.document.getElementById('app'), `${hash}: fallback após hashchange`);
    changed.window.close();
  }
});


test('transições para ambos hashes de acesso focam painel quando disponível', async () => {
  const { dom, window } = await loadApp('');
  const root = window.document.getElementById('euplus-sync-root');
  for (const hash of ['#acesso', '#euplus-sync-root']) {
    await navigate(window, hash);
    assert.equal(window.document.activeElement, root, `${hash} deve focar painel na transição`);
  }
  dom.window.close();
});
