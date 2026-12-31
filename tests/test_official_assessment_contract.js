const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const adapter = fs.readFileSync(path.join(root, 'euplus-sync-adapter.js'), 'utf8');
const client = fs.readFileSync(path.join(root, 'integrada/euplus-course-client.js'), 'utf8');

test('cliente mantém allowlist e payload autenticado das três RPCs oficiais', () => {
  for (const action of ['mfGetFinalAssessment', 'mfStartFinalAssessment', 'mfSubmitFinalAssessment']) assert.match(client, new RegExp(action));
  assert.match(client, /authenticatedCoursePayload\(courseId\)/);
  assert.match(client, /Object\.assign\(authenticatedCoursePayload\(courseId\), cleanFields, \{ attemptToken: token \}\)/);
  assert.doesNotMatch(client, /mfSubmitFinalAssessment[^\n]*local/);
});

test('adapter expõe avaliação autenticada com emissão de produção ligada', () => {
  assert.match(adapter, /root\.EUPlusAssessmentClient/);
  assert.match(adapter, /getFinalAssessment/);
  assert.match(adapter, /startFinalAssessment/);
  assert.match(adapter, /submitFinalAssessment/);
  const config = fs.readFileSync(path.join(root, 'euplus-mf-config.js'), 'utf8');
  assert.match(config, /CERTIFICATE_ENABLED = true/);
  assert.match(config.replace('CERTIFICATE_ENABLED = true', 'CERTIFICATE_ENABLED = false'), /CERTIFICATE_ENABLED = false/);
});

test('DOM da prova oficial não usa estado local como aprovação e trata expiração/erros', () => {
  assert.match(app, /A autoavaliação local acima é apenas estudo/);
  assert.match(app, /A pontuação será calculada somente pelo servidor/);
  assert.match(app, /expira em 15 minutos/);
  assert.match(app, /submitted=true/);
  assert.match(app, /A avaliação oficial não foi submetida/);
  assert.match(app, /rubricSelections/);
  assert.doesNotMatch(app, /assessment\.completed\s*=\s*true[\s\S]{0,500}submitFinalAssessment/);
});

test('aprovação oficial confirmada monta a mensagem exata e os dois CTAs', () => {
  assert.match(app, /if \(result\.passed === true && !officialContributionInvitation\)/);
  assert.match(app, /official\.appendChild\(officialContributionInvitation\)/);
  assert.match(app, /actionButton\('Compartilhar esta trilha', 'button button-primary'/);
  assert.match(app, /link\('Contribuição voluntária',[\s\S]*'button button-primary'/);
});
