/*
 * Validacao de deploy dentro da janela do runner (mesmo cabecalho, minimizar e ancorar). O QA cola a lista de cards, a IA
 * monta o plano e ele percorre CARD A CARD na pagina alvo: aprova o card, ou registra o que encontrar (achado, evidencia,
 * bug) e segue para o proximo. No fim gera o relatorio com o veredito. Regras e textos em domain/deployValidation.js.
 */
import { escapeHtml } from '../dashboard/helpers.js';
import { sendRuntimeMessage } from '../shared/runtime.js';
import { RuntimeActions } from '../../../contracts/runtimeActions.js';
import { S } from './state.js';
import { copyText } from './envInfo.js';
import { showToast } from './toast.js';
import { startProbe, probeSummary, probeSince } from './probeClient.js';
import { captureEvidence, readImageFile } from './deployEvidence.js';
import { consoleText, askAbout } from './deployChat.js';
import { formatProbeEvents } from '../../../domain/probeEvents.js';
import { openDeployBugDialog } from './deployBugDialog.js';
import {
    D, discardSession, initDeployStore, readSavedSession, resumeSession, startSession, updateSession
} from './deployStore.js';
import {
    ENVIRONMENTS, PRIORITIES, READINESS_ITEMS, STATUSES, VERDICTS, addEvidence, addFinding, approveCard, buildChatSummary, buildCsv,
    buildHtmlReport, buildMarkdownReport, setReadiness,
    cardOrder, cardStatus, cardsForBackend, createSession, environmentLabel, finalVerdict, guessEnvironment, mergeCardData,
    parseCardList, priorityLabel, removeEvidence, setCheckNotes, setCheckStatus, setCurrentCard, setGeneralNotes, setQaVerdict,
    setReport, statusLabel, suggestVerdict, summarize, toBackendSession, verdictLabel
} from '../../../domain/deployValidation.js';

const ROOT = '[data-dv-root]';
const STATUS_TONE = { pending: 'neutral', passed: 'success', failed: 'danger', blocked: 'warning', skipped: 'neutral' };
const VERDICT_TONE = { approved: 'success', approved_with_caveats: 'warning', rejected: 'danger', inconclusive: 'neutral' };
const PRIORITY_TONE = { critical: 'danger', high: 'warning', medium: 'info', low: 'neutral' };
const CARD_MARK = { approved: ['success', 'OK'], findings: ['danger', '!'], blocked: ['warning', 'B'], partial: ['info', '…'], pending: ['neutral', '·'] };

let busy = false;
const setupDraft = { environment: '', url: '', version: '', list: '', notes: '' };
let openChecks = new Set();
let savedOffer = null;
let host = null; // { info, content } da janela do runner
let wired = false;
let autoStart = false; // pedido vindo do Azure: monta o plano assim que a janela abre
let enteredRef = '';
let enteredAt = Date.now(); // quando o QA abriu o card atual (para separar os erros de console de cada card)

const $ = (sel) => host?.content.querySelector(`${ROOT} ${sel}`);
const badge = (tone, text) => `<span class="qualiflow-badge qualiflow-badge-${tone}">${escapeHtml(text)}</span>`;

function call(message) {
    return new Promise((resolve, reject) => {
        sendRuntimeMessage(message, (res) => {
            if (!res || res.error) reject(new Error(res?.error || 'Sem resposta do QualiFlow. Recarregue a página.'));
            else resolve(res);
        });
    });
}

/** Pedido feito no Azure (lista, ambiente, versao): preenche o formulario e pede para montar o plano ao abrir a janela. */
export function applyPendingStart(pending) {
    setupDraft.environment = pending.environment;
    setupDraft.url = pending.url || location.origin;
    setupDraft.version = pending.version || '';
    setupDraft.list = pending.list || '';
    setupDraft.notes = pending.notes || '';
    autoStart = true;
}

