/*
 * Assistente de QA: chat flutuante (como o HUB e o Console) que usa a IA configurada para apoiar o QA durante a
 * execucao. Cada mensagem leva o contexto atual (card, CT, passo, anotacoes, erros de console); o backend nao guarda
 * conversa. O assistente so aconselha: nada e marcado, anotado ou criado sem o QA. Regras em domain/assistant.js.
 */
import { applyParameters } from '../../../domain/stepParameters.js';
import { escapeHtml } from '../dashboard/helpers.js';
import { sendRuntimeMessage } from '../shared/runtime.js';
import { RuntimeActions } from '../../../contracts/runtimeActions.js';
import { S } from './state.js';
import { setupDrag } from './helpers.js';
import { copyText, environmentInfo } from './envInfo.js';
import { showToast } from './toast.js';
import { buildEnvironmentText } from '../../../domain/runInsights.js';
import { formatProbeEvents, isNoteworthy } from '../../../domain/probeEvents.js';
import { currentStepIndex } from '../../../domain/runTimer.js';
import { plainText } from '../../../domain/runReport.js';
import {
    QUICK_ACTIONS, buildAssistantContext, buildRequestMessages, findQuickAction, renderAssistantText
} from '../../../domain/assistant.js';

const PANEL_ID = 'qualiflow-assistant';
const BTN_ID = 'qualiflow-runner-assistant';
const MAX_CONSOLE_EVENTS = 15;

let history = [];
let historyKey = null;
let busy = false;
let includeConsole = true;
let criteriaCache = { workItemId: null, data: null };

export function isAssistantOpen() {
    return !!document.getElementById(PANEL_ID);
}

function syncButton() {
    document.getElementById(BTN_ID)?.setAttribute('aria-pressed', isAssistantOpen() ? 'true' : 'false');
}

export function toggleAssistant() {
    if (isAssistantOpen()) closeAssistant(); else openAssistant();
}

export function closeAssistant() {
    document.getElementById(PANEL_ID)?.remove();
    syncButton();
}

function runKey() {
    return `${S.activeSession?.workItemId || ''}:${S.runnerState?.runId || ''}`;
}

function activeTc() {
    const st = S.runnerState;
    return st?.testCases?.[st.currentTcIndex] || null;
}

const timeLabel = (t) => new Date(t).toLocaleTimeString('pt-BR');

/** O agente e o assistente recebem os passos com os valores dos parametros no lugar dos @campos. */
function tcWithParameters(tc) {
    if (!tc?.parameters || !Array.isArray(tc.steps)) return tc;
    return { ...tc, steps: tc.steps.map((s) => ({ ...s, action: applyParameters(s.action, tc.parameters), expected: applyParameters(s.expected, tc.parameters) })) };
}

/** Contexto atual da execucao (montado a cada envio: o QA avanca de passo e o console muda). */
export function collectContext() {
    const st = S.runnerState;
    const tc = activeTc();
    const results = tc ? (st.stepResults[tc.id] || []) : [];
    const outcomes = Object.values(st?.finalOutcomes || {});
    const crit = criteriaCache.workItemId === S.activeSession?.workItemId ? criteriaCache.data : null;
    const events = includeConsole ? S.probeEvents.filter(isNoteworthy).slice(-MAX_CONSOLE_EVENTS) : [];
    return buildAssistantContext({
        workItem: S.activeSession ? {
            id: S.activeSession.workItemId,
            title: crit?.title || '',
            description: plainText(crit?.description),
            acceptanceCriteria: plainText(crit?.acceptanceCriteria)
        } : null,
        tc: tcWithParameters(tc),
        stepResults: results,
        stepIndex: tc ? Math.max(0, currentStepIndex(results) >= 0 ? currentStepIndex(results) : results.length - 1) : -1,
        position: st ? `${st.currentTcIndex + 1}/${st.testCases.length}` : '',
        passed: outcomes.filter((o) => o === 'Passed').length,
        failed: outcomes.filter((o) => o === 'Failed').length,
        environmentText: buildEnvironmentText(environmentInfo()),
        consoleText: formatProbeEvents(events, timeLabel),
        notes: S.hubNotes
    });
}

