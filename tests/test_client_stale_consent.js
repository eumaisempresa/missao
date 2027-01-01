const assert = require('node:assert/strict');
const test = require('node:test');
const clientApi = require('../integrada/euplus-course-client.js');

const tick = () => new Promise((resolve) => setImmediate(resolve));

function fakeBridge() {
  const messages = [];
  let listener;
  const responseFrame = { length: 0, postMessage() {} };
  const hostWindow = {
    location: { href: 'https://trilhas.eumaisempresa.com.br/missao/' },
    addEventListener(type, callback) { if (type === 'message') listener = callback; },
    removeEventListener() {},
  };
  const document = {
    createElement() {
      const frame = { contentWindow: { length: 1, frames: [responseFrame] }, style: {}, parentNode: null, setAttribute() {} };
      responseFrame.postMessage = (message, origin) => messages.push({ message, origin });
      return frame;
    },
    body: {
      appendChild(frame) {
        frame.parentNode = this;
        queueMicrotask(() => listener({ origin: 'https://bridge.test', source: responseFrame, data: { channel: 'euplus-course-v1', type: 'ready' } }));
      },
      removeChild(frame) { frame.parentNode = null; },
    },
    documentElement: { appendChild() {} },
  };
  return {
    messages,
    hostWindow,
    document,
    respond(result) {
      const item = messages.shift();
      assert.ok(item, 'resposta aguardando pedido simulado');
      listener({ origin: item.origin, source: responseFrame, data: { channel: 'euplus-course-v1', type: 'response', requestId: item.message.requestId, ok: true, result } });
    },
  };
}

test('resposta de consentimento após troca de sessão é rejeitada e não altera a conta nova', async () => {
  const bridge = fakeBridge();
  const client = clientApi.createClient({
    enabled: true,
    bridgeUrl: 'https://script.google.com/macros/s/read-only-test/exec',
    bridgeOrigin: 'https://bridge.test',
    frontId: 'missao',
    window: bridge.hostWindow,
    document: bridge.document,
    consent: false,
  });
  client.setSessionToken('session-old', { email: 'anterior@example.com', saveProgressConsent: false, newsConsent: false });
  try {
    const pending = client.setConsentPreferences(true, false);
    await tick();
    bridge.respond({ saved: true, saveProgressConsent: true, newsConsent: false });
    client.setSessionToken('session-new', { email: 'nova@example.com', saveProgressConsent: false, newsConsent: true });
    await assert.rejects(pending, (error) => error.code === 'STALE_SESSION' && error.stale === true);
    assert.equal(client.getAccountState().email, 'nova@example.com');
    assert.equal(client.getAccountState().saveProgressConsent, false);
    assert.equal(client.getAccountState().newsConsent, true);
    assert.equal(client.isOptedIn(), false);
  } finally {
    client.dispose();
  }
});
