const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'integrada/euplus-sync-ui.js'), 'utf8');


test('área autenticada expõe emissão e exibição como ações separadas', () => {
  assert.match(ui, /data-certificate-issue/);
  assert.match(ui, /data-action="save-certificate-issue"/);
  assert.match(ui, /data-certificate-display/);
  assert.match(ui, /data-action="save-certificate-display"/);
  assert.match(ui, /setCertificateConsent\(consent\)/);
  assert.match(ui, /setCertificateDisplayConsent\(consent\)/);
});

test('consentimentos autenticados só confirmam sucesso após resposta válida do servidor', () => {
  assert.match(ui, /validateCertificateConsent\(result, consent\)/);
  assert.match(ui, /validateCertificateDisplayConsent\(result, consent\)/);
  assert.match(ui, /O servidor não confirmou o consentimento de emissão/);
  assert.match(ui, /O servidor não confirmou o consentimento de exibição/);
  assert.doesNotMatch(ui, /data-certificate-issue[^\n]*checked="checked"/);
  assert.doesNotMatch(ui, /data-certificate-display[^\n]*checked="checked"/);
});