/** Chamado pela janela do runner no modo "deploy": desenha a tela atual dentro dela. */
export function renderDeploy(info, content) {
    host = { info, content };
    initDeployStore();
    startProbe();
    if (!wired) {
        wired = true;
        content.addEventListener('click', onClick);
        content.addEventListener('input', onInput);
        content.addEventListener('change', onChange);
        content.addEventListener('toggle', onToggle, true);
        content.addEventListener('keydown', (e) => { if (e.target.closest(ROOT)) e.stopPropagation(); });
        document.addEventListener('qualiflow:probe-event', refreshConsoleLine);
        document.addEventListener('qualiflow:deploy-rerender', render);
    }
    if (D.session) { render(); return; }
    readSavedSession((snap) => {
        savedOffer = snap;
        render();
        if (autoStart && !snap) generatePlan(); // com uma validacao salva, o QA escolhe entre retomar e recomecar
        autoStart = false;
    });
}

export function useChatTextAsNote(checkId, text) {
    if (!D.session || !checkId) return;
    const cur = D.session.checks.find((c) => c.id === checkId)?.notes || '';
    updateSession(setCheckNotes(D.session, checkId, cur ? `${cur}\n${String(text).trim()}` : String(text).trim()));
    openChecks.add(checkId);
    render();
    showToast('Texto adicionado à anotação do item. Revise.');
}

function currentRef() {
    const s = D.session;
    const order = cardOrder(s);
    return order.includes(s.currentRef) ? s.currentRef : order[0];
}

function render() {
    if (!host || !host.content.isConnected) return;
    const top = host.content.scrollTop;
    const s = D.session;
    host.info.innerHTML = s
        ? `<div class="qualiflow-run-session-line"><span class="qualiflow-run-eyebrow">DEPLOY &middot; ${escapeHtml(environmentLabel(s.environment))}</span>
            <span class="qualiflow-run-session-name">${escapeHtml([s.version && `v${s.version}`, s.url].filter(Boolean).join(' · ') || `${s.cards.length} card(s)`)}</span></div>`
        : '';
    host.content.innerHTML = `<div class="qualiflow-deploy-body" data-dv-root>${!s ? setupHtml() : D.view === 'report' ? reportHtml() : runHtml()}</div>`;
    host.content.scrollTop = top;
    refreshConsoleLine();
}

// ------------------------------------------------------------------------------------------ preparacao

function setupHtml() {
    const d = setupDraft;
    if (!d.environment) { d.environment = guessEnvironment(location.href); d.url = location.origin; }
    const offer = savedOffer
        ? `<div class="qualiflow-card qualiflow-deploy-offer"><strong>Validação em andamento</strong>
            <span>${escapeHtml(environmentLabel(savedOffer.environment))} · ${summarize(savedOffer.checks).percent}% concluída · ${escapeHtml(new Date(savedOffer.updatedAt).toLocaleString('pt-BR'))}</span>
            <div class="qualiflow-deploy-row"><button type="button" class="qualiflow-btn-inline qualiflow-btn-sm" data-dv="resume">Retomar</button>
            <button type="button" class="qualiflow-btn-inline qualiflow-btn-sm qualiflow-run-tool-btn" data-dv="discard-saved">Descartar</button></div></div>`
        : '';
    return `${offer}
        <p class="qualiflow-hub-muted">Cole os cards do deploy (um por linha: número do card, link ou só o título). A IA monta o plano de validação para o ambiente escolhido.</p>
        <div class="qualiflow-deploy-env" role="radiogroup" aria-label="Ambiente">
            ${ENVIRONMENTS.map((e) => `<button type="button" role="radio" aria-checked="${e.key === d.environment}" class="qualiflow-deploy-envbtn${e.key === d.environment ? ' is-on' : ''}" data-env="${e.key}" title="${escapeHtml(e.hint)}">${e.label}</button>`).join('')}
        </div>
        <p class="qualiflow-hub-muted" id="qualiflow-dv-envhint">${escapeHtml(ENVIRONMENTS.find((e) => e.key === d.environment)?.hint || '')}</p>
        <label class="qualiflow-run-bug-field"><span>Endereço do ambiente</span>
            <input class="qualiflow-input-edit" type="text" data-draft="url" value="${escapeHtml(d.url)}"></label>
        <label class="qualiflow-run-bug-field"><span>Versão / release (opcional)</span>
            <input class="qualiflow-input-edit" type="text" data-draft="version" value="${escapeHtml(d.version)}" placeholder="ex.: 2.14.0"></label>
        <label class="qualiflow-run-bug-field"><span>Cards do deploy</span>
            <textarea class="qualiflow-textarea-edit" rows="7" data-draft="list" placeholder="12345 - Filtro de pedidos&#10;12346&#10;https://dev.azure.com/org/proj/_workitems/edit/12347&#10;Ajuste visual no rodapé">${escapeHtml(d.list)}</textarea></label>
        <label class="qualiflow-run-bug-field"><span>Observações para a IA (opcional)</span>
            <textarea class="qualiflow-textarea-edit" rows="2" data-draft="notes" placeholder="ex.: foco no fluxo de checkout; usuário de teste: qa@exemplo.com">${escapeHtml(d.notes)}</textarea></label>
        <div id="qualiflow-dv-msg" class="qualiflow-run-ev-msg" role="status" aria-live="polite"></div>
        <button type="button" class="qualiflow-btn qualiflow-btn-primary" data-dv="plan" ${busy ? 'disabled' : ''}>Gerar plano de validação</button>`;
}