/** Carrega (uma vez por card) os criterios de aceite, para a IA conferir o passo contra eles. */
export function ensureCriteria(done) {
    const id = S.activeSession?.workItemId;
    if (!id || criteriaCache.workItemId === id) { done(); return; }
    sendRuntimeMessage({ action: RuntimeActions.GET_WORK_ITEM_CRITERIA, workItemId: id }, (response) => {
        if (response && !response.error) criteriaCache = { workItemId: id, data: response.data };
        done();
    });
}

function contextLabel() {
    const tc = activeTc();
    if (!tc) return 'Sem execução ativa: respondo em geral, sem o contexto do card.';
    const results = S.runnerState.stepResults[tc.id] || [];
    const idx = currentStepIndex(results);
    const step = tc.steps[idx >= 0 ? idx : results.length - 1];
    return `CT #${tc.id}${step ? ` · passo ${step.order}` : ''}`;
}

function bubbleHtml(m, i) {
    if (m.role === 'user') return `<div class="qualiflow-ai-msg is-user"><div class="qualiflow-ai-bubble">${escapeHtml(m.text)}</div></div>`;
    if (m.pending) return '<div class="qualiflow-ai-msg"><div class="qualiflow-ai-bubble is-pending" role="status">Pensando…</div></div>';
    if (m.error) {
        return `<div class="qualiflow-ai-msg"><div class="qualiflow-ai-bubble is-error" role="alert">${escapeHtml(m.text)}
            <button type="button" class="qualiflow-hub-link" data-ai-retry>Tentar de novo</button></div></div>`;
    }
    const canNote = m.action === 'note' && activeTc();
    return `<div class="qualiflow-ai-msg"><div class="qualiflow-ai-bubble">${renderAssistantText(m.text)}
        <div class="qualiflow-ai-tools">
            <button type="button" class="qualiflow-hub-link" data-ai-copy="${i}">Copiar</button>
            ${canNote ? `<button type="button" class="qualiflow-hub-link" data-ai-note="${i}">Usar na anotação do passo</button>` : ''}
        </div></div></div>`;
}

function paint(panel) {
    const list = panel.querySelector('#qualiflow-ai-list');
    if (!list) return;
    list.innerHTML = history.length
        ? history.map(bubbleHtml).join('')
        : `<p class="qualiflow-hub-muted qualiflow-ai-empty">Pergunte qualquer coisa sobre o teste em andamento ou use uma ação rápida. Eu vejo o card, o passo atual, suas anotações e os erros de console.</p>`;
    list.scrollTop = list.scrollHeight;
    panel.querySelector('#qualiflow-ai-context').textContent = contextLabel();
    panel.querySelector('#qualiflow-ai-send').disabled = busy;
    panel.querySelectorAll('[data-ai-quick]').forEach((b) => { b.disabled = busy; });
}

function send(panel, text, action) {
    const clean = String(text || '').trim();
    if (!clean || busy) return;
    history.push({ role: 'user', text: clean });
    history.push({ role: 'assistant', text: '', pending: true });
    busy = true;
    paint(panel);
    ensureCriteria(() => {
        const messages = buildRequestMessages(history);
        sendRuntimeMessage({ action: RuntimeActions.ASSISTANT_CHAT, context: collectContext(), messages }, (response) => {
            busy = false;
            history = history.filter((m) => !m.pending);
            if (!response || response.error || !response.reply) {
                history.push({ role: 'assistant', error: true, text: `Não consegui responder: ${response?.error || 'sem resposta do assistente'}` });
            } else {
                history.push({ role: 'assistant', text: response.reply, action });
            }
            if (panel.isConnected) paint(panel);
        });
    });
}

