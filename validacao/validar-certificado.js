(function () {
  'use strict';

  var form = document.getElementById('validation-form');
  var serialInput = document.getElementById('serial');
  var button = document.getElementById('validate-button');
  var status = document.getElementById('validation-status');
  var resultBox = document.getElementById('validation-result');
  var config = window.EUPlusMF_CONFIG || {};
  var bridgeUrl = String(window.EUPlusMF_BRIDGE_URL || config.bridgeUrl || '');
  var bridgeOrigin = String(window.EUPlusMF_BRIDGE_ORIGIN || config.bridgeOrigin || '');
  var ready = Boolean(window.EUPlusCourseClient && bridgeUrl && bridgeOrigin);
  var transport = ready ? window.EUPlusCourseClient.createTransport({
    enabled: true,
    bridgeUrl: bridgeUrl,
    bridgeOrigin: bridgeOrigin,
    timeoutMs: 12000,
    window: window,
    document: document
  }) : null;

  var querySerial = new URLSearchParams(window.location.search).get('serial');
  if (querySerial) serialInput.value = querySerial.trim();

  function safeFirstName(value) {
    var name = String(value || '').trim();
    return /^[\p{L}][\p{L}'’-]{0,59}$/u.test(name) ? name : '';
  }

  function realIsoDate(value) {
    var date = String(value || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    var parsed = new Date(date + 'T00:00:00Z');
    return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ? '' : date;
  }

  function parsePublicResponse(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || value.valid !== true) return null;
    var firstName = safeFirstName(value.firstName);
    var date = realIsoDate(value.date);
    return firstName && date ? { valid: true, firstName: firstName, date: date } : null;
  }

  function showResult(certificate) {
    resultBox.replaceChildren();
    var heading = document.createElement('h2');
    var details = document.createElement('dl');
    var pairs = [
      ['Primeiro nome', certificate.firstName],
      ['Data de conclusão', certificate.date]
    ];
    heading.textContent = 'Registro ativo encontrado';
    pairs.forEach(function (pair) {
      var term = document.createElement('dt');
      var value = document.createElement('dd');
      term.textContent = pair[0];
      value.textContent = String(pair[1] || '');
      details.append(term, value);
    });
    var explanation = document.createElement('p');
    explanation.className = 'notice';
    explanation.textContent = 'A consulta revela somente o primeiro nome e a data autorizados pelo titular. Esta confirmação não equivale a diploma oficial ou credencial oficial.';
    resultBox.append(heading, details, explanation);
    resultBox.hidden = false;
  }

  if (!ready) {
    button.disabled = true;
    status.textContent = 'A consulta pública permanece publicada, mas está sem conexão à ponte multifrente. Nenhuma consulta foi enviada.';
  } else {
    status.textContent = 'Informe o código e consulte o registro público.';
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!transport || !transport.enabled) {
      status.textContent = 'A ponte segura ainda não está configurada; a consulta não foi enviada.';
      return;
    }
    var serial = serialInput.value.trim().toUpperCase();
    if (!/^EU-[A-Z0-9]{2,8}-[A-F0-9]{32}$/.test(serial)) {
      resultBox.hidden = true;
      status.textContent = 'O código deve ter o formato EU-XXX seguido de 32 caracteres hexadecimais.';
      return;
    }
    button.disabled = true;
    resultBox.hidden = true;
    status.textContent = 'Consultando o registro…';
    try {
      var response = await transport.request('mfValidateCourseCertificate', { serial: serial });
      var parsed = parsePublicResponse(response);
      if (!parsed) {
        status.textContent = 'Nenhum registro ativo corresponde a esse código. Confira os caracteres e tente novamente.';
        return;
      }
      showResult(parsed);
      status.textContent = 'Consulta concluída.';
    } catch (error) {
      status.textContent = 'Não foi possível consultar agora: ' + String(error && error.message || error).slice(0, 300);
    } finally {
      button.disabled = false;
    }
  });
})();
