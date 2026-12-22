const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ui = require('../integrada/euplus-sync-ui.js');

const future = new Date(Date.now() + 86400000).toISOString();
const tick = () => new Promise((resolve) => setImmediate(resolve));

function clientStub() {
  return {
    isEnabled: true,
    setOptIn() {},
    isOptedIn() { return false; },
    requestCourseAccessCode() { return Promise.resolve({ sent: true }); },
    verifyCourseAccessCode() { return Promise.resolve({ accessToken: 'temporary-token', expiresAt: future }); },
  };
}

test('modo temporário alerta sobre recarregar ou fechar e perder andamento', async () => {
  const dom = new JSDOM('<!doctype html><section id="root"></section>');
  const mounted = ui.mount({
    root: dom.window.document.querySelector('#root'),
    frontId: 'missao',
    client: clientStub(),
  });
  try {
    const panel = mounted.panel;
    panel.querySelector('[data-send] input[name=email]').value = 'aluno@example.com';
    panel.querySelector('[data-send]').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick();
    panel.querySelector('[data-verify] input[name=code]').value = '123456';
    panel.querySelector('[data-verify]').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick();
    panel.querySelector('[data-action=temporary]').click();
    assert.match(panel.querySelector('[data-status]').textContent, /recarregar ou fechar/i);
    assert.match(panel.querySelector('[data-temporary-reentry]').textContent, /pode fazer você perder o andamento/i);
  } finally {
    mounted.destroy();
    dom.window.close();
  }
});