function openAssistant() {
    if (historyKey !== runKey()) { history = []; historyKey = runKey(); }
    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.className = 'qualiflow-root qualiflow-hub qualiflow-assistant';
    panel.setAttribute('role', 'complementary');
    panel.setAttribute('aria-label', 'Assistente de QA');
    panel.innerHTML = `
        <div class="qualiflow-hub-head" id="qualiflow-ai-head">
            <span class="qualiflow-hub-title">Assistente de QA</span>
            <span>
                <button type="button" class="qualiflow-hub-link" id="qualiflow-ai-clear" title="Limpar a conversa">Limpar</button>
                <button type="button" class="qualiflow-close" id="qualiflow-ai-close" aria-label="Fechar assistente" title="Fechar">&times;</button>
            </span>
        </div>
        <div class="qualiflow-ai-context" id="qualiflow-ai-context"></div>
        <div class="qualiflow-ai-list" id="qualiflow-ai-list" aria-live="polite"></div>
        <div class="qualiflow-ai-quick">
            ${QUICK_ACTIONS.map((a) => `<button type="button" class="qualiflow-hub-btn" data-ai-quick="${a.id}">${a.label}</button>`).join('')}
        </div>
        <label class="qualiflow-ai-opt"><input type="checkbox" id="qualiflow-ai-console" ${includeConsole ? 'checked' : ''}> Enviar erros de console e rede</label>
        <form class="qualiflow-ai-form" id="qualiflow-ai-form">
            <textarea id="qualiflow-ai-input" class="qualiflow-textarea-edit" rows="2" placeholder="Pergunte algo… (Enter envia, Shift+Enter quebra linha)" aria-label="Mensagem para o assistente"></textarea>
            <button type="submit" id="qualiflow-ai-send" class="qualiflow-btn-inline qualiflow-btn-sm">Enviar</button>
        </form>`;
    document.body.appendChild(panel);
    panel.style.left = '380px';
    panel.style.top = '72px';
    setupDrag(panel, panel.querySelector('#qualiflow-ai-head'));

    const input = panel.querySelector('#qualiflow-ai-input');
    const submit = () => { const t = input.value; input.value = ''; send(panel, t); };
    panel.querySelector('#qualiflow-ai-close').addEventListener('click', closeAssistant);
    panel.querySelector('#qualiflow-ai-clear').addEventListener('click', () => { if (!busy) { history = []; paint(panel); } });
    panel.querySelector('#qualiflow-ai-console').addEventListener('change', (e) => { includeConsole = e.target.checked; });
    panel.querySelector('#qualiflow-ai-form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    input.addEventListener('keydown', (e) => {
        e.stopPropagation(); // atalhos do runner nao devem disparar enquanto o QA digita
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    });
    panel.addEventListener('click', (e) => {
        const quick = e.target.closest('[data-ai-quick]');
        if (quick) { const a = findQuickAction(quick.dataset.aiQuick); if (a) send(panel, a.prompt, a.id); return; }
        const copy = e.target.closest('[data-ai-copy]');
        if (copy) { copyText(history[Number(copy.dataset.aiCopy)]?.text || ''); showToast('Resposta copiada.'); return; }
        const note = e.target.closest('[data-ai-note]');
        if (note) { useAsStepNote(history[Number(note.dataset.aiNote)]?.text || ''); return; }
        if (e.target.closest('[data-ai-retry]')) retryLast(panel);
    });
    document.addEventListener('qualiflow:run-state', onRunState);
    syncButton();
    paint(panel);
    input.focus();
}

function onRunState() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) { document.removeEventListener('qualiflow:run-state', onRunState); return; }
    panel.querySelector('#qualiflow-ai-context').textContent = contextLabel();
}

function retryLast(panel) {
    if (busy) return;
    history = history.filter((m) => !m.error);
    const last = history.pop();
    if (last?.role === 'user') send(panel, last.text);
    else paint(panel);
}

/** Coloca a resposta no campo de anotacao do passo atual (o QA revisa e salva como de costume). */
function useAsStepNote(text) {
    const tc = activeTc();
    const idx = tc ? currentStepIndex(S.runnerState.stepResults[tc.id] || []) : -1;
    const field = document.querySelector(`.step-comment[data-idx="${idx >= 0 ? idx : Math.max(0, (tc?.steps.length || 1) - 1)}"]`);
    if (!field) { showToast('Abra o passo na execução para usar a anotação.'); return; }
    field.value = String(text).trim();
    field.dispatchEvent(new Event('input', { bubbles: true }));
    showToast('Texto colocado na anotação do passo. Revise antes de salvar.');
}
