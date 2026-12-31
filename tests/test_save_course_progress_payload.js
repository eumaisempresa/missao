const assert = require('node:assert/strict');
const test = require('node:test');
const { createClient } = require('../integrada/euplus-course-client.js');

const FRONT_ID = 'missao';

function makeBridge() {
  const messages = [];
  let listener;
  const response = { length: 0, postMessage(message, origin) { messages.push({ message, origin }); } };
  const hostWindow = {
    location: { href: 'https://trilhas.eumaisempresa.com.br/missao/' },
    addEventListener(type, callback) { if (type === 'message') listener = callback; },
    removeEventListener() {},
  };
  const document = {
    createElement() {
      return { contentWindow: { length: 1, frames: [response] }, style: {}, parentNode: null, setAttribute() {} };
    },
    body: { appendChild(frame) { frame.parentNode = this; queueMicrotask(() => listener({ origin: 'https://bridge.test', source: response, data: { channel: 'euplus-course-v1', type: 'ready' } })); }, removeChild() {} },
    documentElement: { appendChild() {} },
  };
  return {
    messages,
    hostWindow,
    document,
    respond(result) {
      const item = messages.shift();
      assert.ok(item, 'esperava uma chamada RPC');
      listener({ origin: item.origin, source: response, data: { channel: 'euplus-course-v1', type: 'response', requestId: item.message.requestId, ok: true, result } });
    },
  };
}

test('saveCourseProgress envia somente campos oficiais e não altera avaliação local', async () => {
  const bridge = makeBridge();
  const client = createClient({
    enabled: true,
    bridgeUrl: 'https://script.google.com/macros/s/test/exec',
    bridgeOrigin: 'https://bridge.test',
    frontId: FRONT_ID,
    sessionToken: 'synthetic-session',
    consent: true,
    window: bridge.hostWindow,
    document: bridge.document,
  });
  await new Promise((resolve) => setImmediate(resolve));
  const localAssessment = { 'mini-prova': { concluida: true, answer: 'a'.repeat(150), justification: 'b'.repeat(80), score: 90 } };
  const progress = {
    modulos: { '1': { concluido: true } },
    books: { '1': { concluido: true, response: 'c'.repeat(80) } },
    booksText: 'd'.repeat(80),
    evidences: 'e'.repeat(80),
    gestorProfileComplete: true,
    avaliacoes: localAssessment,
    unexpected: 'não deve chegar ao RPC',
  };

  const save = client.saveCourseProgress('curso-01', progress);
  await new Promise((resolve) => setImmediate(resolve));
  const outbound = bridge.messages[0].message;
  assert.equal(outbound.action, 'mfSaveCourseProgress');
  assert.deepEqual(Object.keys(outbound.payload.progress).sort(), ['books', 'booksText', 'evidences', 'gestorProfileComplete', 'modulos']);
  assert.equal('avaliacoes' in outbound.payload.progress, false);
  assert.equal(outbound.payload.progress.booksText, progress.booksText);
  assert.equal(outbound.payload.progress.evidences, progress.evidences);
  assert.equal(outbound.payload.progress.gestorProfileComplete, true);
  bridge.respond({ saved: true });
  await save;
  assert.deepEqual(progress.avaliacoes, localAssessment);
  client.dispose();
});
