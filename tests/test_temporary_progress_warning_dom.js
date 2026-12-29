const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ui = require('../integrada/euplus-sync-ui.js');

test('modo público permite estudar sem conta, código ou consentimento', () => {
  const dom = new JSDOM('<!doctype html><section id="root"></section>');
  const mounted = ui.mount({ root: dom.window.document.querySelector('#root'), frontId: 'missao', client: { isEnabled: true } });
  try {
    mounted.panel.querySelector('[data-action="study"]').click();
    assert.match(mounted.panel.querySelector('[data-status]').textContent, /sem conta e sem código/i);
    assert.equal(mounted.panel.querySelector('[data-register]').hidden, true);
  } finally { mounted.destroy(); dom.window.close(); }
});