function setMsg(text, bad = false) {
    const el = $('#qualiflow-dv-msg');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-error', bad);
}

async function generatePlan() {
    if (busy) return;
    const { cards: parsed, truncated } = parseCardList(setupDraft.list);
    if (!parsed.length) { setMsg('Cole ao menos um card.', true); return; }
    busy = true;
    const btn = $('[data-dv="plan"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Lendo os cards…'; }
    setMsg('');
    try {
        const byId = {};
        await Promise.all(parsed.filter((c) => c.id).map(async (c) => {
            try { byId[c.id] = (await call({ action: RuntimeActions.GET_WORK_ITEM_CRITERIA, workItemId: c.id })).data; } catch { /* sem acesso ao card: segue com o texto */ }
        }));
        const cards = mergeCardData(parsed, byId);
        const missing = cards.filter((c) => !c.found).length;
        if (btn) btn.textContent = 'Montando o plano…';
        const { plan } = await call({
            action: RuntimeActions.DEPLOY_PLAN, environment: setupDraft.environment, cards: cardsForBackend(cards), notes: setupDraft.notes
        });
        startSession(createSession({ environment: setupDraft.environment, url: setupDraft.url.trim(), version: setupDraft.version.trim(), cards, plan }));
        openChecks = new Set();
        render();
        if (truncated) showToast('Só os 25 primeiros cards foram considerados.', { kind: 'warn' });
        if (missing) showToast(`${missing} card(s) não foram encontrados no board: usei só o texto colado.`, { kind: 'warn' });
    } catch (err) {
        const stale = /\b404\b/.test(err.message) ? ' O backend em uso não tem a validação de deploy: atualize/reinicie o backend (ou aponte para o local em Configurações).' : '';
        setMsg(`Não consegui gerar o plano: ${err.message}.${stale}`, true);
    } finally {
        busy = false;
        const again = $('[data-dv="plan"]');
        if (again) { again.disabled = false; again.textContent = 'Gerar plano de validação'; }
    }
}

// ------------------------------------------------------------------------------------------ execucao

function progressHtml(s) {
    const n = summarize(s.checks);
    const sug = suggestVerdict(s.checks);
    return `<div class="qualiflow-deploy-progress">
        <div class="qualiflow-deploy-progress-top"><strong>Progresso do deploy</strong><span class="qualiflow-deploy-pct">${n.percent}%</span></div>
        <div class="qualiflow-deploy-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${n.percent}"><span style="width:${n.percent}%"></span></div>
        <div class="qualiflow-deploy-counts">${badge('success', `${n.passed} ok`)}${badge('danger', `${n.failed} falha`)}${badge('warning', `${n.blocked} bloq.`)}${badge('neutral', `${n.pending} pend.`)}
            <span class="qualiflow-deploy-sug" title="${escapeHtml(sug.reasons.join(' '))}">Tendência: ${badge(VERDICT_TONE[sug.verdict], verdictLabel(sug.verdict))}</span></div>
        <div class="qualiflow-deploy-console" id="qualiflow-dv-console"></div></div>`;
}

