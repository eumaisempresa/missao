(() => {
  'use strict';

  const STORAGE_KEY = 'euplus.missao.progress.v1';
  const MIN_BOOK_CHARS = EUPlusProgress.MIN_BOOK_CHARS;
  const MIN_ASSESSMENT_CHARS = EUPlusProgress.MIN_ASSESSMENT_CHARS;
  const app = document.getElementById('app');
  const saveStatus = document.getElementById('save-status');
  let courses = [];
  // O conteúdo é aberto; cadastro/sincronização são opcionais e dependem de backend comprovado.
  const CERTIFICATE_BACKEND_AVAILABLE = true;
  let accessMode = 'temporary';
  let accountIdentity = null;
  // Invalida operações de conta pendentes após logout ou troca de identidade.
  let identityEpoch = 0;
  let renderGeneration = 0;
  let pendingRouteFocusHash = location.hash && location.hash !== '#trilha' ? location.hash : null;
  let state = emptyState();
  // Credenciais de revogação são entregues somente em memória. Nunca entram no
  // progresso, exportação, URL, telemetria ou mensagens de diagnóstico.
  let privateRevocationCredentials = [];

  const TEMPORARY_PROGRESS_WARNING = 'Seu progresso ainda não está sendo salvo na sua conta. Se fechar ou recarregar esta página, as respostas podem se perder.';

  const CONTRIBUTION_MESSAGE = 'Você recebeu aqui conteúdo de qualidade, do tipo que normalmente custaria alto. Nós disponibilizamos para você crescer, com o EU+ ao seu lado, sem colocar preço no valor do seu desenvolvimento. Se a gratidão pelo que aprendeu te move, faça uma contribuição voluntária pelo link. E compartilhe e divulgue nossas trilhas de formação, para que outras pessoas também recebam.';

  function emptyState() {
    return { modules: {}, books: {}, assessments: {}, certificates: {}, profile: {}, journey: {} };
  }

  function persist(message) {
    if (accessMode === 'account') {
      // Progresso de conta só é persistido pelo servidor após consentimento e confirmação.
      // A chave histórica local não é associada a uma identidade verificada: não ler nem gravar nela.
      saveStatus.textContent = message || 'Andamento atualizado neste navegador; aguardando confirmação da conta.';
    } else {
      saveStatus.textContent = accessMode === 'account' ? 'Andamento associado à conta somente após confirmação da sincronização.' : `Conteúdo aberto. ${TEMPORARY_PROGRESS_WARNING}`;
    }
    dispatchLearningChange('persist');
  }


  const LEARNING_SECTIONS = ['modules', 'books', 'assessments', 'certificates', 'profile', 'journey'];

  function cloneLearningState(value) { return JSON.parse(JSON.stringify(value)); }
  function isLearningSection(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function validateLearningState(snapshot) {
    return snapshot !== null && typeof snapshot === 'object' && !Array.isArray(snapshot)
      && LEARNING_SECTIONS.every((section) => Object.prototype.hasOwnProperty.call(snapshot, section) && isLearningSection(snapshot[section]));
  }
  // Shared/legacy localStorage copies are never attributable to a verified identity.

  function dispatchLearningChange(source, requiresConsent = false) {
    window.dispatchEvent(new CustomEvent('euplus:learning-change', {
      detail: { source, requiresConsent }
    }));
  }

  function getLearningState() {
    const snapshot = {};
    LEARNING_SECTIONS.forEach((section) => { snapshot[section] = cloneLearningState(state[section] || {}); });
    return snapshot;
  }

  function replaceLearningState(snapshot, isCurrent) {
    if (typeof isCurrent === 'function' && !isCurrent()) return false;
    if (!validateLearningState(snapshot)) return false;
    let nextState;
    try {
      nextState = { ...emptyState(), ...cloneLearningState(snapshot) };
    } catch (error) {
      saveStatus.textContent = 'O navegador não conseguiu restaurar os dados. O estado atual foi preservado.';
      return false;
    }
    if (typeof isCurrent === 'function' && !isCurrent()) return false;
    state = nextState;
    render();
    return true;
  }

  function el(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  }

  function link(label, href, className = 'button button-secondary') {
    const a = el('a', className, label);
    a.href = href;
    return a;
  }

  function actionButton(label, className, callback) {
    const button = el('button', className, label);
    button.type = 'button';
    button.addEventListener('click', callback);
    return button;
  }
  function validRevocationCredential(value) {
    return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value.trim());
  }
  function issuedRevocationCredential(result) {
    if (!result || typeof result !== 'object') return '';
    const certificate = result.certificate && typeof result.certificate === 'object' ? result.certificate : {};
    const issued = result.issued && typeof result.issued === 'object' ? result.issued : {};
    const token = [result.displayRevocationToken, result.revocationToken, result.revocationCredential,
      issued.displayRevocationToken, issued.revocationToken, issued.revocationCredential,
      certificate.displayRevocationToken, certificate.revocationToken, certificate.revocationCredential]
      .find(validRevocationCredential);
    return token ? token.trim().toLowerCase() : '';
  }
  function rememberRevocationCredential(result) {
    const tokens = [];
    const token = issuedRevocationCredential(result);
    if (token) tokens.push(token);
    if (Array.isArray(result?.revocationTokens)) result.revocationTokens.forEach((value) => {
      if (validRevocationCredential(value)) tokens.push(value.trim().toLowerCase());
    });
    tokens.forEach((value) => { if (!privateRevocationCredentials.includes(value)) privateRevocationCredentials.push(value); });
    return tokens.length > 0;
  }
  function currentIdentityContext() {
    const client = certificateClient();
    const session = client && typeof client.hasSession === 'function' ? client.hasSession() === true : false;
    return { epoch: identityEpoch, generation: renderGeneration, mode: accessMode, identity: accountIdentity, session };
  }
  function isCurrentIdentityContext(context) {
    return Boolean(context && context.epoch === identityEpoch
      && context.generation === renderGeneration
      && context.mode === accessMode && context.identity === accountIdentity
      && context.session === currentIdentityContext().session);
  }
  function receiveCertificateIssueResult(result, courseId, issuedForIdentity, issuedAtEpoch) {
    if (issuedAtEpoch !== undefined && issuedAtEpoch !== identityEpoch) return false;
    if (issuedForIdentity && (accessMode !== 'account' || issuedForIdentity !== accountIdentity)) return false;
    if (!result || result.issued !== true) return false;
    const remembered = rememberRevocationCredential(result);
    if (remembered && location.hash.startsWith('#certificado/')) refreshPrivateCredentialPanel();
    return remembered;
  }
  function refreshPrivateCredentialPanel() {
    const current = document.querySelector('.private-credential-panel');
    if (current) current.replaceWith(privateCredentialPanel());
  }
  function copyPrivateCredential(token, status) {
    if (!validRevocationCredential(token)) return;
    if (window.navigator.clipboard?.writeText) {
      window.navigator.clipboard.writeText(token).then(() => { status.textContent = 'Credencial copiada. Guarde-a em local privado.'; })
        .catch(() => { status.textContent = 'Não foi possível copiar automaticamente; use o botão de baixar.'; });
      return;
    }
    window.prompt('Copie a credencial privada e guarde-a em local privado:', token);
    status.textContent = 'Credencial pronta para copiar. Não a publique.';
  }
  function downloadPrivateCredential(token, status) {
    if (!validRevocationCredential(token)) return;
    const url = URL.createObjectURL(new Blob([`${token}\n`], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'euplus-credencial-revogacao.txt';
    anchor.click();
    URL.revokeObjectURL(url);
    status.textContent = 'Credencial baixada. Guarde o arquivo em local privado e não o compartilhe.';
  }
  function privateCredentialPanel() {
    const section = el('section', 'panel private-credential-panel no-print');
    section.setAttribute('aria-labelledby', 'private-credential-title');
    const title = el('h2', '', 'Revogar exibição pública de certificados');
    title.id = 'private-credential-title';
    section.append(title, el('p', '', 'A credencial abaixo é privada e não é salva no andamento desta trilha. Usá-la revoga a exibição pública dos certificados associados, sem apagar o certificado nem seu registro. Ela pode ser usada sem sessão após a limpeza do vínculo.'), el('p', 'field-help', 'Guarde a credencial em local privado. Não a publique nem a inclua em cópias de progresso.'));
    const status = el('p', 'status-line');
    status.setAttribute('role', 'status');
    const reveal = el('div', 'private-credential-reveal');
    privateRevocationCredentials.forEach((token, index) => {
      const item = el('div', 'private-credential-item');
      const code = el('code', 'private-credential-value', token);
      code.setAttribute('aria-label', `Credencial privada de revogação ${index + 1}`);
      item.append(code, actionButton('Copiar credencial', 'button button-secondary', () => copyPrivateCredential(token, status)), actionButton('Baixar credencial', 'button button-secondary', () => downloadPrivateCredential(token, status)));
      reveal.appendChild(item);
    });
    if (!privateRevocationCredentials.length) reveal.append(el('p', 'field-help', 'Nenhuma credencial está sendo exibida nesta tela. Ela só aparece após uma emissão que a devolva explicitamente.'));
    const label = el('label', 'field-label', 'Credencial privada para usar depois');
    label.htmlFor = 'revocation-credential-input';
    const input = el('input', 'text-input');
    input.id = label.htmlFor;
    input.type = 'password';
    input.autocomplete = 'off';
    input.maxLength = 64;
    input.spellcheck = false;
    const revoke = actionButton('Revogar exibição pública', 'button button-secondary', () => {
      const token = input.value.trim();
      if (!validRevocationCredential(token)) { status.textContent = 'Informe uma credencial privada válida de 64 caracteres hexadecimais.'; input.focus(); return; }
      const handler = window.EUPlusCertificateRevocationClient;
      const revokeByToken = handler && (typeof handler.revokeCertificateDisplayByToken === 'function' ? handler.revokeCertificateDisplayByToken : handler.revokeByToken);
      if (typeof revokeByToken !== 'function') { status.textContent = 'A integração de revogação não está disponível; a credencial não foi enviada.'; return; }
      revoke.disabled = true;
      Promise.resolve(revokeByToken.call(handler, token)).then((result) => {
        status.textContent = result && result.revoked === true ? 'Exibição pública revogada.' : 'A credencial não foi aceita; nada foi alterado.';
      }).catch(() => { status.textContent = 'Não foi possível revogar agora; a credencial não foi registrada nesta página.'; })
        .finally(() => { revoke.disabled = false; input.value = ''; });
    });
    section.append(reveal, label, input, revoke, status);
    return section;
  }
  function hasFullName(value) {
    return String(value || '').trim().split(/\s+/).filter(Boolean).length >= 2;
  }
  function certificateClient() {
    return window.EUPlusCertificateClient && typeof window.EUPlusCertificateClient.getCourseCertificationStatus === 'function'
      ? window.EUPlusCertificateClient : null;
  }

  function assessmentClient() {
    const client = window.EUPlusAssessmentClient || window.EUPlusCertificateClient;
    return client && typeof client.getFinalAssessment === 'function'
      && typeof client.startFinalAssessment === 'function'
      && typeof client.submitFinalAssessment === 'function' ? client : null;
  }

  function officialAssessmentContent(result) {
    return result && typeof result === 'object' && !Array.isArray(result)
      && result.available === true && result.mode === 'legacy_written'
      && Array.isArray(result.rubric) ? result : null;
  }

  function hasOfficialFinalAssessmentProof(certification) {
    const assessment = certification && certification.finalAssessment;
    return Boolean(certification && typeof certification === 'object' && !Array.isArray(certification)
      && typeof certification.courseId === 'string'
      && certification.eligible === true
      && certification.certificateConsent === true
      && assessment && typeof assessment === 'object' && !Array.isArray(assessment)
      && assessment.submitted === true
      && assessment.complete === true
      && assessment.passed === true
      && typeof assessment.score === 'number'
      && Number.isFinite(assessment.score)
      && assessment.score >= 70 && assessment.score <= 100);
  }

  function isSuccessfulCertificateResponse(certificate) {
    if (!certificate || typeof certificate !== 'object' || Array.isArray(certificate)) return false;
    const allowedKeys = new Set(['issued', 'replayed', 'printedName', 'verificationCode', 'issuedAt', 'displayRevocationToken', 'operationalLink']);
    if (Object.keys(certificate).some((key) => !allowedKeys.has(key))) return false;
    const displayToken = certificate.displayRevocationToken;
    const validDisplayToken = displayToken === undefined || displayToken === null || (typeof displayToken === 'string' && (!displayToken.trim() || /^[a-f0-9]{64}$/i.test(displayToken.trim())));
    return Boolean(certificate && typeof certificate === 'object' && !Array.isArray(certificate)
      && certificate.issued === true
      && (certificate.replayed === undefined || typeof certificate.replayed === 'boolean')
      && (certificate.operationalLink === undefined || typeof certificate.operationalLink === 'string')
      && !certificate.error
      && typeof certificate.verificationCode === 'string' && certificate.verificationCode.trim()
      && typeof certificate.issuedAt === 'string' && certificate.issuedAt.trim() && Number.isFinite(Date.parse(certificate.issuedAt))
      && typeof certificate.printedName === 'string' && certificate.printedName.trim()
      && validDisplayToken);
  }

  function isPersistedCertificateConsent(result, consent = true) {
    return Boolean(result && typeof result === 'object' && !Array.isArray(result)
      && result.saved === true
      && result.certificateConsent === consent
      && result.certificateIssueConsent === consent);
  }

  function isPersistedCertificateDisplayConsent(result, consent) {
    return Boolean(result && typeof result === 'object' && !Array.isArray(result)
      && result.saved === true
      && result.certificateDisplayConsent === consent
      && Array.isArray(result.revocationTokens));
  }

  function officialAssessmentStart(result, course) {
    const response = result && typeof result === 'object' && !Array.isArray(result) ? result : null;
    const token = response && typeof response.attemptToken === 'string' ? response.attemptToken.trim() : '';
    return Boolean(response && response.started === true
      && /^[a-f0-9]{64}$/i.test(token)
      && response.mode === 'legacy_written'
      && Number(response.minTextChars) >= MIN_ASSESSMENT_CHARS
      && Number(response.minJustificationChars) >= EUPlusProgress.ASSESSMENT_JUSTIFICATION_MIN_CHARS
      && course && course.final_assessment && Array.isArray(course.final_assessment.rubric));
  }

  function officialAssessmentSubmission(result) {
    return Boolean(result && typeof result === 'object' && !Array.isArray(result)
      && result.submitted === true
      && typeof result.passed === 'boolean'
      && typeof result.score === 'number' && Number.isFinite(result.score) && result.score >= 0 && result.score <= 100);
  }

  function minimumRubricSelections(count) {
    return Math.ceil(count * 0.7);
  }

  function contributionInvitation() {
    const section = el('section', 'contribution-panel');
    section.setAttribute('aria-label', 'Contribuição voluntária e compartilhamento');
    section.appendChild(el('p', 'contribution-message', CONTRIBUTION_MESSAGE));
    const actions = el('div', 'contribution-actions');
    const contribute = link('Contribuição voluntária', 'https://www.asaas.com/000/c/sn1pse2obv3fpi7w', 'button button-primary');
    const note = el('p', 'contribution-link-note', 'A contribuição é opcional e não condiciona acesso, andamento ou certificado.');
    note.id = 'contribution-link-note';
    contribute.setAttribute('aria-describedby', note.id);
    const status = el('p', 'status-line');
    status.setAttribute('role', 'status');
    const share = actionButton('Compartilhar esta trilha', 'button button-primary', async () => {
      const url = `${window.location.origin}${window.location.pathname}`;
      try {
        if (window.navigator.share) {
          await window.navigator.share({ title: document.title, text: CONTRIBUTION_MESSAGE, url });
          status.textContent = 'Obrigado por compartilhar as trilhas EU+.';
          return;
        }
        if (window.navigator.clipboard?.writeText) {
          await window.navigator.clipboard.writeText(url);
          status.textContent = 'Link da trilha copiado; compartilhe com quem possa se interessar.';
          return;
        }
        window.prompt('Copie o link da trilha para compartilhar:', url);
        status.textContent = 'Link da trilha pronto para copiar.';
      } catch (error) {
        status.textContent = error?.name === 'AbortError'
          ? 'Compartilhamento cancelado.'
          : 'Não foi possível compartilhar agora. Tente copiar o endereço da página.';
      }
    });
    actions.append(contribute, share);
    section.append(actions, note, status);
    return section;
  }

  function sectionHeading(eyebrow, title, copy) {
    const header = el('div', 'section-head');
    const lead = document.createElement('div');
    lead.append(el('p', 'eyebrow', eyebrow), el('h2', '', title));
    header.appendChild(lead);
    if (copy) header.appendChild(el('p', '', copy));
    return header;
  }

  function courseById(id) {
    return courses.find((course) => course.course_id === id);
  }

  function moduleState(courseId, moduleNumber) {
    return state.modules[courseId]?.[String(moduleNumber)] || {};
  }

  function ensureObject(parent, key, childKey) {
    if (!parent[key] || typeof parent[key] !== 'object') parent[key] = {};
    if (childKey && (!parent[key][childKey] || typeof parent[key][childKey] !== 'object')) parent[key][childKey] = {};
    return childKey ? parent[key][childKey] : parent[key];
  }

  function bookValue(courseId, moduleNumber) {
    return state.books[courseId]?.[String(moduleNumber)] || '';
  }

  function courseProgress(course) {
    return EUPlusProgress.courseProgress(course, state);
  }

  function hasLearnerProgress() {
    return ['modules', 'books', 'assessments'].some((key) => Object.values(state[key] || {}).some((entry) => {
      if (typeof entry === 'string') return entry.trim().length > 0;
      return entry && typeof entry === 'object' && Object.keys(entry).length > 0;
    }));
  }

  function nextPendingStep() {
    if (!hasLearnerProgress()) return null;
    for (const course of courses) {
      const progress = courseProgress(course);
      if (progress.complete) continue;
      for (const module of course.modules) {
        const passed = moduleState(course.course_id, module.number).passed === true;
        if (!passed) {
          return { href: `#curso/${course.course_id}/modulo/${module.number}`, title: `${course.title} · módulo ${module.number}` };
        }
      }
      if (!progress.assessment) return { href: `#prova/${course.course_id}`, title: `${course.title} · mini-prova` };
    }
    return { href: '#volume', title: 'volume final da trilha' };
  }

  function progressBar(value, label) {
    const wrapper = el('div', 'progress-wrap');
    const track = el('div', 'progress-track');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', label);
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.setAttribute('aria-valuenow', String(value));
    const fill = el('div', 'progress-fill');
    fill.style.width = `${value}%`;
    track.appendChild(fill);
    wrapper.appendChild(track);
    return wrapper;
  }

  function setMain(content) {
    app.replaceChildren(content);
    if (['#euplus-sync-root', '#acesso'].includes(location.hash)) {
      const accessRoot = document.getElementById('euplus-sync-root');
      if (accessRoot) {
        accessRoot.scrollIntoView({ block: 'start', behavior: 'instant' });
        accessRoot.setAttribute('tabindex', '-1');
        accessRoot.focus({ preventScroll: true });
        pendingRouteFocusHash = null;
        return;
      }
      if (!content.classList.contains('loading-panel')) {
        app.focus({ preventScroll: true });
        pendingRouteFocusHash = null;
      }
      return;
    }
    if (location.hash && location.hash !== '#trilha') app.scrollIntoView({ block: 'start', behavior: 'smooth' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
    if (pendingRouteFocusHash === location.hash && !content.classList.contains('loading-panel')) {
      app.focus({ preventScroll: true });
      pendingRouteFocusHash = null;
    }
  }

  function renderHome() {
    const page = document.createElement('div');
    const hero = el('section', 'hero');
    const inner = el('div', 'hero-inner');
    const heroCopy = document.createElement('div');
    heroCopy.append(
      el('p', 'eyebrow', 'EU+ MISSÃO · PROPÓSITO · LEGADO'),
      el('h1', '', 'Mais propósito. Mais contribuição. Mais legado.'),
      el('p', 'hero-intro', 'Uma trilha prática para transformar propósito em contribuição: escute pessoas, construa uma narrativa responsável, compartilhe conteúdo útil e prepare sua missão para continuar ao longo do tempo.'),
    );
    const actions = el('div', 'hero-actions');
    const continueStep = nextPendingStep();
    if (continueStep) {
      actions.append(link('Continuar de onde parei →', continueStep.href, 'button button-primary'));
      actions.appendChild(el('span', 'progress-label continue-hint', `Próxima etapa: ${continueStep.title}`));
    }
    actions.append(link('Começar pelo Curso 1 →', `#curso/${courses[0].course_id}`, continueStep ? 'button button-dark' : 'button button-primary'), actionButton('Ver os 10 cursos', 'button button-dark', () => document.getElementById('lista-cursos')?.scrollIntoView({ behavior: 'smooth' })));
    heroCopy.appendChild(actions);
    const totalPassed = courses.reduce((sum, course) => sum + courseProgress(course).modules, 0);
    const totalModules = courses.reduce((sum, course) => sum + course.modules.length, 0);
    const finishedCourses = courses.filter((course) => courseProgress(course).complete).length;
    const stat = el('aside', 'hero-stat');
    stat.setAttribute('aria-label', 'Resumo da jornada');
    stat.append(el('strong', '', '10'), el('span', '', 'cursos para desenvolver propósito, conteúdo responsável e continuidade institucional'), el('small', '', `${finishedCourses} de 10 cursos com atividades locais concluídas · ${totalPassed} de ${totalModules} testes respondidos corretamente`));
    inner.append(heroCopy, stat);
    hero.appendChild(inner);
    page.appendChild(hero);

    const summary = el('section', 'overview-panel');
    const overviewTop = el('div', 'overview-top');
    const totalText = el('strong', '', `${totalPassed} de ${totalModules} testes de módulo aprovados`);
    const percent = totalModules ? Math.round((totalPassed / totalModules) * 100) : 0;
    overviewTop.append(totalText, el('span', '', `${percent}% da trilha`));
    summary.append(overviewTop, progressBar(percent, 'Progresso total dos testes de módulo'), el('p', 'progress-label', 'Cada curso inclui uma mini-prova aplicada. A emissão de certificados depende de cadastro autenticado, consentimento explícito e avaliação final oficial.'));
    page.appendChild(summary);

    const content = el('div', 'content-wrap');
    content.id = 'lista-cursos';
    content.appendChild(sectionHeading('O PERCURSO', 'Do propósito ao legado que permanece', 'A trilha conecta propósito e escuta, impacto, narrativa, curadoria, produção de conteúdo, comunidade, governança, sustentabilidade institucional e legado. Siga a sequência ou comece pelo desafio mais relevante para sua missão.'));
    const grid = el('div', 'course-grid');
    courses.forEach((course, index) => {
      const progress = courseProgress(course);
      const card = el('article', 'course-card');
      card.setAttribute('role', 'link');
      card.tabIndex = 0;
      const courseHref = `#curso/${course.course_id}`;
      const openCourse = (event) => {
        if (event.target.closest('a, button')) return;
        window.location.hash = courseHref;
      };
      card.addEventListener('click', openCourse);
      card.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          window.location.hash = courseHref;
        }
      });
      const top = el('div', 'course-card-top');
      top.append(el('span', 'course-number', `CURSO ${String(index + 1).padStart(2, '0')} · ${course.modules.length} MÓDULOS`), el('span', 'pill', progress.complete ? 'Concluído' : `${progress.modules}/${progress.total} testes`));
      card.append(top, el('h3', '', course.title), el('p', '', course.summary));
      const mini = el('div', 'progress-mini');
      const activityStatus = progress.complete ? 'Atividades concluídas. Consulte os requisitos para emissão do certificado.' : `${progress.books}/7 atividades do Book · mini-prova ${progress.assessment ? 'concluída' : 'pendente'}`;
      mini.append(progressBar(Math.round(progress.modules / progress.total * 100), `Progresso em ${course.title}`), el('p', 'progress-label', activityStatus));
      card.append(mini, link(progress.complete ? 'Revisar curso' : 'Abrir curso →', courseHref, 'button button-secondary'));
      grid.appendChild(card);
    });
    content.appendChild(grid);

    const steps = el('section', 'learning-steps');
    [['01 · Escute','Compreenda o propósito, as pessoas e o contexto da contribuição.'],['02 · Compartilhe','Transforme suas ideias em conteúdo responsável e relações de confiança.'],['03 · Preserve','Registre aprendizados e prepare a continuidade e o legado da missão.']].forEach(([title, copy]) => {
      const card = el('article', 'step-card');
      card.append(el('strong', '', title), el('p', '', copy));
      steps.appendChild(card);
    });
    content.appendChild(steps);
    page.appendChild(content);
    setMain(page);
  }

  function renderCourse(course) {
    const progress = courseProgress(course);
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.append(el('p', 'eyebrow', `EU+ MISSÃO · ${course.course_id.replace('curso-', 'CURSO ')}`), el('h1', '', course.title), el('p', '', course.summary), el('p', '', course.objective));
    const meta = el('div', 'course-meta');
    meta.append(el('span', 'pill', '7 módulos'), el('span', 'pill', '1 teste por módulo'), el('span', 'pill', 'Book preenchível'), el('span', 'pill', 'Mini-prova aplicada'));
    heading.appendChild(meta);
    const actions = el('div', 'heading-actions no-print');
    actions.append(link('Abrir o Book do curso', `#book/${course.course_id}`), link(progress.complete ? 'Ver certificado' : 'Requisitos do certificado', `#certificado/${course.course_id}`), link('Voltar à trilha', '#trilha'));
    heading.appendChild(actions);
    page.appendChild(heading);

    const wrap = el('div', 'content-wrap narrow');
    const percent = Math.round(progress.modules / progress.total * 100);
    const summary = el('section', 'panel');
    summary.append(el('div', 'overview-top'), progressBar(percent, `Progresso em ${course.title}`), el('p', 'progress-label', `${progress.modules} de 7 testes aprovados · ${progress.books} de 7 atividades do Book preenchidas · mini-prova ${progress.assessment ? 'concluída' : 'pendente'}`));
    wrap.appendChild(summary);
    wrap.appendChild(sectionHeading('SETE PASSOS', 'Escolha um módulo e aplique à sua missão', 'Leia a microaula, experimente a atividade e responda ao teste. Suas anotações ficam no Book deste curso.'));
    const list = el('div', 'module-list');
    course.modules.forEach((module) => {
      const passed = moduleState(course.course_id, module.number).passed;
      const card = el('article', `module-card${passed ? ' is-done' : ''}`);
      card.append(el('span', 'module-index', passed ? '✓' : String(module.number)));
      const info = document.createElement('div');
      info.append(el('h3', '', module.title), el('p', '', module.outcome));
      card.append(info, link(passed ? 'Revisar módulo' : 'Abrir módulo →', `#curso/${course.course_id}/modulo/${module.number}`, 'button button-secondary'));
      list.appendChild(card);
    });
    wrap.appendChild(list);
    const assessment = el('section', 'assessment-card');
    assessment.append(el('p', 'eyebrow', 'FECHAMENTO DO CURSO'), el('h2', '', course.final_assessment.title), el('p', '', course.final_assessment.challenge), el('p', '', 'A mini-prova integra os aprendizados à sua missão: registre uma decisão, prática ou plano e revise-o pelos critérios apresentados.'));
    assessment.appendChild(link(progress.assessment ? 'Revisar mini-prova' : 'Fazer mini-prova aplicada →', `#prova/${course.course_id}`, 'button button-secondary'));
    wrap.appendChild(assessment);
    page.appendChild(wrap);
    setMain(page);
  }

  function renderModule(course, module) {
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.append(el('p', 'eyebrow', `${course.title} · MÓDULO ${module.number} DE 7`), el('h1', '', module.title), el('p', '', module.outcome));
    const actions = el('div', 'heading-actions no-print');
    actions.append(link('← Voltar ao curso', `#curso/${course.course_id}`), link('Abrir Book', `#book/${course.course_id}`));
    heading.appendChild(actions);
    page.appendChild(heading);

    const wrap = el('div', 'content-wrap');
    const layout = el('div', 'module-layout');
    const main = el('article', 'panel lesson-copy');
    main.append(el('p', 'eyebrow', 'MICROAULA'), el('h2', '', 'Uma prática para fortalecer sua missão'));
    module.lesson.split(/\n\s*\n/).filter(Boolean).forEach((paragraph) => main.appendChild(el('p', '', paragraph)));
    const activity = el('section', 'callout');
    activity.append(el('h3', '', 'Experimente agora'), el('p', '', module.activity));
    main.appendChild(activity);
    if (Array.isArray(module.references) && module.references.length) {
      const references = el('section', 'reference-panel');
      references.appendChild(el('h3', '', 'Fontes oficiais para consulta'));
      const referenceList = el('ul', 'reference-list');
      module.references.forEach((reference) => {
        try {
          const url = new URL(reference.url);
          if (url.protocol !== 'https:') return;
          const item = document.createElement('li');
          const anchor = el('a', 'reference-link', reference.label || url.hostname);
          anchor.href = url.href;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          item.appendChild(anchor);
          if (reference.description) item.appendChild(el('p', 'field-help', reference.description));
          referenceList.appendChild(item);
        } catch (error) {
          return;
        }
      });
      if (referenceList.childElementCount) references.appendChild(referenceList);
      if (referenceList.childElementCount) main.appendChild(references);
    }
    const bookLabel = el('label', 'field-label', 'Registre no Book deste curso');
    const bookHelp = el('p', 'field-help', `A resposta fica neste dispositivo durante o modo temporário. ${TEMPORARY_PROGRESS_WARNING} A conta só poderá salvar o progresso depois que a integração estiver ativa e testada, com seu consentimento. Para contar como atividade concluída, registre ao menos ${MIN_BOOK_CHARS} caracteres; você pode editar depois e imprimir ou salvar o Book em PDF.`);
    const bookArea = el('textarea', 'text-area');
    bookArea.id = 'book-answer';
    bookArea.value = bookValue(course.course_id, module.number);
    bookArea.minLength = MIN_BOOK_CHARS;
    bookLabel.htmlFor = bookArea.id;
    const bookCount = el('p', 'char-count');
    bookCount.setAttribute('role', 'status');
    bookCount.setAttribute('aria-live', 'polite');
    const updateBookCount = () => {
      const length = bookArea.value.trim().length;
      bookCount.textContent = `${length} de ${MIN_BOOK_CHARS} caracteres mínimos`;
      bookCount.className = length >= MIN_BOOK_CHARS ? 'char-count is-valid' : 'char-count';
    };
    updateBookCount();
    main.append(bookLabel, el('p', 'book-prompt', module.book_prompt), bookArea, bookCount, bookHelp);
    bookArea.addEventListener('input', () => {
      const book = ensureObject(state, 'books');
      ensureObject(book, course.course_id)[String(module.number)] = bookArea.value;
      updateBookCount();
      persist();
    });

    const side = el('aside', 'panel');
    side.append(el('p', 'eyebrow', 'TESTE DO MÓDULO'), el('h2', '', 'Confira seu entendimento'));
    const form = document.createElement('form');
    const quizId = `quiz-${course.course_id}-${module.number}`;
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'quiz-options';
    const legend = el('legend', '', module.quiz.question);
    fieldset.appendChild(legend);
    const saved = moduleState(course.course_id, module.number);
    const pendingNotice = el('p', 'status-line pending-test-notice', 'Teste do módulo pendente. Você pode avançar sem concluí-lo; este teste é uma atividade opcional de aprendizagem e não é requisito para certificado.');
    pendingNotice.setAttribute('role', 'note');
    pendingNotice.hidden = saved.passed === true;
    const hasPriorAnswer = saved.selected !== undefined && saved.selected !== null;
    const quizOrder = EUPlusProgress.isValidOptionOrder(saved.order, module.quiz.options.length)
      ? saved.order
      : (hasPriorAnswer || saved.passed ? module.quiz.options.map((_, index) => index) : EUPlusProgress.shuffleOptionOrder(module.quiz.options.length));
    quizOrder.forEach((optionIndex) => {
      const option = module.quiz.options[optionIndex];
      const label = el('label', 'quiz-option');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = quizId;
      input.value = String(optionIndex);
      input.checked = Number(saved.selected) === optionIndex;
      label.append(input, el('span', '', option));
      fieldset.appendChild(label);
    });
    const feedback = el('p', 'status-line');
    feedback.setAttribute('role', 'status');
    const priorFeedback = () => {
      if (saved.passed) return;
      if (saved.selected !== undefined && saved.selected !== null) {
        feedback.className = 'feedback error';
        feedback.textContent = `Resposta registrada. ${module.quiz.explanation} Revise a microaula e tente novamente.`;
      }
    };
    priorFeedback();
    form.append(fieldset, actionButton('Conferir resposta', 'button', () => {}), feedback);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const checked = form.querySelector('input[type="radio"]:checked');
      if (!checked) {
        feedback.className = 'status-line';
        feedback.textContent = 'Escolha uma opção para conferir.';
        return;
      }
      const selected = Number(checked.value);
      const progress = ensureObject(state, 'modules');
      const courseModules = ensureObject(progress, course.course_id);
      const old = courseModules[String(module.number)] || {};
      const correct = selected === module.quiz.answer_index;
      courseModules[String(module.number)] = { ...old, order: quizOrder, selected, passed: old.passed === true || correct };
      const passed = courseModules[String(module.number)].passed;
      persist(correct ? 'Teste aprovado e progresso atualizado neste navegador.' : 'Resposta registrada. Revise e tente novamente.');
      feedback.className = correct ? 'feedback' : 'feedback error';
      feedback.textContent = correct ? `Resposta adequada. ${module.quiz.explanation}` : `Ainda não. ${module.quiz.explanation} Revise a microaula e tente outra opção.`;
      const index = side.querySelector('.module-status');
      if (index) index.textContent = passed ? 'Módulo concluído' : 'Teste pendente';
      if (correct) pendingNotice.hidden = true;
      if (correct) checked.focus();
    });
    const submit = form.querySelector('button');
    submit.type = 'submit';
    side.appendChild(form);
    const moduleStatus = el('p', 'module-status status-line', saved.passed ? 'Módulo concluído' : 'Teste pendente');
    side.appendChild(moduleStatus);
    layout.append(main, side);
    wrap.appendChild(layout);
    wrap.appendChild(pendingNotice);

    const nav = el('div', 'actions-row no-print');
    const prev = course.modules.find((item) => item.number === module.number - 1);
    const next = course.modules.find((item) => item.number === module.number + 1);
    if (prev) nav.appendChild(link('← Módulo anterior', `#curso/${course.course_id}/modulo/${prev.number}`));
    if (next) nav.appendChild(link('Próximo módulo →', `#curso/${course.course_id}/modulo/${next.number}`));
    else nav.appendChild(link('Mini-prova aplicada →', `#prova/${course.course_id}`));
    wrap.appendChild(nav);
    page.appendChild(wrap);
    setMain(page);
  }

  function profileField(labelText, key, placeholder = '') {
    const label = el('label', 'field-label', labelText);
    const input = el('input', 'text-input');
    input.type = 'text';
    input.value = state.profile[key] || '';
    input.placeholder = placeholder;
    input.addEventListener('input', () => {
      state.profile[key] = input.value;
      persist();
    });
    label.htmlFor = `profile-${key}`;
    input.id = `profile-${key}`;
    const group = document.createElement('div');
    group.append(label, input);
    return group;
  }

  function textAreaField(labelText, value, placeholder, onInput, id, minimum = 0) {
    const group = document.createElement('div');
    const label = el('label', 'field-label', labelText);
    const area = el('textarea', 'text-area');
    area.id = id;
    area.value = value || '';
    if (placeholder) area.placeholder = placeholder;
    if (minimum > 0) area.minLength = minimum;
    label.htmlFor = id;
    if (minimum > 0) {
      const count = el('p', 'char-count');
      count.setAttribute('role', 'status');
      count.setAttribute('aria-live', 'polite');
      const updateCount = () => {
        const length = area.value.trim().length;
        count.textContent = `${length} de ${minimum} caracteres mínimos`;
        count.className = length >= minimum ? 'char-count is-valid' : 'char-count';
      };
      updateCount();
      area.addEventListener('input', () => { updateCount(); onInput(area.value); });
      group.append(label, area, count, el('p', 'field-help', `Registre uma resposta própria com pelo menos ${minimum} caracteres para concluir esta atividade.`));
    } else {
      area.addEventListener('input', () => onInput(area.value));
      group.append(label, area);
    }
    return group;
  }

  function renderBook(course) {
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.classList.add('no-print');
    heading.append(el('p', 'eyebrow', `EU+ MISSÃO · BOOK DO CURSO`), el('span', 'optional-badge', 'Opcional · registro de aprendizagem'), el('h1', '', course.title), el('p', '', `Este caderno reúne suas respostas dos sete módulos. O Book é opcional: você pode ler o conteúdo e avançar sem preenchê-lo. As respostas ficam neste dispositivo durante o modo temporário. ${TEMPORARY_PROGRESS_WARNING} A conta só poderá salvar o progresso depois que a integração estiver ativa e testada, com seu consentimento. Você também pode imprimir ou salvar em PDF.`));
    const actions = el('div', 'heading-actions no-print');
    actions.append(actionButton('Imprimir / salvar em PDF', 'button button-primary', () => window.print()), link('Voltar ao curso', `#curso/${course.course_id}`));
    heading.appendChild(actions);
    page.appendChild(heading);

    const wrap = el('div', 'content-wrap narrow');
    const cover = el('section', 'book-cover print-document');
    cover.append(el('p', 'eyebrow', 'CADERNO DE TRABALHO'), el('h2', '', `Book · ${course.title}`), el('p', '', 'Registre progressivamente suas observações, escolhas, práticas, limites e próximos passos, preservando evidências do que aprendeu e do que ainda deseja compreender.'));
    const coverGrid = el('div', 'book-cover-grid');
    const nameGroup = profileField('Nome (opcional)', 'name', 'Como gostaria de identificar este caderno');
    const projectGroup = profileField('Missão ou contexto (opcional)', 'context', 'Como identificar este caderno');
    coverGrid.append(nameGroup, projectGroup);
    cover.appendChild(coverGrid);
    wrap.appendChild(cover);
    course.modules.forEach((module) => {
      const section = el('section', 'book-module print-document');
      section.append(el('p', 'eyebrow', `MÓDULO ${String(module.number).padStart(2, '0')}`), el('h3', '', module.title), el('p', 'book-prompt', module.book_prompt));
      const label = el('label', 'field-label', 'Minha resposta / registro');
      const area = el('textarea', 'text-area');
      area.id = `book-${course.course_id}-${module.number}`;
      area.value = bookValue(course.course_id, module.number);
      area.minLength = MIN_BOOK_CHARS;
      label.htmlFor = area.id;
      const count = el('p', 'char-count');
      count.setAttribute('role', 'status');
      count.setAttribute('aria-live', 'polite');
      const updateCount = () => {
        const length = area.value.trim().length;
        count.textContent = `${length} de ${MIN_BOOK_CHARS} caracteres mínimos`;
        count.className = length >= MIN_BOOK_CHARS ? 'char-count is-valid' : 'char-count';
      };
      updateCount();
      area.addEventListener('input', () => {
        ensureObject(state, 'books', course.course_id)[String(module.number)] = area.value;
        updateCount();
        persist();
      });
      section.append(label, area, count, el('p', 'field-help', `A atividade conta como concluída a partir de ${MIN_BOOK_CHARS} caracteres.`));
      wrap.appendChild(section);
    });
    const closing = el('section', 'book-module print-document');
    closing.append(el('p', 'eyebrow', 'SÍNTESE DO CURSO'), el('h3', '', 'O que mudou no meu entendimento?'));
    closing.appendChild(textAreaField('O que aprendi, o que continua incerto e qual será meu próximo passo?', state.journey[course.course_id] || '', 'Registre sua síntese e uma ação que pretende experimentar.', (value) => { state.journey[course.course_id] = value; persist(); }, `journey-${course.course_id}`));
    wrap.appendChild(closing);
    page.appendChild(wrap);
    setMain(page);
  }

  function showFinalAvailabilityStatus(course, heading, onAvailability) {
    const status = el('p', 'status-line', 'Consultando disponibilidade da prova final…');
    status.setAttribute('role', 'status');
    heading.appendChild(status);
    const client = window.EUPlusFinalAvailabilityClient;
    if (!client || typeof client.getFinalAvailabilityReadOnly !== 'function') {
      status.textContent = 'Prova oficial indisponível: o serviço de disponibilidade não está conectado.';
      if (typeof onAvailability === 'function') onAvailability(false);
      return;
    }
    try {
      Promise.resolve(client.getFinalAvailabilityReadOnly(course.course_id)).then((result) => {
        const available = result && result.available === true;
        status.textContent = available
          ? 'Disponibilidade da prova oficial confirmada pela ponte.'
          : result && result.available === false
            ? 'A prova oficial não está disponível neste curso; nenhuma tentativa pode ser iniciada.'
            : 'Não foi possível confirmar a disponibilidade; a prova oficial está indisponível e nenhuma tentativa pode ser iniciada.';
        if (typeof onAvailability === 'function') onAvailability(available);
      }).catch(() => {
        status.textContent = 'Não foi possível confirmar a disponibilidade; a prova oficial está indisponível e nenhuma tentativa pode ser iniciada.';
        if (typeof onAvailability === 'function') onAvailability(false);
      });
    } catch (_) {
      status.textContent = 'Não foi possível confirmar a disponibilidade; a prova oficial está indisponível e nenhuma tentativa pode ser iniciada.';
      if (typeof onAvailability === 'function') onAvailability(false);
    }
  }

  function renderAssessment(course) {
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.append(el('p', 'eyebrow', `EU+ MISSÃO · MINI-PROVA APLICADA`), el('h1', '', course.final_assessment.title), el('p', '', course.final_assessment.challenge), el('p', '', `Entregável: ${course.final_assessment.deliverable}`));
    const actions = el('div', 'heading-actions no-print');
    actions.append(link('← Voltar ao curso', `#curso/${course.course_id}`), link('Abrir Book', `#book/${course.course_id}`));
    heading.appendChild(actions);
    let officialAvailabilityConfirmed = false;
    let loadOfficial;
    showFinalAvailabilityStatus(course, heading, (available) => {
      officialAvailabilityConfirmed = available === true;
      if (typeof loadOfficial !== 'undefined') {
        loadOfficial.disabled = !officialAvailabilityConfirmed;
        if (!officialAvailabilityConfirmed) loadOfficial.title = 'Indisponível até o serviço oficial confirmar disponibilidade';
      }
    });
    page.appendChild(heading);
    const wrap = el('div', 'content-wrap narrow');
    const panel = el('section', 'assessment-card');
    panel.append(el('p', 'eyebrow', 'MINI-PROVA DE ESTUDO'), el('h2', '', 'Desafio aplicado para aprendizagem'), el('p', '', 'Use uma situação real de sua missão ou um caso de estudo que permita refletir com segurança. Esta mini-prova local é estudo e autoavaliação; não é a prova oficial e não libera certificado.'));
    const saved = state.assessments[course.course_id] || {};
    const status = el('p', 'status-line');
    status.setAttribute('role', 'status');
    let finish;
    let officialAttemptToken = null;
    let updateFinishState = () => {};
    const updateDraft = (field, value) => {
      const assessment = ensureObject(state, 'assessments');
      assessment[course.course_id] = { ...assessment[course.course_id], [field]: value, completed: false };
      persist();
      status.textContent = 'Mini-prova alterada. Revise a entrega, a justificativa e os critérios antes de concluir novamente.';
      if (finish) finish.textContent = 'Concluir mini-prova';
    };
    panel.appendChild(textAreaField('Sua entrega', saved.text || '', 'Descreva o artefato, a decisão, o teste ou o plano que produziu. Inclua contexto suficiente para você retomar depois.', (value) => {
      updateDraft('text', value);
    }, `assessment-${course.course_id}`, MIN_ASSESSMENT_CHARS));
    panel.appendChild(textAreaField('Justificativa: como evidências e critérios sustentam sua decisão?', saved.justification || '', 'Explique o que observou, o que ainda é incerto e por que escolheu esse próximo passo.', (value) => {
      updateDraft('justification', value);
    }, `assessment-justification-${course.course_id}`, EUPlusProgress.ASSESSMENT_JUSTIFICATION_MIN_CHARS));
    panel.appendChild(el('h3', '', 'Revise sua entrega'));
    panel.appendChild(el('p', '', 'Marque os critérios que sua entrega atende. Você pode voltar, editar e revisar a mini-prova.'));
    const rubric = el('div', 'rubric');
    course.final_assessment.rubric.forEach((criterion, index) => {
      const label = el('label', '');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(saved.rubric?.[String(index)]);
      input.addEventListener('change', () => {
        const assessment = ensureObject(state, 'assessments');
        if (!assessment[course.course_id]) assessment[course.course_id] = { text: '', rubric: {}, completed: false };
        if (!assessment[course.course_id].rubric) assessment[course.course_id].rubric = {};
        assessment[course.course_id].rubric[String(index)] = input.checked;
        assessment[course.course_id].completed = false;
        persist();
        status.textContent = 'Critérios alterados. Revise a entrega e conclua a mini-prova novamente.';
        if (finish) finish.textContent = 'Concluir mini-prova';
      });
      label.append(input, el('span', '', criterion));
      rubric.appendChild(label);
    });
    panel.appendChild(rubric);
    const official = el('section', 'callout official-assessment');
    official.append(el('p', 'eyebrow', 'PROVA OFICIAL DO SERVIÇO'), el('h3', '', 'Avaliação final oficial'), el('p', '', 'Esta é a prova oficial do servidor. A autoavaliação local acima é apenas estudo e não decide aprovação, certificado ou pontuação. É necessário cadastro autenticado; Books, quizzes e progresso não são usados como aprovação.'));
    const officialStatus = el('p', 'status-line', 'Aguardando sessão autenticada para carregar o conteúdo oficial.');
    officialStatus.setAttribute('role', 'status');
    const officialContent = el('div', 'official-assessment-content');
    let officialContributionInvitation = null;
    const startOfficial = actionButton('Iniciar avaliação oficial', 'button button-secondary', async () => {
      const client = assessmentClient();
      if (!officialAvailabilityConfirmed) { officialStatus.textContent = 'Prova oficial indisponível: aguarde confirmação do serviço; nenhuma tentativa foi iniciada.'; return; }
      if (!client || (typeof client.hasSession === 'function' && !client.hasSession())) {
        officialStatus.textContent = 'Faça login ou cadastro e tente novamente; a prova oficial exige sessão autenticada.';
        return;
      }
      if (!officialContentData) { officialStatus.textContent = 'Carregue o conteúdo oficial antes de iniciar a tentativa.'; return; }
      startOfficial.disabled = true;
      officialStatus.textContent = 'Iniciando uma tentativa oficial no servidor…';
      try {
        const started = await client.startFinalAssessment(course.course_id);
        if (!officialAssessmentStart(started, { final_assessment: officialContentData })) throw new Error('O servidor não confirmou started=true, legacy_written ou a configuração oficial.');
        officialAttemptToken = started.attemptToken.trim();
        startOfficial.hidden = true;
        submitOfficial.hidden = false;
        updateOfficialSubmitState();
        officialStatus.textContent = 'Tentativa oficial iniciada. Ela expira em 15 minutos; preencha os campos e submeta uma única vez.';
      } catch (error) {
        officialAttemptToken = null;
        officialStatus.textContent = `A tentativa oficial não foi iniciada: ${error && error.message ? error.message : 'resposta inválida do servidor'}`;
      } finally { startOfficial.disabled = false; }
    });
    const submitOfficial = actionButton('Submeter avaliação oficial', 'button button-primary', async () => {
      const client = assessmentClient();
      const textInput = officialContent.querySelector(`#official-assessment-${course.course_id}`);
      const justificationInput = officialContent.querySelector(`#official-assessment-justification-${course.course_id}`);
      const text = textInput ? textInput.value.trim() : '';
      const justification = justificationInput ? justificationInput.value.trim() : '';
      const rubricSelections = Array.from(officialContent.querySelectorAll('input[data-official-rubric]')).map((input) => input.checked);
      if (!officialAttemptToken || !client) { officialStatus.textContent = 'Inicie uma tentativa oficial confirmada pelo servidor antes de submeter.'; return; }
      const officialRubric = officialContent.querySelectorAll('[data-official-rubric]');
      const numericScoring = officialContentData.rubricScoring && officialContentData.rubricScoring.mode === 'criteria_scaled';
      const rubricReady = numericScoring
        ? Array.from(officialRubric).every((input) => input.value !== '')
        : rubricSelections.length === officialContentData.rubric.length;
      if (!EUPlusProgress.hasMinimumText(text, Number(officialContentData.minTextChars) || MIN_ASSESSMENT_CHARS) || !EUPlusProgress.hasMinimumText(justification, Number(officialContentData.minJustificationChars) || EUPlusProgress.ASSESSMENT_JUSTIFICATION_MIN_CHARS) || !rubricReady) {
        officialStatus.textContent = 'A submissão oficial exige entrega e justificativa nos mínimos oficiais e exatamente os critérios retornados pelo servidor.'; return;
      }
      submitOfficial.disabled = true;
      officialStatus.textContent = 'Submetendo a tentativa oficial ao servidor…';
      try {
        const fields = numericScoring
          ? { text, justification, rubricScores: Array.from(officialRubric).map((input) => Number(input.value)) }
          : { text, justification, rubricSelections };
        const result = await client.submitFinalAssessment(course.course_id, officialAttemptToken, fields);
        if (!officialAssessmentSubmission(result)) throw new Error('O servidor não confirmou submitted=true com uma pontuação oficial válida.');
        officialAttemptToken = null;
        submitOfficial.disabled = true;
        officialStatus.textContent = `Avaliação oficial submetida pelo servidor: nota ${Number(result.score)}. ${result.passed ? 'Aprovada.' : 'Não aprovada.'}`;
        if (result.passed === true && !officialContributionInvitation) {
          officialContributionInvitation = contributionInvitation();
          official.appendChild(officialContributionInvitation);
        }
      } catch (error) {
        officialStatus.textContent = `A avaliação oficial não foi submetida: ${error && error.message ? error.message : 'resposta inválida do servidor'}`;
        updateOfficialSubmitState();
      }
    });
    submitOfficial.hidden = true;
    let officialContentData = null;
    const updateOfficialSubmitState = () => {
      const client = assessmentClient();
      const textInput = officialContent.querySelector(`#official-assessment-${course.course_id}`);
      const justificationInput = officialContent.querySelector(`#official-assessment-justification-${course.course_id}`);
      const rubricInputs = Array.from(officialContent.querySelectorAll('[data-official-rubric]'));
      const numericScoring = officialContentData && officialContentData.rubricScoring && officialContentData.rubricScoring.mode === 'criteria_scaled';
      const rubricReady = numericScoring
        ? rubricInputs.length === (officialContentData?.rubric?.length || 0) && rubricInputs.every((input) => input.value !== '')
        : rubricInputs.length === (officialContentData?.rubric?.length || 0);
      const sessionValid = Boolean(client && (typeof client.hasSession !== 'function' || client.hasSession() === true));
      submitOfficial.disabled = !officialAttemptToken || !sessionValid || !textInput || !justificationInput
        || !EUPlusProgress.hasMinimumText(textInput.value, Number(officialContentData?.minTextChars) || MIN_ASSESSMENT_CHARS)
        || !EUPlusProgress.hasMinimumText(justificationInput.value, Number(officialContentData?.minJustificationChars) || EUPlusProgress.ASSESSMENT_JUSTIFICATION_MIN_CHARS)
        || !rubricReady;
    };
    loadOfficial = actionButton('Carregar conteúdo oficial', 'button button-secondary', async () => {
      const client = assessmentClient();
      if (!officialAvailabilityConfirmed) { officialStatus.textContent = 'Prova oficial indisponível: o serviço não confirmou disponibilidade.'; return; }
      if (!client || (typeof client.hasSession === 'function' && !client.hasSession())) { officialStatus.textContent = 'Faça login ou cadastro para carregar a prova oficial.'; return; }
      loadOfficial.disabled = true; officialStatus.textContent = 'Consultando conteúdo oficial…';
      try {
        const result = officialAssessmentContent(await client.getFinalAssessment(course.course_id));
        if (!result) throw new Error('Resposta oficial ambígua ou modo de prova não suportado.');
        officialContentData = result;
        officialContent.replaceChildren(el('p', 'field-help', result.challenge || course.final_assessment.challenge), el('p', 'field-help', `Entregável oficial: ${result.deliverable || course.final_assessment.deliverable}`));
        const officialTextLabel = el('label', 'field-label', 'Sua resposta oficial');
        const officialTextInput = el('textarea', 'text-area');
        officialTextInput.id = `official-assessment-${course.course_id}`;
        officialTextInput.minLength = Number(result.minTextChars) || MIN_ASSESSMENT_CHARS;
        officialTextInput.placeholder = 'Responda ao desafio oficial com uma entrega própria.';
        officialTextLabel.htmlFor = officialTextInput.id;
        const officialJustificationLabel = el('label', 'field-label', 'Justificativa oficial');
        const officialJustificationInput = el('textarea', 'text-area');
        officialJustificationInput.id = `official-assessment-justification-${course.course_id}`;
        officialJustificationInput.minLength = Number(result.minJustificationChars) || EUPlusProgress.ASSESSMENT_JUSTIFICATION_MIN_CHARS;
        officialJustificationInput.placeholder = 'Justifique sua resposta com evidências e critérios.';
        officialJustificationLabel.htmlFor = officialJustificationInput.id;
        officialContent.append(officialTextLabel, officialTextInput, officialJustificationLabel, officialJustificationInput);
        const list = el('div', 'rubric');
        const numericScoring = result.rubricScoring && result.rubricScoring.mode === 'criteria_scaled';
        result.rubric.forEach((criterion, index) => {
          const label = el('label', '');
          label.appendChild(el('span', '', typeof criterion === 'string' ? criterion : JSON.stringify(criterion)));
          if (numericScoring) {
            const input = document.createElement('select');
            input.dataset.officialRubric = String(index);
            const blank = el('option', '', 'Selecione uma nota'); blank.value = ''; input.appendChild(blank);
            const min = Number.isSafeInteger(result.rubricScoring.minScore) ? result.rubricScoring.minScore : 0;
            const max = Number.isSafeInteger(result.rubricScoring.maxScorePerCriterion) ? result.rubricScoring.maxScorePerCriterion : 10;
            const step = Number.isSafeInteger(result.rubricScoring.step) && result.rubricScoring.step > 0 ? result.rubricScoring.step : 1;
            for (let score = min; score <= max; score += step) { const option = el('option', '', `${score} / ${max}`); option.value = String(score); input.appendChild(option); }
            input.addEventListener('change', updateOfficialSubmitState);
            label.appendChild(input);
          } else {
            const input = document.createElement('input'); input.type = 'checkbox'; input.dataset.officialRubric = String(index); input.addEventListener('change', updateOfficialSubmitState); label.prepend(input);
          }
          list.appendChild(label);
        });
        officialContent.appendChild(list);
        startOfficial.disabled = false;
        updateOfficialSubmitState();
        officialStatus.textContent = 'Conteúdo oficial carregado. A pontuação será calculada somente pelo servidor.';
        loadOfficial.hidden = true;
      } catch (error) { officialStatus.textContent = `Não foi possível carregar a prova oficial: ${error && error.message ? error.message : 'resposta inválida do servidor'}`; loadOfficial.disabled = false; }
    });
    loadOfficial.disabled = true;
    startOfficial.disabled = true;
    submitOfficial.disabled = true;
    officialContent.addEventListener('input', updateOfficialSubmitState);
    official.append(officialStatus, officialContent, loadOfficial, startOfficial, submitOfficial);
    panel.appendChild(official);
    const assessmentComplete = courseProgress(course).assessment;
    status.textContent = assessmentComplete
      ? 'Mini-prova concluída com entrega, justificativa e critérios registrados.'
      : `Para concluir, escreva uma entrega com pelo menos ${MIN_ASSESSMENT_CHARS} caracteres, uma justificativa com ${EUPlusProgress.ASSESSMENT_JUSTIFICATION_MIN_CHARS} caracteres e marque os critérios atendidos.`;
    finish = actionButton(assessmentComplete ? 'Atualizar conclusão' : 'Concluir mini-prova', 'button button-primary', () => {
      const text = panel.querySelector(`#assessment-${course.course_id}`).value.trim();
      const justification = panel.querySelector(`#assessment-justification-${course.course_id}`).value.trim();
      const checks = Array.from(rubric.querySelectorAll('input[type="checkbox"]'));
      if (!EUPlusProgress.hasMinimumText(text, MIN_ASSESSMENT_CHARS)) { status.textContent = `Escreva uma entrega própria com pelo menos ${MIN_ASSESSMENT_CHARS} caracteres.`; panel.querySelector(`#assessment-${course.course_id}`).focus(); return; }
      if (!EUPlusProgress.hasMinimumText(justification, EUPlusProgress.ASSESSMENT_JUSTIFICATION_MIN_CHARS)) { status.textContent = `Escreva uma justificativa própria com pelo menos ${EUPlusProgress.ASSESSMENT_JUSTIFICATION_MIN_CHARS} caracteres.`; panel.querySelector(`#assessment-justification-${course.course_id}`).focus(); return; }
      if (checks.filter((input) => input.checked).length < minimumRubricSelections(checks.length)) { status.textContent = `Selecione pelo menos ${minimumRubricSelections(checks.length)} critério(s) para concluir esta etapa local. Isso não decide a aprovação oficial.`; return; }
      const assessment = ensureObject(state, 'assessments');
      assessment[course.course_id] = { ...assessment[course.course_id], text, justification, completed: true };
      persist('Mini-prova concluída e salva neste navegador.');
      status.textContent = 'Mini-prova concluída e salva como progresso local. Ela não é, por si só, requisito de emissão: o certificado depende de cadastro, termos explícitos e avaliação final no servidor com nota mínima de 70%.';
      renderAssessment(course);
    });
    updateFinishState = () => {
      const textInput = panel.querySelector(`#assessment-${course.course_id}`);
      const justificationInput = panel.querySelector(`#assessment-justification-${course.course_id}`);
      const checks = Array.from(rubric.querySelectorAll('input[type="checkbox"]'));
      finish.disabled = !textInput || !justificationInput
        || !EUPlusProgress.hasMinimumText(textInput.value, MIN_ASSESSMENT_CHARS)
        || !EUPlusProgress.hasMinimumText(justificationInput.value, EUPlusProgress.ASSESSMENT_JUSTIFICATION_MIN_CHARS)
        || checks.filter((input) => input.checked).length < minimumRubricSelections(checks.length);
    };
    panel.querySelector(`#assessment-${course.course_id}`).addEventListener('input', updateFinishState);
    panel.querySelector(`#assessment-justification-${course.course_id}`).addEventListener('input', updateFinishState);
    rubric.addEventListener('change', updateFinishState);
    updateFinishState();
    panel.append(status, finish);
    const certificate = link('Ver requisitos do certificado →', `#certificado/${course.course_id}`, 'button button-secondary');
    const actionsRow = el('div', 'actions-row no-print');
    actionsRow.appendChild(certificate);
    panel.appendChild(actionsRow);
    if (courseProgress(course).assessment) {
      const invitation = contributionInvitation();
      panel.appendChild(invitation);
      const hideInvitation = () => {
        invitation.remove();
        panel.removeEventListener('input', hideInvitation);
        panel.removeEventListener('change', hideInvitation);
      };
      panel.addEventListener('input', hideInvitation);
      panel.addEventListener('change', hideInvitation);
    }
    wrap.appendChild(panel);
    page.appendChild(wrap);
    setMain(page);
  }

  function renderCertificate(course) {
    const page = document.createElement('div');
    const wrap = el('div', 'certificate-wrap');
    const progress = courseProgress(course);
    const heading = el('div', 'no-print');
    heading.append(
      el('p', 'eyebrow', 'EU+ MISSÃO · RECONHECIMENTO'),
      el('h1', '', 'Certificado de Formação em Propósito e Missão'),
      el('p', '', `A emissão de ${course.title} depende somente de cadastro autenticado, aceite explícito dos termos de emissão persistido no servidor e avaliação final oficial no servidor com nota mínima de 70%. Books, quizzes, atividades e progresso são opcionais.`),
    );
    const req = el('section', 'panel');
    req.append(
      el('h2', '', 'Condições de emissão'),
      el('p', '', 'Cadastro autenticado: necessário.'),
      el('p', '', 'Termos explícitos de emissão: necessários e separados do opt-in de progresso.'),
      el('p', '', 'Avaliação final no servidor: nota mínima de 70%.'),
      el('p', '', 'Books, testes de módulo, outras atividades e a mini-prova local são progresso opcional e não condicionam o certificado.'),
    );
    const status = el('p', 'feedback', 'A emissão exige cadastro autenticado, consentimento explícito persistido e avaliação final oficial aprovada pelo servidor.');
    req.appendChild(status);
    wrap.append(heading, req, privateCredentialPanel());
    {
      const form = el('section', 'panel no-print');
      const label = el('label', 'field-label', 'Nome completo para o certificado');
      label.htmlFor = `certificate-name-${course.course_id}`;
      const input = el('input', 'text-input');
      input.id = label.htmlFor;
      input.type = 'text';
      input.required = true;
      input.autocomplete = 'name';
      input.value = state.certificates[course.course_id]?.name || '';
      const certStatus = el('p', 'status-line');
      const consentLabel = el('label', 'euplus-consent-check');
      const consent = document.createElement('input');
      consent.type = 'checkbox';
      consent.checked = false;
      consent.id = `certificate-consent-${course.course_id}`;
      const consentText = el('span', '', 'Li os termos de emissão e autorizo explicitamente a emissão e o registro mínimo do certificado. ');
      const legalLink = link('Consultar termos de emissão e privacidade', 'https://ails.eumaisempresa.com.br/privacidade/', 'certificate-legal-link');
      legalLink.target = '_blank';
      legalLink.rel = 'noopener noreferrer';
      consentText.append(legalLink);
      consentLabel.append(consent, consentText);
      const publicConsentLabel = el('label', 'euplus-consent-check');
      const publicConsent = document.createElement('input');
      publicConsent.type = 'checkbox';
      publicConsent.checked = false;
      publicConsent.id = `certificate-public-consent-${course.course_id}`;
      const publicConsentText = el('span', '', 'Autorizo separadamente a consulta pública, revelando somente meu primeiro nome e a data.');
      publicConsentLabel.append(publicConsent, publicConsentText);

      const certificateDocument = el('div', 'certificate-document');
      const paper = el('section', 'certificate-paper print-document hidden');
      paper.setAttribute('aria-label', 'Certificado de Formação em Propósito e Missão');
      const learning = el('section', 'certificate-learning print-document hidden');
      learning.setAttribute('aria-label', 'Registro de aprendizagem dos sete módulos');
      let issueConsentForSession = false;
      let confirmedIssueConsent = false;
      let confirmedDisplayConsent = false;
      let certificationEligible = false;
      let issueRequestPending = false;
      let consentWritePending = false;
      let issuedCertificate = null;
      const print = actionButton('Imprimir ou salvar em PDF', 'button button-secondary', () => {
        if (!issueConsentForSession || !issuedCertificate) {
          certStatus.textContent = 'A impressão exige consentimento de emissão confirmado nesta sessão e certificado emitido pelo servidor.';
          return;
        }
        window.print();
      });
      print.classList.add('hidden');
      function clearIssuedDocument() {
        issuedCertificate = null;
        issueConsentForSession = false;
        paper.replaceChildren();
        learning.replaceChildren();
        paper.classList.add('hidden');
        learning.classList.add('hidden');
        preparedInvitation.classList.add('hidden');
        print.classList.add('hidden');
        print.disabled = true;
      }
      function updateIssueButton() {
        show.disabled = issueRequestPending || consentWritePending || !hasFullName(input.value) || consent.checked !== true || issueConsentForSession !== true || certificationEligible !== true;
      }
      function updateConsentControls() {
        const locked = issueRequestPending || consentWritePending;
        consent.disabled = locked;
        publicConsent.disabled = locked;
        updateIssueButton();
      }
      function updatePaper(certificate) {
        const completionDate = new Date(certificate.issuedAt);
        const estimatedWorkloadHours = Number(course.estimated_workload_hours);
        if (!Number.isFinite(estimatedWorkloadHours) || estimatedWorkloadHours <= 0) return false;
        const watermark = el('div', 'certificate-watermark');
        watermark.setAttribute('aria-hidden', 'true');
        const wordmark = el('span', 'watermark-eu', 'EU');
        wordmark.appendChild(el('sup', 'watermark-plus', '+'));
        watermark.appendChild(wordmark);
        const signature = globalThis.document.createElement('div');
        signature.className = 'certificate-signature';
        const signatureImage = document.createElement('img');
        signatureImage.src = 'assets/bruno-vieira-signature.png';
        signatureImage.alt = 'Assinatura de Bruno Vieira';
        signatureImage.className = 'signature-image';
        signature.append(signatureImage, el('div', 'certificate-signature-line'), el('strong', '', 'Bruno Vieira'), el('span', '', 'Administrador · CRA-ES 28692 · registro em 22/09/2020'));
        const verification = el('div', 'certificate-verification');
        const publicVerification = el('div');
        publicVerification.append('Consulta pública: ', link('validar certificado', 'https://trilhas.eumaisempresa.com.br/missao/validar-certificado.html', 'certificate-verification-link'));
        verification.append(el('div', '', `Código de verificação: ${certificate.verificationCode}`), publicVerification);
        paper.replaceChildren(
          watermark,
          el('p', 'certificate-title', 'Registro de conclusão · trilha de formação'),
          el('p', 'certificate-brand', 'EU+'),
          el('h1', '', 'Certificado de Formação em Propósito e Missão'),
          el('p', 'certificate-note', 'Este certificado registra a conclusão, por'),
          el('p', 'certificate-name', certificate.printedName),
          el('p', 'certificate-note', 'das atividades formativas do curso'),
          el('p', 'certificate-course', course.title),
          el('p', 'certificate-track', `Trilha de formação EU+ Missão · ${course.title}`),
          el('p', 'certificate-workload', `Carga horária estimada: ${estimatedWorkloadHours}h · ${course.modules.length} módulos`),
          el('p', 'certificate-date', `Data de conclusão registrada: ${completionDate.toLocaleDateString('pt-BR')}`),
          signature,
          verification,
          el('p', 'certificate-legal', 'Certificado emitido nos termos do art. 42 da Lei nº 9.394/1996 (LDB).'),
          el('p', 'certificate-footnote', 'Registro de conclusão das atividades de aprendizagem; não equivale a diploma ou credencial acadêmica oficial, não implica credenciamento pelo MEC e não habilita ao exercício profissional.'),
        );
        learning.replaceChildren(
          el('p', 'certificate-title', 'Complemento integrante do certificado'),
          el('h2', '', 'Registro de aprendizagem dos sete módulos'),
          el('p', 'certificate-course', `Curso: ${course.title}`),
          ...course.modules.map((module) => {
            const row = el('article', 'certificate-learning-row');
            row.append(el('strong', '', `${String(module.number).padStart(2, '0')} · ${module.title}`), el('p', '', module.outcome));
            return row;
          }),
        );
        learning.appendChild(preparedInvitation);
        return true;
      }
      const show = actionButton('Solicitar certificado', 'button button-primary', async () => {
        if (consentWritePending) { certStatus.textContent = 'Aguarde a confirmação da preferência em andamento.'; return; }
        const name = input.value.trim();
        if (!hasFullName(name)) { certStatus.textContent = 'Informe seu nome completo (nome e sobrenome).'; input.focus(); return; }
        if (!consent.checked) { certStatus.textContent = 'Marque o consentimento explícito antes de solicitar o certificado.'; consent.focus(); return; }
        if (!Number.isFinite(Number(course.estimated_workload_hours)) || Number(course.estimated_workload_hours) <= 0) {
          certStatus.textContent = 'A carga horária estimada deste curso não está informada; nenhum certificado foi emitido.';
          return;
        }
        const client = certificateClient();
        if (!CERTIFICATE_BACKEND_AVAILABLE || !client) {
          certStatus.textContent = 'O serviço de validação precisa ser ativado para emitir, imprimir ou exportar um certificado. Nenhum registro foi criado.';
          return;
        }
        issueRequestPending = true;
        updateConsentControls();
        certStatus.textContent = 'Registrando o aceite dos termos e consultando a avaliação final oficial…';
        const issueContext = currentIdentityContext();
        const stillCurrent = () => isCurrentIdentityContext(issueContext);
        try {
          const consentResult = await client.setCertificateConsent(true);
          if (!stillCurrent()) return;
          if (!isPersistedCertificateConsent(consentResult)) throw new Error('O servidor não confirmou o aceite dos termos.');
          confirmedIssueConsent = true;
          issueConsentForSession = true;
          updateIssueButton();
          const certification = await client.getCourseCertificationStatus(course.course_id);
          if (!stillCurrent()) return;
          if (!certification || certification.courseId !== course.course_id || !hasOfficialFinalAssessmentProof(certification)) {
            certStatus.textContent = 'A emissão continua bloqueada: o servidor exige cadastro, aceite persistido e avaliação final oficial com nota mínima de 70%. Nenhum certificado foi emitido.';
            return;
          }
          const certificate = await client.issueCourseCertificate(course.course_id, name, true);
          if (!stillCurrent()) return;
          if (!isSuccessfulCertificateResponse(certificate)) throw new Error('Resposta de emissão inválida ou não emitida.');
          rememberRevocationCredential(certificate);
          refreshPrivateCredentialPanel();
          issuedCertificate = certificate;
          if (!updatePaper(certificate)) {
            clearIssuedDocument();
            certStatus.textContent = 'A carga horária estimada deste curso não está informada; nenhum certificado foi emitido.';
            return;
          }
          paper.classList.remove('hidden');
          learning.classList.remove('hidden');
          preparedInvitation.classList.remove('hidden');
          print.classList.remove('hidden');
          print.disabled = false;
          certStatus.textContent = 'Certificado emitido pelo servidor. Você pode imprimir ou salvar em PDF.';
        } catch (error) {
          if (!stillCurrent()) return;
          certStatus.textContent = `Não foi possível emitir: ${error && error.message ? error.message : 'o servidor recusou a solicitação'}. Nenhum sucesso local foi registrado.`;
        } finally {
          if (stillCurrent()) {
            issueRequestPending = false;
            updateConsentControls();
          }
        }
      });
      show.disabled = true;
      updateIssueButton();
      print.disabled = true;
      const refreshCertificationEligibility = async () => {
        const operationContext = currentIdentityContext();
        const stillCurrent = () => isCurrentIdentityContext(operationContext);
        const client = certificateClient();
        if (!CERTIFICATE_BACKEND_AVAILABLE || !client || (typeof client.hasSession === 'function' && client.hasSession() !== true)) {
          if (!stillCurrent()) return false;
          certificationEligible = false; updateIssueButton();
          certStatus.textContent = 'Emissão bloqueada: cadastro autenticado e prova oficial aprovada pelo servidor são obrigatórios.';
          return false;
        }
        try {
          const certification = await client.getCourseCertificationStatus(course.course_id);
          if (!stillCurrent()) return false;
          certificationEligible = certification && certification.courseId === course.course_id && hasOfficialFinalAssessmentProof(certification);
          updateIssueButton();
          certStatus.textContent = certificationEligible
            ? 'Elegibilidade oficial confirmada: informe nome completo e confirme o consentimento de emissão.'
            : 'Emissão bloqueada: falta prova oficial submetida e aprovada com nota mínima de 70%. Book, quiz e mini-prova não substituem esse requisito.';
          return certificationEligible;
        } catch (_) {
          if (!stillCurrent()) return false;
          certificationEligible = false;
          updateIssueButton();
          certStatus.textContent = 'Emissão bloqueada: não foi possível confirmar os requisitos oficiais.';
          return false;
        }
      };
      refreshCertificationEligibility();
      consent.addEventListener('change', async () => {
        const requested = consent.checked;
        if (issueRequestPending || consentWritePending) {
          consent.checked = confirmedIssueConsent;
          certStatus.textContent = 'Aguarde a confirmação da preferência em andamento.';
          return;
        }
        const client = certificateClient();
        if (!CERTIFICATE_BACKEND_AVAILABLE || !client) {
          certStatus.textContent = requested ? 'O aceite não foi persistido: o serviço de certificado está indisponível.' : 'A revogação não foi persistida: o serviço de certificado está indisponível.';
          consent.checked = confirmedIssueConsent;
          return;
        }
        consentWritePending = true;
        updateConsentControls();
        const requestContext = currentIdentityContext();
        const stillCurrent = () => isCurrentIdentityContext(requestContext);
        try {
          const result = await client.setCertificateConsent(requested);
          if (!stillCurrent()) return;
          if (!isPersistedCertificateConsent(result, requested)) throw new Error('O servidor não confirmou a preferência dos termos.');
          confirmedIssueConsent = requested;
          if (requested) {
            issueConsentForSession = true;
            updateIssueButton();
            certStatus.textContent = 'Aceite persistido no servidor; renovando a elegibilidade oficial…';
            await refreshCertificationEligibility();
          } else {
            issueConsentForSession = false;
            clearIssuedDocument();
            updateIssueButton();
            certStatus.textContent = 'Aceite dos termos revogado no servidor. O documento privado foi removido desta página.';
          }
        } catch (error) {
          if (!stillCurrent()) return;
          consent.checked = confirmedIssueConsent;
          certStatus.textContent = `${requested ? 'O aceite' : 'A revogação'} não foi persistido: ${error && error.message ? error.message : 'falha do servidor'}.`;
        } finally {
          if (stillCurrent()) {
            consentWritePending = false;
            updateConsentControls();
          }
        }
      });
      publicConsent.addEventListener('change', async () => {
        const requested = publicConsent.checked;
        if (issueRequestPending || consentWritePending) {
          publicConsent.checked = confirmedDisplayConsent;
          certStatus.textContent = 'Aguarde a confirmação da preferência em andamento.';
          return;
        }
        const client = certificateClient();
        if (!CERTIFICATE_BACKEND_AVAILABLE || !client) {
          certStatus.textContent = 'A autorização de exibição pública não foi persistida: o serviço está indisponível.';
          publicConsent.checked = confirmedDisplayConsent;
          return;
        }
        consentWritePending = true;
        updateConsentControls();
        const requestContext = currentIdentityContext();
        const stillCurrent = () => isCurrentIdentityContext(requestContext);
        try {
          const result = await client.setCertificateDisplayConsent(requested);
          if (!stillCurrent()) return;
          if (!isPersistedCertificateDisplayConsent(result, requested)) throw new Error('O servidor não confirmou a preferência.');
          confirmedDisplayConsent = requested;
          certStatus.textContent = requested
            ? 'Autorização de exibição pública persistida separadamente.'
            : 'Autorização de exibição pública revogada no servidor.';
        } catch (error) {
          if (!stillCurrent()) return;
          publicConsent.checked = confirmedDisplayConsent;
          certStatus.textContent = `A preferência pública não foi persistida: ${error && error.message ? error.message : 'falha do servidor'}.`;
        } finally {
          if (stillCurrent()) {
            consentWritePending = false;
            updateConsentControls();
          }
        }
      });
      input.addEventListener('input', () => {
        clearIssuedDocument();
        consent.checked = false;
        updateIssueButton();
        certificationEligible = false;
        certStatus.textContent = 'O nome foi alterado; confirme novamente o consentimento e a elegibilidade oficial antes de solicitar o certificado.';
      });
      const actions = el('div', 'actions-row no-print');
      actions.append(show, print);
      form.append(label, input, consentLabel, publicConsentLabel, el('p', 'field-help', 'O aceite dos termos de emissão é obrigatório, explícito e independente da autorização pública. A exibição pública é opcional, desmarcada por padrão, mostra somente primeiro nome e data e pode ser revogada. A emissão exige cadastro autenticado, aceite persistido e avaliação final oficial no servidor com nota mínima de 70%; Books, quizzes, atividades e progresso não são requisitos.'), actions, certStatus);
      const preparedInvitation = contributionInvitation();
      preparedInvitation.classList.add('hidden');
      preparedInvitation.classList.remove('no-print');
      certificateDocument.append(paper, learning);
      if (!CERTIFICATE_BACKEND_AVAILABLE) {
        form.hidden = true;
        form.replaceChildren();
      }
      wrap.append(form, certificateDocument);
      const savedCertificate = null;
      if (savedCertificate?.prepared && savedCertificate.name) {
        updatePaper(savedCertificate);
        paper.classList.remove('hidden');
        learning.classList.remove('hidden');
        preparedInvitation.classList.remove('hidden');
        print.classList.remove('hidden');
        certStatus.textContent = 'Certificado preparado. Você pode imprimir ou salvar em PDF.';
      }
    }
    const nav = el('div', 'actions-row no-print');
    nav.append(link('Voltar ao curso', `#curso/${course.course_id}`), link('Voltar à trilha', '#trilha'));
    wrap.appendChild(nav);
    page.appendChild(wrap);
    setMain(page);
  }

  function renderVolume() {
    const page = document.createElement('div');
    const heading = el('section', 'page-heading');
    heading.append(el('p', 'eyebrow', 'EU+ MISSÃO · VOLUME FINAL'), el('h1', '', 'Meu volume de Missão'), el('p', '', 'Os dez Books reunidos em um volume. As respostas vêm dos registros de cada curso; acrescente uma síntese final para registrar aprendizados, escolhas e próximos passos de sua missão.'));
    const actions = el('div', 'heading-actions no-print');
    actions.append(actionButton('Imprimir / salvar volume em PDF', 'button button-primary', () => window.print()), link('Voltar à trilha', '#trilha'));
    heading.appendChild(actions);
    page.appendChild(heading);
    const wrap = el('div', 'content-wrap');
    const cover = el('section', 'book-cover print-document');
    cover.append(el('p', 'eyebrow', 'EU+ MISSÃO'), el('h2', '', 'Volume da jornada'), el('p', '', 'Um registro de propósito, práticas, decisões e aprendizados reunidos ao longo dos dez cursos.'));
    const grid = el('div', 'book-cover-grid');
    grid.append(profileField('Nome (opcional)', 'name', 'Como gostaria de identificar seu volume'), profileField('Missão / organização (opcional)', 'context', 'Como identificar este volume'));
    cover.appendChild(grid);
    wrap.appendChild(cover);
    courses.forEach((course, index) => {
      const chapter = el('section', 'volume-chapter print-document');
      chapter.append(el('p', 'eyebrow', `CURSO ${String(index + 1).padStart(2, '0')}`), el('h2', '', course.title), el('p', '', course.summary));
      course.modules.forEach((module) => {
        const entry = el('div', 'book-module');
        entry.append(el('h3', '', `M${module.number} · ${module.title}`), el('p', 'book-prompt', module.book_prompt), el('p', '', bookValue(course.course_id, module.number) || 'Resposta ainda não registrada.'));
        chapter.appendChild(entry);
      });
      const synthesisLabel = el('label', 'field-label', 'Síntese deste curso');
      const synthesisArea = el('textarea', 'text-area');
      synthesisArea.id = `synthesis-${course.course_id}`;
      synthesisArea.value = state.journey[course.course_id] || '';
      synthesisLabel.htmlFor = synthesisArea.id;
      synthesisArea.addEventListener('input', () => { state.journey[course.course_id] = synthesisArea.value; persist(); });
      chapter.append(synthesisLabel, synthesisArea);
      wrap.appendChild(chapter);
    });
    const final = el('section', 'volume-chapter print-document');
    final.append(el('p', 'eyebrow', 'SÍNTESE DA JORNADA'), el('h2', '', 'O que vou levar para os próximos 90 dias?'));
    const prompts = [
      ['O propósito e a contribuição que quero preservar', 'journeyIdea'],
      ['As evidências mais importantes que reuni', 'journeyEvidence'],
      ['O que mudou na minha visão de missão — e por quê', 'journeyLearning'],
      ['Três próximos passos, com datas ou sinais de conclusão', 'journeyNext']
    ];
    prompts.forEach(([label, key]) => final.appendChild(textAreaField(label, state.journey[key] || '', 'Escreva sua síntese.', (value) => { state.journey[key] = value; persist(); }, `journey-${key}`)));
    wrap.appendChild(final);
    page.appendChild(wrap);
    setMain(page);
  }

  function render() {
    renderGeneration += 1;
    // Acesso e cadastro é uma âncora da página, não uma rota de curso.
    // Preserve a home enquanto o navegador rola até o painel, sem 404.
    if (['#euplus-sync-root', '#acesso'].includes(location.hash)) {
      if (courses.length) renderHome();
      return;
    }
    if (!courses.length) {
      const page = el('section', 'loading-panel');
      page.append(el('p', 'eyebrow', 'EU+'), el('h1', '', 'Preparando sua trilha'), el('p', '', 'Os cursos e materiais estão sendo carregados.'));
      setMain(page);
      return;
    }
    document.querySelectorAll('[data-nav]').forEach((item) => {
      const current = item.dataset.nav === (location.hash.startsWith('#volume') ? 'volume' : 'trilha');
      if (current) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
    });
    const parts = decodeURIComponent(location.hash.replace(/^#/, '')).split('/');
    if (parts[0] === 'volume') { renderVolume(); return; }
    if (parts[0] === 'curso' && parts[1]) {
      const course = courseById(parts[1]);
      if (!course) { renderHome(); return; }
      if (parts[2] === 'modulo' && parts[3]) {
        const module = course.modules.find((item) => item.number === Number(parts[3]));
        if (module) { renderModule(course, module); return; }
      }
      renderCourse(course);
      return;
    }
    if (parts[0] === 'book' && parts[1]) {
      const course = courseById(parts[1]);
      if (course) { renderBook(course); return; }
    }
    if (parts[0] === 'prova' && parts[1]) {
      const course = courseById(parts[1]);
      if (course) { renderAssessment(course); return; }
    }
    if (parts[0] === 'certificado' && parts[1]) {
      const course = courseById(parts[1]);
      if (course) { renderCertificate(course); return; }
    }
    renderHome();
  }

  const exportButton = document.getElementById('export-backup');
  const clearButton = document.getElementById('clear-data');
  function clearLearningState(reason) {
    state = emptyState();
    privateRevocationCredentials = [];
    identityEpoch += 1;
    if (reason) saveStatus.textContent = reason;
    render();
    dispatchLearningChange('identity-clear', true);
    return true;
  }
  function updateAccountControls() {
    exportButton.hidden = accessMode !== 'account';
    clearButton.hidden = accessMode !== 'account';
    saveStatus.textContent = accessMode === 'account' ? 'Andamento associado à conta após confirmação do serviço.' : `Conteúdo aberto. ${TEMPORARY_PROGRESS_WARNING}`;
  }
  exportButton.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), app: 'EU+ Missão', state: getLearningState() }, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'euplus-missao-meu-progresso.json';
    a.click();
    URL.revokeObjectURL(url);
    saveStatus.textContent = 'Cópia do progresso baixada para este dispositivo.';
  });
  clearButton.addEventListener('click', () => {
    if (!window.confirm('Apagar o andamento desta sessão? Isso não apaga os dados da sua conta EU+ nem cópias legadas deste navegador.')) return;
    state = emptyState();
    saveStatus.textContent = 'A cópia local foi apagada; o progresso da conta permanece.';
    render();
    dispatchLearningChange('clear-data', true);
  });
  window.addEventListener('beforeprint', () => {
    document.querySelectorAll('#app textarea, #app input[type="text"]').forEach((field) => {
      const mirror = el('div', 'print-value', field.value || ' ');
      field.insertAdjacentElement('afterend', mirror);
      field.classList.add('print-value-source');
    });
  });
  window.addEventListener('afterprint', () => {
    document.querySelectorAll('.print-value').forEach((element) => element.remove());
    document.querySelectorAll('.print-value-source').forEach((field) => field.classList.remove('print-value-source'));
  });
  window.addEventListener('hashchange', () => {
    if (saveStatus.textContent.includes('Teste aprovado')) saveStatus.textContent = accessMode === 'account' ? 'Seu andamento está associado à sua conta.' : `Conteúdo aberto. ${TEMPORARY_PROGRESS_WARNING}`;
    pendingRouteFocusHash = location.hash;
    render();
  });
  let curriculumLoading = false;
  let curriculumLoaded = false;
  function syncCourseList() {
    return courses.map((course) => ({
      course_id: course.course_id,
      modules: (Array.isArray(course.modules) ? course.modules : []).map((module) => ({ number: module.number, leadership_profile_tool: module.leadership_profile_tool === true })),
      final_assessment: { rubric: Array.isArray(course.final_assessment && course.final_assessment.rubric) ? course.final_assessment.rubric.map(() => true) : [] }
    }));
  }
  function normalizeLegacyState(legacy) {
    const normalized = {};
    LEARNING_SECTIONS.forEach((section) => { normalized[section] = cloneLearningState(legacy[section] || {}); });
    return normalized;
  }
  window.EUPlusFrontStagingBridge = {
    getCourses: function () { return syncCourseList(); },
    getProgress: function (course) { return window.EUPlusCourseSyncProgress.deriveCourseMarkers(course, state, 'missao'); },
    getLearningState: getLearningState,
    clearLearningState: clearLearningState,
    replaceLearningState: replaceLearningState,
    getMode: function () { return accessMode; },
    getAccountIdentity: function () { return accountIdentity || ''; },
    getIdentityEpoch: function () { return identityEpoch; },
    normalizeLegacy: normalizeLegacyState
  };
  window.EUPlusCertificateDelivery = {
    receiveIssueResult: receiveCertificateIssueResult
  };
  function loadCurriculum() {
    if (curriculumLoading) return;
    if (curriculumLoaded) { render(); return; }
    curriculumLoading = true;
    fetch('./data/cursos.json')
      .then((response) => { if (!response.ok) throw new Error('Não foi possível carregar o manifesto dos cursos.'); return response.json(); })
      .then(async (manifest) => {
        if (!Array.isArray(manifest) || manifest.length !== 10) throw new Error('A trilha precisa conter os 10 cursos previstos.');
        courses = await Promise.all(manifest.map(async (course) => {
          if (!Array.isArray(course.module_files) || course.module_files.length !== 7) throw new Error(`${course.course_id} precisa apontar para os sete arquivos de módulo.`);
          const modules = await Promise.all(course.module_files.map(async (file, index) => {
            const response = await fetch(`./data/${file}`);
            if (!response.ok) throw new Error(`Não foi possível carregar ${course.course_id}, módulo ${index + 1}.`);
            const module = await response.json();
            if (module.number !== index + 1) throw new Error(`A ordem dos arquivos de ${course.course_id} está inconsistente.`);
            return module;
          }));
          return { ...course, modules };
        }));
        curriculumLoaded = true;
        curriculumLoading = false;
        render();
      })
      .catch((error) => {
        curriculumLoading = false;
        const panel = el('section', 'loading-panel');
        panel.append(el('p', 'eyebrow', 'EU+ MISSAO'), el('h1', '', 'Não foi possível abrir os cursos'), el('p', '', `${error.message} Se você abriu o arquivo diretamente, inicie um servidor local conforme as instruções do README.`), link('Recarregar', '#trilha'));
        setMain(panel);
      });
  }
  window.addEventListener('euplus:access-mode-changed', (event) => {
    const detail = event.detail || {};
    if (detail.frontId && detail.frontId !== 'missao') return;
    // Eventos de logout/expiração não podem fechar o conteúdo público.
    const nextMode = detail.mode === 'account' ? 'account' : 'temporary';
    const nextIdentity = typeof detail.identityKey === 'string' ? detail.identityKey : '';
    if (accessMode === 'account' && nextMode !== 'account') {
      clearLearningState('A sessão da conta foi encerrada; o estado local foi limpo.');
      accountIdentity = null;
    } else if (nextMode === 'account' && accountIdentity && nextIdentity && accountIdentity !== nextIdentity) {
      clearLearningState('A conta ativa mudou; o estado anterior foi removido.');
    }
    if (nextMode === 'account') accountIdentity = nextIdentity || accountIdentity;
    if (nextMode === 'account' && typeof detail.saveConsent === 'boolean') {
      saveStatus.textContent = detail.saveConsent ? 'Andamento associado à conta após confirmação do salvamento.' : 'Andamento permanece somente neste navegador; o salvamento em conta foi revogado.';
    }
    accessMode = nextMode;
    updateAccountControls();
    // clearLearningState() may render while the previous mode is still active.
    // Render again after committing the new mode so logout/expiration cannot leave
    // a previously visible Book (or any other learning screen) in the main area.
    render();
    if (accessMode === 'account' && detail.isNewAccount === true) saveStatus.textContent = 'Andamento local pronto; confirmação do salvamento em conta pendente.';
    if (accessMode === 'temporary') saveStatus.textContent = `Conteúdo aberto. ${TEMPORARY_PROGRESS_WARNING}`;
    loadCurriculum();
  });
  updateAccountControls();
  render();
  // O conteúdo público deve carregar sem esperar cadastro, código ou backend.
  loadCurriculum();
  window.dispatchEvent(new CustomEvent('euplus:front-ready'));
})();
