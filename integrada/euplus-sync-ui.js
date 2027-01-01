/* EU+ Access UI — mantido para integração futura; não montar sem backend validado. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EUPlusSyncUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var FRONTS = ['empreender', 'negocio', 'gestor', 'vida', 'missao'];
  var LEGACY_SESSION_KEY = 'euplus:multifront:session:v1';
  var ACCESS_KEY_PREFIX = 'euplus:course-access:v1:';
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function text(v, max) { return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max || 200) : ''; }
  function escapeText(v) { return text(v, 500); }
  function courseId(course) { var c = obj(course); return text(c.course_id || c.courseId || c.id, 120); }
  function sanitizeProfile(raw) { var p = obj(raw); return { firstName: text(p.firstName, 60), currentRole: text(p.currentRole, 120), desiredRole: text(p.desiredRole, 120), email: text(p.email, 254).toLowerCase(), whatsapp: text(p.whatsapp, 30) }; }
  function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email); }
  function validProfile(p) { return !!(p && p.firstName && p.currentRole && p.desiredRole && validEmail(p.email)); }
  function flags(value) { var out = {}; Object.keys(obj(value)).forEach(function (k) { var v = obj(value)[k]; if (v === true || v.concluido === true || v.concluida === true) out[k] = true; }); return out; }
  function mergeRemoteFlags(local, remote) { var a = obj(local), b = obj(remote), result = { modulos: {}, books: {}, avaliacoes: {} }; ['modulos', 'modules', 'books'].forEach(function (g) { var target = g === 'modules' ? 'modulos' : g; Object.assign(result[target], flags(a[g]), flags(b[g])); }); Object.assign(result.avaliacoes, flags(a.avaliacoes || a.miniProva), flags(b.avaliacoes || b.miniProva)); if (a.gestorProfileComplete === true || b.gestorProfileComplete === true) result.gestorProfileComplete = true; return result; }
  function accessStore(storage, frontId) {
    var s = storage || (typeof localStorage !== 'undefined' ? localStorage : null), key = ACCESS_KEY_PREFIX + text(frontId, 40);
    return {
      read: function () { if (!s) return null; try { var v = JSON.parse(s.getItem(key) || 'null'); return v && v.frontId === frontId && v.accessToken ? v : null; } catch (_) { return null; } },
      write: function (v) { if (s) s.setItem(key, JSON.stringify({ frontId: frontId, accessToken: text(v && v.accessToken, 4096), expiresAt: text(v && v.expiresAt, 80) })); },
      clear: function () { if (s) s.removeItem(key); }
    };
  }
  function clearClientSession(client) {
    if (!client) return;
    if (typeof client.setOptIn === 'function' && typeof client.isOptedIn === 'function' && client.isOptedIn()) client.setOptIn(false);
    if (typeof client.clearSession === 'function') client.clearSession();
  }
  function isExpiredAccessError(error, saved) {
    var expiresAt = saved && saved.expiresAt ? Date.parse(saved.expiresAt) : NaN;
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) return true;
    var code = text(error && (error.code || error.errorCode || error.name), 80).toLowerCase();
    var message = text(error && error.message || error, 300).toLowerCase();
    return /access[_ -]?expired|token[_ -]?expired|expired|expirad|401|unauthoriz/.test(code + ' ' + message)
      || /invalid[^a-z]+token|token[^a-z]+invalid/.test(code + ' ' + message);
  }
  function clone(value) { try { return JSON.parse(JSON.stringify(value == null ? {} : value)); } catch (_) { return {}; } }
  function same(a, b) { try { return JSON.stringify(a) === JSON.stringify(b); } catch (_) { return false; } }
  function hasGenuineLearningState(value) { var x = obj(value), sections = ['modules', 'books', 'assessments', 'certificates', 'profile', 'journey']; return sections.some(function (key) { var section = x[key]; return section && typeof section === 'object' && Object.keys(section).length > 0; }); }
  function errorText(e) { var message = text(e && e.message || e, 300); if (/tempo esgotado/i.test(message)) return 'A tentativa demorou demais. Tente novamente; se o código já chegou, digite-o sem pedir outro.'; return message || 'Erro desconhecido.'; }
  function createCoordinator(options) {
    var o = options || {}, optedIn = false, closed = false, client = o.client || null;
    var generation = 0, revision = 0, conflict = null, timer = null, queue = Promise.resolve(), activeIdentity = null;
    function requireOptIn() { if (closed) throw new Error('Componente encerrado.'); if (!optedIn) throw new Error('Cadastro e consentimento necessários antes de sincronizar.'); }
    function getCourses() { return typeof o.getCourses === 'function' ? (o.getCourses() || []) : []; }
    function localState() { return typeof o.getState === 'function' ? clone(o.getState() || {}) : {}; }
    function optIn() { if (closed) throw new Error('Componente encerrado.'); optedIn = true; generation += 1; if (client && typeof client.setOptIn === 'function') client.setOptIn(true); return true; }
    function setIdentity(identity) {
      if (closed) throw new Error('Componente encerrado.');
      var next = text(identity, 4096);
      if (!next) throw new Error('Identidade da conta ausente.');
      if (activeIdentity && activeIdentity !== next) {
        generation += 1; conflict = null;
        if (timer) { clearTimeout(timer); timer = null; }
        if (typeof o.clearState === 'function') o.clearState();
      }
      activeIdentity = next; optedIn = true; generation += 1;
      if (client && typeof client.setOptIn === 'function') client.setOptIn(true);
      return next;
    }
    function optOut(preserveClientSession) { generation += 1; activeIdentity = null; optedIn = false; conflict = null; if (timer) { clearTimeout(timer); timer = null; } if (!preserveClientSession && client && typeof client.setOptIn === 'function' && client.isOptedIn && client.isOptedIn()) client.setOptIn(false); }
    function enqueue(fn) { var run = queue.then(fn, fn); queue = run.catch(function () {}); return run; }
    function conflictError(message, state, rev) { return Object.assign(new Error(message), { conflict: true, state: clone(state || {}), revision: rev }); }
    function currentGeneration(g) { return !closed && g === generation && optedIn; }
    function guardedReplaceState(state, g) {
      if (!currentGeneration(g) || typeof o.replaceState !== 'function') return Promise.resolve({ stale: true });
      var result;
      try {
        // The adapter contract must check this guard immediately before mutating state.
        result = o.replaceState(clone(state), function () { return currentGeneration(g); });
      } catch (error) {
        return Promise.reject(error);
      }
      return Promise.resolve(result).then(function (ok) {
        if (!currentGeneration(g)) return { stale: true };
        if (ok === false) throw new Error('O andamento remoto não foi aplicado.');
        return { applied: true };
      });
    }
    function saveSnapshot(snapshot, expected) {
      requireOptIn(); var sent = clone(snapshot), g = generation;
      return Promise.resolve(client.saveLearningState(sent, expected)).then(function (result) {
        if (g !== generation || !optedIn) return { stale: true };
        if (result && result.conflict === true) { conflict = { localState: sent, remoteState: clone(result.state || {}), remoteRevision: result.revision }; return Promise.reject(conflictError('Conflito de versão; escolha local ou remoto.', result.state, result.revision)); }
        if (!result || result.saved !== true) throw new Error('Salvamento não confirmado pelo servidor.');
        revision = result.revision == null ? expected : result.revision;
        var current = same(localState(), sent);
        if (current && typeof o.onSaved === 'function') o.onSaved({ saved: true, revision: revision });
        if (!current && optedIn && !conflict) scheduleAutosave();
        return current ? { saved: true, revision: revision } : { saved: false, superseded: true, revision: revision };
      });
    }
    function fullSync() {
      requireOptIn();
      if (!client || typeof client.getLearningState !== 'function' || typeof client.saveLearningState !== 'function') return Promise.reject(new Error('Sincronização não configurada.'));
      var g = generation;
      return enqueue(function () { if (g !== generation || !optedIn) return Promise.resolve({ stale: true }); return Promise.resolve(client.getLearningState()).then(function (remote) {
        if (g !== generation) return { stale: true };
        var local = localState(), found = remote && remote.found === true, remoteState = found ? (remote.state || {}) : null;
        revision = found ? (remote.revision || 0) : 0;
        if (found && !hasGenuineLearningState(local)) {
          if (typeof o.replaceState !== 'function') return Promise.reject(new Error('Restauração local indisponível.'));
          return guardedReplaceState(remoteState, g).then(function (result) {
            if (result.stale) return result;
            if (same(localState(), remoteState)) {
              if (typeof o.onSaved === 'function') o.onSaved({ saved: true, restored: true, revision: revision });
            } else if (optedIn && !conflict) scheduleAutosave();
            return { restored: true, saved: true, revision: revision, courses: getCourses().length };
          });
        }
        if (found && !same(local, remoteState)) { conflict = { localState: local, remoteState: clone(remoteState), remoteRevision: revision }; return Promise.reject(conflictError('Há versões diferentes. Escolha qual manter.', remoteState, revision)); }
        return saveSnapshot(local, revision).then(function (result) { return result.stale || result.saved !== true ? result : { saved: true, revision: result.revision, courses: getCourses().length }; });
      }); });
    }
    function scheduleAutosave() { if (closed || !optedIn || conflict || timer) return; timer = setTimeout(function () { timer = null; flushAutosave(); }, Number(o.debounceMs) || 220); }
    function flushAutosave() { if (closed || !optedIn || conflict) return Promise.resolve({ skipped: true }); var g = generation; return enqueue(function () { if (g !== generation || !optedIn || conflict) return { stale: true }; return saveSnapshot(localState(), revision); }); }
    function onLearningChange(event) { var d = event && event.detail || {}; if (!closed && optedIn && d.requiresConsent !== true) scheduleAutosave(); }
    function resolveConflict(choice) {
      if (!conflict) return Promise.reject(new Error('Não há conflito pendente.'));
      var c = conflict, current = localState();
      if (choice === 'remote') {
        if (!same(current, c.localState)) return Promise.reject(new Error('O andamento local mudou; escolha novamente.'));
        if (typeof o.replaceState !== 'function') return Promise.reject(new Error('Restauração local indisponível.'));
        var g = generation;
        return guardedReplaceState(c.remoteState, g).then(function (result) { if (result.stale) return result; conflict = null; return { choice: 'remote' }; });
      }
      if (choice !== 'local') return Promise.reject(new Error('Escolha local ou remoto.'));
      return enqueue(function () { return saveSnapshot(localState(), c.remoteRevision).then(function (result) { conflict = null; return { choice: 'local', revision: result.revision }; }); });
    }
    var target = o.eventTarget || (typeof window !== 'undefined' ? window : null);
    if (target && target.addEventListener) target.addEventListener('euplus:learning-change', onLearningChange);
    function close() {
      if (closed) return;
      closed = true; optOut();
      if (target && target.removeEventListener) target.removeEventListener('euplus:learning-change', onLearningChange);
      if (client && typeof client.dispose === 'function') client.dispose();
    }
    return { isOptedIn: function () { return optedIn; }, optIn: optIn, setIdentity: setIdentity, optOut: optOut, syncAll: fullSync, flushAutosave: flushAutosave, resolveConflict: resolveConflict, close: close };
  }
  function mount(options) {
    var o = options || {}, root = o.root, client = o.client || null;
    var coordinator = createCoordinator(o), doc, target;
    if (!root || typeof root.appendChild !== 'function') throw new Error('root é obrigatório.');
    root.innerHTML = '';
    doc = root.ownerDocument;
    target = o.eventTarget || (doc && doc.defaultView) || null;
    var panel = doc.createElement('section');
    panel.className = 'euplus-sync-panel euplus-access-panel';
    panel.setAttribute('aria-labelledby', 'euplus-sync-title');
    panel.innerHTML = '<div class="euplus-sync-head"><div><p class="euplus-eyebrow">EU+ · acesso à trilha</p><h2 id="euplus-sync-title"></h2></div><span class="euplus-account-badge" data-badge hidden></span></div>' +
      '<p class="euplus-lead">Estudar é aberto, sem conta e sem código. O cadastro é opcional.</p>' +
      '<p class="euplus-help">Você pode continuar estudando neste dispositivo ou criar uma conta para escolher se deseja salvar seu progresso.</p>' +
      '<div data-entry><div class="euplus-form-actions"><button type="button" class="euplus-primary" data-action="study">Continuar estudando</button><button type="button" class="euplus-secondary" data-action="open-register">Criar cadastro opcional</button><button type="button" class="euplus-secondary" data-action="open-login">Entrar</button></div></div>' +
      '<form data-register hidden><h3>Cadastro opcional</h3><p class="euplus-legal-links"><a href="https://ails.eumaisempresa.com.br/privacidade/" target="_blank" rel="noopener noreferrer">Termos de emissão e privacidade</a></p><label>Primeiro nome<input name="firstName" autocomplete="given-name" maxlength="60" required></label><label>Cargo atual<input name="currentRole" maxlength="120" required></label><label>Cargo desejado<input name="desiredRole" maxlength="120" required></label><label>E-mail<input name="email" type="email" autocomplete="email" maxlength="254" required></label><label>Código de cadastro (validar depois de solicitar)<input name="registrationCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"><span>Solicite o código e depois informe os 6 dígitos.</span></label><label>WhatsApp <span>(opcional)</span><input name="whatsapp" type="tel" autocomplete="tel" maxlength="30"></label><fieldset><legend>Escolhas opcionais de consentimento</legend><label class="euplus-consent-check"><input type="checkbox" name="saveProgress"><span>Quero salvar meu progresso, Books, respostas e textos na conta (opcional).</span></label><label class="euplus-consent-check"><input type="checkbox" name="materialsOptIn"><span>Autorizo receber novidades por e-mail (opcional).</span></label><label class="euplus-consent-check"><input type="checkbox" name="certificateIssueConsent"><span>Li os termos e autorizo a emissão do certificado, se eu cumprir os requisitos oficiais (opcional).</span></label><label class="euplus-consent-check"><input type="checkbox" name="certificateDisplayConsent"><span>Autorizo a exibição pública do certificado, separadamente e de forma opcional (opcional).</span></label></fieldset><div class="euplus-form-actions"><button type="button" class="euplus-primary" data-action="request-registration-code">Enviar código</button><button type="button" class="euplus-primary" data-action="create-account" disabled>Criar cadastro</button><button type="button" class="euplus-secondary" data-action="cancel">Voltar</button></div></form>' +
      '<form data-login hidden><h3>Entrar</h3><label>E-mail<input name="email" type="email" autocomplete="email" maxlength="254" required></label><label>Código de login<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"></label><div class="euplus-form-actions"><button type="submit" class="euplus-primary">Enviar código / entrar</button><button type="button" class="euplus-secondary" data-action="cancel">Voltar</button></div></form>' +
      '<div data-account hidden><strong data-account-label></strong><label class="euplus-consent-check"><input type="checkbox" data-save-progress><span>Quero salvar meu progresso, Books, respostas e textos na conta (opcional).</span></label><button type="button" class="euplus-secondary" data-action="save-progress">Salvar preferência de andamento</button><label class="euplus-consent-check"><input type="checkbox" data-news><span>Autorizo receber novidades por e-mail (opcional).</span></label><button type="button" class="euplus-secondary" data-action="save-news">Salvar preferência</button><fieldset><legend>Consentimentos de certificado</legend><label class="euplus-consent-check"><input type="checkbox" data-certificate-issue><span>Autorizo a emissão do certificado, se eu cumprir os requisitos oficiais (opcional).</span></label><button type="button" class="euplus-secondary" data-action="save-certificate-issue">Salvar consentimento de emissão</button><label class="euplus-consent-check"><input type="checkbox" data-certificate-display><span>Autorizo separadamente a exibição pública do certificado (opcional).</span></label><button type="button" class="euplus-secondary" data-action="save-certificate-display">Salvar consentimento de exibição</button></fieldset><button type="button" class="euplus-secondary" data-action="retry-certificate-consents" hidden>Repetir consentimentos de certificado não confirmados</button><button type="button" class="euplus-secondary" data-action="logout">Sair da conta</button></div>' +
      '<div class="euplus-status" data-status role="status" aria-live="polite"></div>';
    root.appendChild(panel);
    panel.querySelector('#euplus-sync-title').textContent = text(o.title || 'Acesso e andamento opcional', 120);
    var entry = panel.querySelector('[data-entry]'), registerForm = panel.querySelector('[data-register]'), loginForm = panel.querySelector('[data-login]'), account = panel.querySelector('[data-account]'), status = panel.querySelector('[data-status]'), requestRegistrationButton = panel.querySelector('[data-action="request-registration-code"]'), createAccountButton = panel.querySelector('[data-action="create-account"]'), epoch = 0, destroyed = false, registrationRequested = false, registrationRequestedEmail = '', loginRequestedEmail = '', registrationBusy = false, loggedIn = false, accountIdentity = null, pendingCertificateConsents = null, consentWriteQueue = Promise.resolve(), consentWriteGeneration = 0, consentWritePending = 0;
    function say(message, error) { status.textContent = escapeText(message); status.className = 'euplus-status' + (error ? ' is-error' : ''); }
    function current(e) { return !destroyed && e === epoch; }
    function setConsentWriteControlsDisabled(disabled) { ['[data-save-progress]', '[data-action="save-progress"]', '[data-news]', '[data-action="save-news"]', '[data-certificate-issue]', '[data-action="save-certificate-issue"]', '[data-certificate-display]', '[data-action="save-certificate-display"]', '[data-action="retry-certificate-consents"]'].forEach(function (selector) { var control = panel.querySelector(selector); if (control) control.disabled = disabled === true; }); }
    function enqueueConsentWrite(e, operation) { var generation = consentWriteGeneration; consentWritePending += 1; setConsentWriteControlsDisabled(true); var run = consentWriteQueue.then(function () { if (!current(e) || generation !== consentWriteGeneration) return { stale: true }; return Promise.resolve().then(operation); }); consentWriteQueue = run.catch(function () {}); return run.then(function (result) { if (!current(e) || generation !== consentWriteGeneration) return { stale: true }; return result; }).finally(function () { if (generation === consentWriteGeneration) { consentWritePending = Math.max(0, consentWritePending - 1); setConsentWriteControlsDisabled(consentWritePending > 0); } }); }
    function showEntry() { entry.hidden = false; registerForm.hidden = true; loginForm.hidden = true; account.hidden = true; panel.querySelector('[data-badge]').hidden = true; }
    function showAccount() { entry.hidden = true; registerForm.hidden = true; loginForm.hidden = true; account.hidden = false; panel.querySelector('[data-badge]').hidden = false; panel.querySelector('[data-badge]').textContent = 'Conta ativa'; }
    function setRegistrationBusy(value) { registrationBusy = value === true; requestRegistrationButton.disabled = registrationBusy; var currentEmail = sanitizeProfile({ email: registerForm.elements.email.value }).email; createAccountButton.disabled = registrationBusy || !registrationRequested || registrationRequestedEmail !== currentEmail; }
    function resetForms() { if (registerForm.reset) registerForm.reset(); if (loginForm.reset) loginForm.reset(); registrationRequested = false; registrationRequestedEmail = ''; loginRequestedEmail = ''; pendingCertificateConsents = null; setRegistrationBusy(false); }
    function emitAccessMode(mode, identity, isNewAccount, saveConsent) {
      if (!target || typeof target.dispatchEvent !== 'function' || typeof target.CustomEvent !== 'function') return;
      var detail = { mode: mode, frontId: text(o.frontId, 40), identityKey: text(identity, 4096), isNewAccount: isNewAccount === true };
      if (typeof saveConsent === 'boolean') detail.saveConsent = saveConsent;
      target.dispatchEvent(new target.CustomEvent('euplus:access-mode-changed', { detail: detail }));
    }
    function clearLocalState() { if (typeof o.clearState === 'function') { try { o.clearState(); } catch (_) {} } }
    function clearSession(message) {
      epoch += 1;
      consentWriteGeneration += 1; consentWritePending = 0; setConsentWriteControlsDisabled(false);
      coordinator.optOut(true);
      // Compatibilidade documental: coordinator.optOut(); client.setOptIn(false)
      clearLocalState();
      clearClientSession(client);
      loggedIn = false; accountIdentity = null;
      resetForms(); showEntry();
      emitAccessMode('temporary', '', false);
      say(message || 'Sessão encerrada. Você pode continuar estudando ou entrar novamente.');
    }
    function validateCertificateConsent(result, consent) { return !!(result && result.saved === true && result.certificateConsent === consent && result.certificateIssueConsent === consent); }
    function validateCertificateDisplayConsent(result, consent) { return !!(result && result.saved === true && result.certificateDisplayConsent === consent); }
    function processCertificateConsents(e) {
      var choices = pendingCertificateConsents;
      if (!choices || !client || typeof client.getSessionToken !== 'function' || !client.getSessionToken()) return Promise.resolve();
      var tasks = [];
      if (choices.issue === true) tasks.push({ name: 'emissão', call: function () { if (typeof client.setCertificateConsent !== 'function') return Promise.reject(new Error('chamada oficial indisponível')); return client.setCertificateConsent(true); }, valid: function (r) { return validateCertificateConsent(r, true); } });
      if (choices.display === true) tasks.push({ name: 'exibição pública', call: function () { if (typeof client.setCertificateDisplayConsent !== 'function') return Promise.reject(new Error('chamada oficial indisponível')); return client.setCertificateDisplayConsent(true); }, valid: function (r) { return validateCertificateDisplayConsent(r, true); } });
      if (!tasks.length) return Promise.resolve();
      if (consentWritePending) return Promise.resolve({ pending: true });
      var batchGeneration = consentWriteGeneration;
      consentWritePending += 1; setConsentWriteControlsDisabled(true);
      return tasks.reduce(function (chain, task) { return chain.then(function () {
        if (!current(e)) return null;
        say('Salvando consentimento de ' + task.name + '…');
        return enqueueConsentWrite(e, task.call).then(function (result) {
          if (result && result.stale) return null;
          if (!task.valid(result)) throw new Error('O servidor não confirmou o consentimento de ' + task.name + '.');
          if (pendingCertificateConsents) pendingCertificateConsents[task.name === 'emissão' ? 'issue' : 'display'] = false;
          return result;
        }).catch(function (error) {
          if (current(e)) { panel.querySelector('[data-action="retry-certificate-consents"]').hidden = false; say('Consentimento de ' + task.name + ' não confirmado: ' + errorText(error) + ' Tente novamente sem refazer o cadastro.', true); }
          return null;
        });
      }); }, Promise.resolve()).then(function () {
        if (current(e) && pendingCertificateConsents && !pendingCertificateConsents.issue && !pendingCertificateConsents.display) { panel.querySelector('[data-action="retry-certificate-consents"]').hidden = true; say('Cadastro criado; escolhas de consentimento confirmadas pelo servidor.'); }
      }).finally(function () { if (batchGeneration === consentWriteGeneration) { consentWritePending = Math.max(0, consentWritePending - 1); setConsentWriteControlsDisabled(consentWritePending > 0); } });
    }
    function activateAccount(result, isNew, saveRequested) {
      var r = obj(result), resultState = obj(r.state), clientState = client && typeof client.getAccountState === 'function' ? obj(client.getAccountState()) : {}, state = Object.assign({}, clientState, resultState), canSync = state.saveProgressConsent === true || r.saveProgressConsent === true;
      var identity = text(r.accountId || r.accountEmail || r.email || resultState.email || (client && typeof client.getSessionToken === 'function' ? client.getSessionToken() : ''), 4096);
      if (!identity) { say('Conta ativa sem identidade verificável.', true); return; }
      if (accountIdentity && accountIdentity !== identity) clearLocalState();
      accountIdentity = identity;
      if (canSync) coordinator.setIdentity(identity); else coordinator.optOut(true);
      loggedIn = true; showAccount();
      emitAccessMode('account', identity, isNew, canSync);
      panel.querySelector('[data-account-label]').textContent = canSync ? 'Conta ativa. O andamento será salvo quando sincronizado.' : 'Conta ativa. O andamento permanece somente neste navegador porque o salvamento não foi autorizado.';
      say(canSync ? (isNew ? 'Cadastro criado; sincronizando…' : 'Login concluído; verificando andamento…') : 'Conta ativa sem sincronização de andamento.');
      var e = epoch;
      panel.querySelector('[data-save-progress]').checked = canSync;
      panel.querySelector('[data-news]').checked = state.newsConsent === true;
      panel.querySelector('[data-certificate-issue]').checked = state.certificateIssueConsent === true || state.certificateConsent === true;
      panel.querySelector('[data-certificate-display]').checked = state.certificateDisplayConsent === true;
      if (canSync) coordinator.syncAll().then(function (x) { if (current(e) && x && x.saved) say(isNew ? 'Cadastro criado e andamento sincronizado.' : 'Login concluído e andamento sincronizado.'); }).catch(function (x) { if (current(e)) { if (isExpiredAccessError(x)) clearSession('A sessão da conta expirou ou é inválida. Você pode entrar novamente.'); else say('Conta ativa; sincronização não confirmada: ' + errorText(x), true); } });
      if (isNew) processCertificateConsents(e);
    }
    panel.querySelector('[data-action="study"]').addEventListener('click', function () { say('Você pode estudar sem conta e sem código.'); });
    panel.querySelector('[data-action="open-register"]').addEventListener('click', function () { entry.hidden = true; registerForm.hidden = false; loginForm.hidden = true; registerForm.elements.firstName.focus(); });
    panel.querySelector('[data-action="open-login"]').addEventListener('click', function () { entry.hidden = true; registerForm.hidden = true; loginForm.hidden = false; loginForm.elements.email.focus(); });
    panel.querySelectorAll('[data-action="cancel"]').forEach(function (b) { b.addEventListener('click', function () { resetForms(); showEntry(); say(''); }); });
    function registrationProfile() {
      var profile = sanitizeProfile({ firstName: registerForm.elements.firstName.value, currentRole: registerForm.elements.currentRole.value, desiredRole: registerForm.elements.desiredRole.value, email: registerForm.elements.email.value, whatsapp: registerForm.elements.whatsapp.value });
      if (!validProfile(profile)) { say('Preencha o nome, os dois cargos e um e-mail válido.', true); return null; }
      if (!validEmail(profile.email)) { say('Informe um e-mail válido antes de solicitar o código.', true); return null; }
      return profile;
    }
    registerForm.elements.email.addEventListener('input', function () {
      var currentEmail = sanitizeProfile({ email: registerForm.elements.email.value }).email;
      if (registrationRequested && currentEmail !== registrationRequestedEmail) {
        registrationRequested = false;
        registrationRequestedEmail = '';
        setRegistrationBusy(false);
        say('O e-mail foi alterado; solicite um novo código para o e-mail corrente.', true);
      } else {
        setRegistrationBusy(false);
      }
    });
    requestRegistrationButton.addEventListener('click', function () {
      if (registrationBusy) return;
      var profile = registrationProfile();
      if (!profile) return;
      if (!client || !client.isEnabled || typeof client.requestRegistrationCode !== 'function' || typeof client.registerAccount !== 'function') return say('Cadastro não configurado nesta cópia.', true);
      var e = ++epoch;
      setRegistrationBusy(true); say('Processando a solicitação de código…');
      return Promise.resolve(client.requestRegistrationCode(profile.email)).then(function () { if (current(e)) { registrationRequested = true; registrationRequestedEmail = profile.email; setRegistrationBusy(false); say('Solicitação registrada para este e-mail. O código será validado ao criar o cadastro.'); } }).catch(function (x) { if (current(e)) { setRegistrationBusy(false); say('Não foi possível processar a solicitação: ' + errorText(x), true); } });
    });
    createAccountButton.addEventListener('click', function () {
      if (registrationBusy) return;
      var profile = registrationProfile();
      if (!profile) return;
      if (!registrationRequested || registrationRequestedEmail !== profile.email) return say('Solicite um novo código para o e-mail corrente antes de criar o cadastro.', true);
      var code = text(registerForm.elements.registrationCode.value, 12).replace(/\s/g, '');
      if (!/^\d{6}$/.test(code)) return say('Informe o código de cadastro com 6 dígitos; ele será validado ao criar o cadastro.', true);
      if (!client || !client.isEnabled || typeof client.registerAccount !== 'function') return say('Cadastro não configurado nesta cópia.', true);
      var e = ++epoch;
      setRegistrationBusy(true); say('Criando seu cadastro…');
      pendingCertificateConsents = { issue: registerForm.elements.certificateIssueConsent.checked, display: registerForm.elements.certificateDisplayConsent.checked };
      return Promise.resolve(client.registerAccount(profile.email, code, profile, registerForm.elements.saveProgress.checked, registerForm.elements.materialsOptIn.checked)).then(function (r) { if (current(e)) { setRegistrationBusy(false); activateAccount(r, true, registerForm.elements.saveProgress.checked); } }).catch(function (x) { if (current(e)) { pendingCertificateConsents = null; setRegistrationBusy(false); say('Não foi possível concluir o cadastro: ' + errorText(x), true); } });
    });
    registerForm.addEventListener('submit', function (event) { event.preventDefault(); say('Escolha “Enviar código” ou “Criar cadastro”.', true); });
    loginForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var email = text(loginForm.elements.email.value, 254).toLowerCase(), code = text(loginForm.elements.code.value, 12).replace(/\s/g, '');
      if (!validEmail(email)) return say('Confira o endereço de e-mail.', true);
      if (!client || !client.isEnabled || typeof client.requestEmailCode !== 'function' || typeof client.confirmEmailCode !== 'function') return say('Login não configurado nesta cópia.', true);
      var e = ++epoch;
      if (!/^\d{6}$/.test(code)) { say('Enviando o código de login…'); return Promise.resolve(client.requestEmailCode(email)).then(function () { if (current(e)) { loginRequestedEmail = email; say('Código de login enviado para este e-mail. Digite os 6 dígitos e envie novamente.'); } }).catch(function (x) { if (current(e)) say('Não foi possível enviar o código: ' + errorText(x), true); }); }
      if (!loginRequestedEmail || loginRequestedEmail !== email) return say('Solicite um novo código para o e-mail corrente antes de entrar.', true);
      say('Validando o código de login…');
      Promise.resolve(client.confirmEmailCode(email, code)).then(function (r) { if (current(e)) activateAccount(r, false, false); }).catch(function (x) { if (current(e)) say('Código de login não validado: ' + errorText(x), true); });
    });
    loginForm.elements.email.addEventListener('input', function () {
      var email = text(loginForm.elements.email.value, 254).toLowerCase();
      if (loginRequestedEmail && loginRequestedEmail !== email) {
        loginRequestedEmail = '';
        say('O e-mail foi alterado; solicite um novo código para o e-mail corrente.', true);
      }
    });
    panel.querySelector('[data-action="save-progress"]').addEventListener('click', function () { if (consentWritePending) return say('Aguarde a confirmação da escolha em andamento.', true); var e = epoch, checkbox = panel.querySelector('[data-save-progress]'), consent = checkbox.checked, accountState = client && typeof client.getAccountState === 'function' ? obj(client.getAccountState()) : {}; if (!client || typeof client.setConsentPreferences !== 'function') return say('Preferência de salvamento não configurada nesta cópia.', true); if (typeof accountState.newsConsent !== 'boolean') accountState.newsConsent = panel.querySelector('[data-news]').checked; var newsConsent = accountState.newsConsent; say('Salvando sua preferência de andamento…'); enqueueConsentWrite(e, function () { return client.setConsentPreferences(consent, newsConsent); }).then(function (result) { if (result && result.stale) return; if (!result || result.saved !== true || result.saveProgressConsent !== consent || result.newsConsent !== newsConsent) throw new Error('O servidor não confirmou exatamente as preferências de salvamento e novidades.'); if (current(e)) { if (consent) coordinator.optIn(); else coordinator.optOut(true); emitAccessMode('account', accountIdentity, false, consent); say(consent ? 'Salvamento de andamento confirmado pelo servidor.' : 'Salvamento de andamento revogado pelo servidor.'); } }).catch(function (x) { if (current(e)) { checkbox.checked = !consent; say('Preferência de salvamento não salva: ' + errorText(x), true); } }); });
    panel.querySelector('[data-action="save-news"]').addEventListener('click', function () { if (consentWritePending) return say('Aguarde a confirmação da escolha em andamento.', true); var e = epoch, consent = panel.querySelector('[data-news]').checked, accountState = client && typeof client.getAccountState === 'function' ? obj(client.getAccountState()) : {}; if (!client || typeof client.setConsentPreferences !== 'function') return say('Preferência não configurada nesta cópia.', true); if (typeof accountState.saveProgressConsent !== 'boolean') return say('A preferência de salvamento não está disponível.', true); var saveConsent = accountState.saveProgressConsent; say('Salvando sua preferência…'); enqueueConsentWrite(e, function () { return client.setConsentPreferences(saveConsent, consent); }).then(function (result) { if (result && result.stale) return; if (!result || result.saved !== true || result.saveProgressConsent !== saveConsent || result.newsConsent !== consent) throw new Error('O servidor não confirmou exatamente as preferências de salvamento e novidades.'); if (current(e)) say(consent ? 'Autorização registrada.' : 'Autorização removida.'); }).catch(function (x) { if (current(e)) say('Preferência não salva: ' + errorText(x), true); }); });
    panel.querySelector('[data-action="save-certificate-issue"]').addEventListener('click', function () { if (consentWritePending) return say('Aguarde a confirmação da escolha em andamento.', true); var e = epoch, consent = panel.querySelector('[data-certificate-issue]').checked; if (!client || typeof client.setCertificateConsent !== 'function') return say('Consentimento de emissão não configurado nesta cópia.', true); say('Salvando consentimento de emissão…'); enqueueConsentWrite(e, function () { return client.setCertificateConsent(consent); }).then(function (result) { if (result && result.stale) return; if (!validateCertificateConsent(result, consent)) throw new Error('O servidor não confirmou o consentimento de emissão.'); if (current(e)) say(consent ? 'Consentimento de emissão confirmado pelo servidor.' : 'Consentimento de emissão revogado pelo servidor.'); }).catch(function (x) { if (current(e)) { panel.querySelector('[data-certificate-issue]').checked = !consent; say('Consentimento de emissão não salvo: ' + errorText(x), true); } }); });
    panel.querySelector('[data-action="save-certificate-display"]').addEventListener('click', function () { if (consentWritePending) return say('Aguarde a confirmação da escolha em andamento.', true); var e = epoch, consent = panel.querySelector('[data-certificate-display]').checked; if (!client || typeof client.setCertificateDisplayConsent !== 'function') return say('Consentimento de exibição não configurado nesta cópia.', true); say('Salvando consentimento de exibição…'); enqueueConsentWrite(e, function () { return client.setCertificateDisplayConsent(consent); }).then(function (result) { if (result && result.stale) return; if (!validateCertificateDisplayConsent(result, consent)) throw new Error('O servidor não confirmou o consentimento de exibição.'); if (current(e)) say(consent ? 'Consentimento de exibição confirmado pelo servidor.' : 'Consentimento de exibição revogado pelo servidor.'); }).catch(function (x) { if (current(e)) { panel.querySelector('[data-certificate-display]').checked = !consent; say('Consentimento de exibição não salvo: ' + errorText(x), true); } }); });
    panel.querySelector('[data-action="retry-certificate-consents"]').addEventListener('click', function () { if (consentWritePending) return say('Aguarde a confirmação da escolha em andamento.', true); if (!pendingCertificateConsents) return say('Não há consentimentos de certificado pendentes.', true); processCertificateConsents(epoch); });
    panel.querySelector('[data-action="logout"]').addEventListener('click', function () { clearSession('Você saiu da conta. Você pode continuar estudando ou entrar novamente.'); });
    o.onSaved = function (r) { if (r && r.saved === true) say(r.restored === true ? 'Andamento recuperado da conta.' : 'Andamento salvo na conta.'); };
    return { coordinator: coordinator, panel: panel, access: null, destroy: function () { if (destroyed) return; destroyed = true; epoch += 1; coordinator.close(); panel.remove(); } };
  }
  return { FRONTS: FRONTS, LEGACY_SESSION_KEY: LEGACY_SESSION_KEY, ACCESS_KEY_PREFIX: ACCESS_KEY_PREFIX, courseId: courseId, sanitizeProfile: sanitizeProfile, validProfile: validProfile, hasGenuineLearningState: hasGenuineLearningState, mergeRemoteFlags: mergeRemoteFlags, accessStore: accessStore, createCoordinator: createCoordinator, mount: mount };
});