function refreshConsoleLine() {
    const el = $('#qualiflow-dv-console');
    if (!el) return;
    if (!S.probeEnabled) { el.textContent = 'Captura de console e rede desligada.'; return; }
    const p = probeSummary();
    el.innerHTML = `Página: ${p.errors ? `<span class="is-bad">${p.errors} erro(s) de console</span>` : '0 erros de console'} · ${p.failedRequests ? `<span class="is-bad">${p.failedRequests} requisição(ões) com falha</span>` : '0 requisições com falha'}`;
    refreshCardLog();
}

function cardEvents() {
    return D.session && D.view === 'run' ? probeSince(enteredAt).filter((ev) => ev.type !== 'console' || ev.level === 'error') : [];
}

function refreshCardLog() {
    const el = $('#qualiflow-dv-cardlog');
    if (!el) return;
    const events = cardEvents();
    el.hidden = !events.length;
    if (!events.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<span>A página registrou <strong>${events.length}</strong> erro(s) de console ou rede desde que você abriu este card.</span>
        <button type="button" class="qualiflow-hub-btn" data-dv="log-finding">Registrar como achado</button>`;
}

function checkHtml(c) {
    const open = openChecks.has(c.id) || D.focusCheckId === c.id;
    const evs = c.evidences.map((e) => (e.dataUrl
        ? `<span class="qualiflow-deploy-thumb"><button type="button" data-dv="zoom" data-ev="${e.id}" data-check="${c.id}" aria-label="Ampliar ${escapeHtml(e.name)}"><img alt="${escapeHtml(e.name)}" src="${escapeHtml(e.dataUrl)}"></button><button type="button" class="qualiflow-deploy-thumb-x" data-dv="rm-ev" data-ev="${e.id}" data-check="${c.id}" aria-label="Remover evidência">&times;</button></span>`
        : `<span class="qualiflow-hub-muted">${escapeHtml(e.name)} (imagem não guardada)</span>`)).join('');
    return `<details class="qualiflow-deploy-check s-${c.status}" data-check="${c.id}"${open ? ' open' : ''}>
        <summary><span class="qualiflow-deploy-check-title">${escapeHtml(c.title)}</span>${badge(PRIORITY_TONE[c.priority], priorityLabel(c.priority))}${badge(STATUS_TONE[c.status], statusLabel(c.status))}</summary>
        <div class="qualiflow-deploy-check-body">
            <div class="qualiflow-hub-muted">${escapeHtml(c.category)}${c.manual ? ' · adicionada por você' : ''}</div>
            ${c.steps.length ? `<ol class="qualiflow-deploy-steps">${c.steps.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ol>` : ''}
            <div class="qualiflow-deploy-expected"><strong>Esperado:</strong> ${escapeHtml(c.expected)}</div>
            <div class="qualiflow-deploy-statusrow" role="group" aria-label="Resultado">
                ${STATUSES.filter((x) => x.key !== 'pending').map((x) => `<button type="button" class="qualiflow-deploy-st st-${x.key}${c.status === x.key ? ' is-on' : ''}" data-dv="status" data-check="${c.id}" data-status="${x.key}" aria-pressed="${c.status === x.key}">${x.label}</button>`).join('')}
                ${c.status !== 'pending' ? `<button type="button" class="qualiflow-hub-link" data-dv="status" data-check="${c.id}" data-status="pending">Limpar</button>` : ''}
            </div>
            <textarea class="qualiflow-textarea-edit" rows="2" data-notes="${c.id}" placeholder="Anotações: o que você viu, dados usados, dúvidas…" aria-label="Anotações do item">${escapeHtml(c.notes)}</textarea>
            <div class="qualiflow-deploy-evs">${evs}</div>
            <div class="qualiflow-deploy-row">
                <button type="button" class="qualiflow-hub-btn" data-dv="capture" data-check="${c.id}">Capturar tela</button>
                <button type="button" class="qualiflow-hub-btn" data-dv="attach" data-check="${c.id}">Anexar imagem</button>
                <button type="button" class="qualiflow-hub-btn" data-dv="ask" data-check="${c.id}">Perguntar à IA</button>
                <button type="button" class="qualiflow-hub-btn qualiflow-deploy-bugbtn" data-dv="bug" data-check="${c.id}">Criar bug</button>
            </div>
            ${c.bugs.length ? `<div class="qualiflow-deploy-bugs">${c.bugs.map((b) => badge('danger', `Bug #${b.id}`)).join('')}</div>` : ''}
        </div></details>`;
}

function stepperHtml(s, ref) {
    return `<nav class="qualiflow-deploy-stepper" aria-label="Cards do deploy">${cardOrder(s).map((r, i) => {
        const [tone, mark] = CARD_MARK[cardStatus(s, r)];
        const name = r === 'geral' ? 'Geral' : (s.cards.find((c) => c.ref === r)?.title || r);
        return `<button type="button" class="qualiflow-deploy-chip is-${tone}${r === ref ? ' is-current' : ''}" data-dv="goto" data-ref="${escapeHtml(r)}" title="${escapeHtml(name)}" aria-current="${r === ref}"><b>${mark}</b><span>${i + 1}. ${escapeHtml(name.slice(0, 22))}</span></button>`;
    }).join('')}</nav>`;
}

function cardHeaderHtml(s, ref) {
    if (ref === 'geral') return `<h3 class="qualiflow-deploy-card-title">Verificações gerais</h3><p class="qualiflow-hub-muted">Smoke e regressão do ambiente: login, navegação, telas principais e erros no console.</p>`;
    const c = s.cards.find((x) => x.ref === ref);
    const crit = c?.acceptance_criteria && c.acceptance_criteria !== '(vazio)' ? c.acceptance_criteria : '';
    return `<h3 class="qualiflow-deploy-card-title">${c?.id ? `#${escapeHtml(c.id)} · ` : ''}${escapeHtml(c?.title || ref)}${c?.url ? ` <a href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer" class="qualiflow-hub-link">abrir card</a>` : ''}</h3>
        ${c?.type || c?.areas?.length ? `<div class="qualiflow-hub-muted">${escapeHtml(c.type || '')} ${(c.areas || []).map((a) => badge('accent', a)).join(' ')}</div>` : ''}
        ${crit ? `<details class="qualiflow-deploy-plan"><summary>Critérios de aceite</summary><div class="qualiflow-deploy-rich">${escapeHtml(crit).replace(/\n/g, '<br>')}</div></details>` : ''}`;
}

function runHtml() {
    const s = D.session;
    const ref = currentRef();
    const order = cardOrder(s);
    const idx = order.indexOf(ref);
    const last = idx === order.length - 1;
    if (enteredRef !== ref) { enteredRef = ref; enteredAt = Date.now(); }
    const own = s.checks.filter((c) => c.cardRef === ref);
    const planned = own.filter((c) => !c.manual);
    const findings = own.filter((c) => c.manual);
    const plan = (s.summary || s.preconditions.length || s.risks.length)
        ? `<details class="qualiflow-deploy-plan"><summary>Plano, pré-requisitos e riscos</summary>
            ${s.summary ? `<p>${escapeHtml(s.summary)}</p>` : ''}
            ${s.preconditions.length ? `<strong>Antes de começar</strong><ul>${s.preconditions.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
            ${s.risks.length ? `<strong>Onde pode quebrar</strong><ul>${s.risks.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}</details>`
        : '';
    return `${progressHtml(s)}${plan}${stepperHtml(s, ref)}
        <section class="qualiflow-deploy-card">
            <div class="qualiflow-run-eyebrow">Card ${idx + 1} de ${order.length} ${badge(CARD_MARK[cardStatus(s, ref)][0], { approved: 'Aprovado', findings: 'Com achados', blocked: 'Bloqueado', partial: 'Em andamento', pending: 'Pendente' }[cardStatus(s, ref)])}</div>
            ${cardHeaderHtml(s, ref)}
            <div class="qualiflow-deploy-cardlog" id="qualiflow-dv-cardlog" hidden></div>
            <h4 class="qualiflow-deploy-sub">O que conferir</h4>
            ${planned.length ? planned.map(checkHtml).join('') : '<p class="qualiflow-hub-muted">Sem verificações no plano para este card: navegue pela tela, confira os critérios e registre o que encontrar.</p>'}
            <h4 class="qualiflow-deploy-sub">Achados${findings.length ? ` (${findings.length})` : ''}</h4>
            ${findings.map(checkHtml).join('')}
            <div class="qualiflow-deploy-addrow">
                <input class="qualiflow-input-edit" type="text" id="qualiflow-dv-add-title" placeholder="Encontrou algo? Descreva (ex.: botão Salvar some em tela pequena)">
                <select class="qualiflow-select-input" id="qualiflow-dv-add-prio" aria-label="Prioridade">${PRIORITIES.map((p) => `<option value="${p.key}"${p.key === 'medium' ? ' selected' : ''}>${p.label}</option>`).join('')}</select>
                <button type="button" class="qualiflow-hub-btn" data-dv="add-finding">Registrar achado</button>
            </div>
        </section>
        <div class="qualiflow-deploy-nav">
            <button type="button" class="qualiflow-btn-inline qualiflow-btn-sm qualiflow-run-tool-btn" data-dv="prev" ${idx === 0 ? 'disabled' : ''}>&lsaquo; Anterior</button>
            <button type="button" class="qualiflow-btn-inline qualiflow-btn-sm qualiflow-btn-success" data-dv="approve-card" title="Marca como aprovado o que ainda está pendente neste card">Aprovar card${last ? '' : ' e avançar'}</button>
            ${last ? '<button type="button" class="qualiflow-btn-inline qualiflow-btn-sm" data-dv="finish">Finalizar</button>' : '<button type="button" class="qualiflow-btn-inline qualiflow-btn-sm qualiflow-run-tool-btn" data-dv="next">Próximo &rsaquo;</button>'}
        </div>
        <label class="qualiflow-run-bug-field"><span>Anotações gerais da validação</span>
            <textarea class="qualiflow-textarea-edit" rows="3" data-general placeholder="Observações do ambiente, atrasos, pendências com o time…">${escapeHtml(s.generalNotes)}</textarea></label>
        <input type="file" accept="image/*" hidden id="qualiflow-dv-file">
        <div class="qualiflow-deploy-row qualiflow-deploy-foot">
            <button type="button" class="qualiflow-hub-link" data-dv="finish">Ir para o relatório</button>
            <button type="button" class="qualiflow-hub-link" data-dv="abandon">Descartar validação</button></div>`;
}

// ------------------------------------------------------------------------------------------ relatorio

function reportHtml() {
    const s = D.session;
    const sug = suggestVerdict(s.checks);
    const verdict = finalVerdict(s);
    const r = s.report;
    const list = (title, items) => (items?.length ? `<h4>${title}</h4><ul>${items.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : '');
    return `<div class="qualiflow-deploy-verdict v-${verdict}"><span>Veredito</span><strong>${escapeHtml(verdictLabel(verdict))}</strong></div>
        <p class="qualiflow-hub-muted">Sugerido pelas regras: ${escapeHtml(verdictLabel(sug.verdict))}. ${escapeHtml(sug.reasons.join(' '))}</p>
        <label class="qualiflow-run-bug-field"><span>Seu veredito final (opcional: substitui o sugerido)</span>
            <select class="qualiflow-select-input" data-qa-verdict><option value="">Usar o da IA / das regras</option>
            ${VERDICTS.map((v) => `<option value="${v.key}"${s.qaVerdict === v.key ? ' selected' : ''}>${v.label}</option>`).join('')}</select></label>
        <fieldset class="qualiflow-run-bug-include"><legend>Prontidão da release (go/no-go)</legend>
            ${READINESS_ITEMS.map((i) => `<label><input type="checkbox" data-readiness="${i.key}"${s.readiness?.[i.key] ? ' checked' : ''}> ${escapeHtml(i.label)}</label>`).join('')}
        </fieldset>
        ${r ? `<section class="qualiflow-deploy-reportbox"><h4>Resumo executivo</h4><p>${escapeHtml(r.executiveSummary)}</p>
            ${list('Achados', r.findings)}${list('Riscos residuais', r.risks)}${list('Recomendações', r.recommendations)}
            ${r.rollbackAdvice ? `<h4>Rollback</h4><p>${escapeHtml(r.rollbackAdvice)}</p>` : ''}</section>`
        : '<p class="qualiflow-hub-muted">Gere o relatório com a IA para ter o resumo executivo, os achados e as recomendações. As regras garantem que ela nunca seja mais branda que os resultados.</p>'}
        <div id="qualiflow-dv-msg" class="qualiflow-run-ev-msg" role="status" aria-live="polite"></div>
        <div class="qualiflow-deploy-row">
            <button type="button" class="qualiflow-btn qualiflow-btn-primary" data-dv="report" ${busy ? 'disabled' : ''}>${r ? 'Gerar de novo' : 'Gerar relatório com IA'}</button>
            <button type="button" class="qualiflow-hub-btn" data-dv="copy-md">Copiar Markdown</button>
            <button type="button" class="qualiflow-hub-btn" data-dv="dl-html">Baixar HTML</button>
            <button type="button" class="qualiflow-hub-btn" data-dv="copy-chat" title="Mensagem curta para Slack, Teams ou e-mail">Copiar resumo (Slack/Teams)</button>
            <button type="button" class="qualiflow-hub-btn" data-dv="dl-csv">Baixar CSV</button></div>
        <div class="qualiflow-deploy-row qualiflow-deploy-foot">
            <button type="button" class="qualiflow-hub-link" data-dv="back">Voltar à validação</button>
            <button type="button" class="qualiflow-hub-link" data-dv="new">Encerrar e começar outra</button></div>`;
}

async function generateReport() {
    if (busy) return;
    const s = D.session;
    busy = true;
    const btn = $('[data-dv="report"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Gerando relatório…'; }
    setMsg('');
    try {
        const { report } = await call({ action: RuntimeActions.DEPLOY_REPORT, session: toBackendSession(s, consoleText()), qaVerdict: s.qaVerdict });
        updateSession(setReport(D.session, report));
    } catch (err) {
        setMsg(`Não consegui gerar o relatório: ${err.message}`, true);
    } finally {
        busy = false;
        render();
    }
}

function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ------------------------------------------------------------------------------------------ eventos

function zoom(src) {
    const o = document.createElement('div');
    o.className = 'qualiflow-root qualiflow-deploy-zoom';
    o.innerHTML = `<img alt="Evidência ampliada" src="${escapeHtml(src)}">`;
    o.addEventListener('click', () => o.remove());
    document.body.appendChild(o);
}

async function addImage(checkId, getImage, okText) {
    try {
        updateSession(addEvidence(D.session, checkId, await getImage()));
        openChecks.add(checkId);
        render();
        showToast(okText, { kind: 'success' });
    } catch (err) {
        showToast(`Não consegui anexar: ${err.message}`, { kind: 'warn' });
    }
}

function go(ref) {
    updateSession(setCurrentCard(D.session, ref));
    openChecks = new Set();
    render();
    host.content.scrollTop = 0;
}

function onClick(e) {
    if (!e.target.closest(ROOT)) return;
    const envBtn = e.target.closest('[data-env]');
    if (envBtn) {
        setupDraft.environment = envBtn.dataset.env;
        render();
        return;
    }
    const act = e.target.closest('[data-dv]');
    if (!act) return;
    const id = act.dataset.check;
    const s = D.session;
    const order = s ? cardOrder(s) : [];
    switch (act.dataset.dv) {
        case 'plan': generatePlan(); break;
        case 'resume': resumeSession(savedOffer); savedOffer = null; render(); break;
        case 'discard-saved': discardSession(); savedOffer = null; render(); break;
        case 'goto': go(act.dataset.ref); break;
        case 'prev': go(order[Math.max(0, order.indexOf(currentRef()) - 1)]); break;
        case 'next': go(order[Math.min(order.length - 1, order.indexOf(currentRef()) + 1)]); break;
        case 'approve-card': {
            const ref = currentRef();
            const approved = approveCard(s, ref);
            updateSession(approved);
            const at = order.indexOf(ref);
            if (cardStatus(approved, ref) !== 'approved') showToast('Card com falha ou bloqueio: ficou registrado, sem aprovar tudo.', { kind: 'warn' });
            if (at < order.length - 1) go(order[at + 1]); else { openChecks = new Set(); render(); showToast('Último card. Revise e finalize.', { kind: 'success' }); }
            break;
        }
        case 'status': {
            const next = setCheckStatus(s, id, act.dataset.status);
            updateSession(next);
            if (act.dataset.status === 'failed' || act.dataset.status === 'blocked') openChecks.add(id);
            render();
            break;
        }
        case 'capture': addImage(id, () => captureEvidence(id), 'Tela capturada e anexada ao item.'); break;
        case 'attach':
            $('#qualiflow-dv-file').dataset.check = id;
            $('#qualiflow-dv-file').click();
            break;
        case 'ask': openChecks.add(id); D.focusCheckId = id; askAbout(id, useChatTextAsNote); break;
        case 'bug': openDeployBugDialog(id); break;
        case 'zoom': { const ev = s.checks.find((c) => c.id === id)?.evidences.find((x) => x.id === act.dataset.ev); if (ev?.dataUrl) zoom(ev.dataUrl); break; }
        case 'rm-ev': updateSession(removeEvidence(s, id, act.dataset.ev)); render(); break;
        case 'add-finding': {
            const title = $('#qualiflow-dv-add-title').value;
            if (!title.trim()) { showToast('Descreva o que você encontrou.', { kind: 'warn' }); break; }
            const next = addFinding(s, currentRef(), { title, priority: $('#qualiflow-dv-add-prio').value });
            updateSession(next);
            openChecks.add(next.checks[next.checks.length - 1].id);
            render();
            break;
        }
        case 'log-finding': {
            const events = cardEvents();
            if (!events.length) break;
            const next = addFinding(s, currentRef(), {
                title: 'Erros de console/rede ao navegar neste card', priority: 'medium',
                notes: formatProbeEvents(events, (t) => new Date(t).toLocaleTimeString('pt-BR'))
            });
            updateSession(next);
            enteredAt = Date.now();
            openChecks.add(next.checks[next.checks.length - 1].id);
            render();
            break;
        }
        case 'copy-chat': copyText(buildChatSummary(s)).then(() => showToast('Resumo copiado para colar no Slack/Teams.', { kind: 'success' })); break;
        case 'dl-csv': download(`validacao-deploy-${s.environment}-${new Date().toISOString().slice(0, 10)}.csv`, `\uFEFF${buildCsv(s)}`, 'text/csv'); break;
        case 'finish': {
            const n = summarize(s.checks);
            if (n.pending && !confirm(`${n.pending} verificação(ões) ainda estão pendentes e entram no relatório como não executadas. Continuar?`)) break;
            D.view = 'report';
            render();
            break;
        }
        case 'back': D.view = 'run'; render(); break;
        case 'report': generateReport(); break;
        case 'copy-md': copyText(buildMarkdownReport(s)).then(() => showToast('Relatório (Markdown) copiado.', { kind: 'success' })); break;
        case 'dl-html': download(`validacao-deploy-${s.environment}-${new Date().toISOString().slice(0, 10)}.html`, buildHtmlReport(s), 'text/html'); break;
        case 'new':
            if (confirm('Encerrar esta validação? Baixe ou copie o relatório antes: ela será apagada.')) { discardSession(); render(); }
            break;
        case 'abandon':
            if (confirm('Descartar esta validação e tudo o que foi anotado?')) { discardSession(); render(); }
            break;
        default: break;
    }
}

function onToggle(e) {
    const id = e.target?.dataset?.check;
    if (!id || !e.target.matches('details.qualiflow-deploy-check')) return;
    if (e.target.open) openChecks.add(id); else openChecks.delete(id);
}

function onInput(e) {
    const t = e.target;
    if (!t.closest(ROOT)) return;
    if (t.dataset.draft) { setupDraft[t.dataset.draft] = t.value; return; }
    if (!D.session) return;
    if (t.dataset.notes) updateSession(setCheckNotes(D.session, t.dataset.notes, t.value));
    else if ('general' in t.dataset) updateSession(setGeneralNotes(D.session, t.value));
}

function onChange(e) {
    const t = e.target;
    if (!t.closest(ROOT)) return;
    if (t.id === 'qualiflow-dv-file' && t.files?.[0]) {
        const file = t.files[0];
        const id = t.dataset.check;
        t.value = '';
        addImage(id, () => readImageFile(file), 'Imagem anexada ao item.');
    } else if (t.dataset.readiness && D.session) {
        updateSession(setReadiness(D.session, t.dataset.readiness, t.checked)); // sem redesenhar: o foco fica no checkbox
    } else if ('qaVerdict' in t.dataset && D.session) {
        updateSession(setQaVerdict(D.session, t.value));
        render();
    }
}
