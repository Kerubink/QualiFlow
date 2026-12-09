/*
 * Painel do agente de execucao: controles (executar passo/CT, parar), opcoes de autonomia, pedido de aprovacao,
 * ajuda humana, veredito e log do que o agente pensou e fez. Toda a logica esta em agentController.js.
 */
import { escapeHtml } from '../dashboard/helpers.js';
import { S } from './state.js';
import { setupDrag } from './helpers.js';
import { currentStepIndex } from '../../../domain/runTimer.js';
import { describeAction } from '../../../domain/agentRun.js';
import {
    agent, clearAgentLog, configureAgent, decide, isAgentRunning, loadAgentContext, loadCapabilities, setAgentContext, startAgent, stopAgent
} from './agentController.js';

const PANEL_ID = 'qualiflow-agent';
const BTN_ID = 'qualiflow-runner-agent';

const STATUS_LABEL = {
    idle: 'Parado', observing: 'Observando a página…', thinking: 'Pensando…', awaiting_approval: 'Aguardando sua aprovação',
    acting: 'Executando…', awaiting_human: 'Preciso da sua ajuda', awaiting_verdict: 'Confirme o veredito',
    finished: 'Concluído', stopped: 'Parado', error: 'Erro'
};
const LOG_ICON = { thought: '💭', action: '▶', result: '✓', error: '✕', human: '🙋', verdict: '⚖', info: 'ℹ' };

let lastPending = null;
let humanDraft = '';

export function isAgentOpen() { return !!document.getElementById(PANEL_ID); }

function syncButton() {
    document.getElementById(BTN_ID)?.setAttribute('aria-pressed', isAgentOpen() ? 'true' : 'false');
}

export function toggleAgent() {
    if (isAgentOpen()) closeAgent(); else openAgent();
}

export function closeAgent() {
    document.removeEventListener('qualiflow:agent-state', onState);
    document.getElementById(PANEL_ID)?.remove();
    syncButton();
}

function contextLabel() {
    const st = S.runnerState;
    const tc = st?.testCases?.[st.currentTcIndex];
    if (!tc) return 'Sem execução ativa. Inicie um caso de teste para usar o agente.';
    const idx = currentStepIndex(st.stepResults[tc.id] || []);
    const step = idx >= 0 ? tc.steps[idx] : null;
    return `CT #${tc.id}${step ? ` · próximo passo ${step.order}: ${String(step.action).replace(/<[^>]+>/g, '').slice(0, 80)}` : ' · todos os passos têm resultado'}`;
}

function capsLabel() {
    const c = agent.capabilities;
    if (!c) return 'Verificando o provedor de IA…';
    return `IA: ${c.provider} (${c.mode}) · captura de tela: ${c.vision ? 'sim' : 'não, só a lista de elementos'}${c.nativeSkills ? ' · skills nativas do Copilot' : ''}`;
}

function pendingHtml() {
    const p = agent.pending;
    if (!p) return '';
    if (p.kind === 'action') {
        return `<div class="qualiflow-agent-card" role="alert">
            <strong>${escapeHtml(describeAction(p.step, p.element))}</strong>
            ${p.reason ? `<div class="qualiflow-agent-warn">${escapeHtml(p.reason)}</div>` : ''}
            <div class="qualiflow-agent-actions">
                <button type="button" class="qualiflow-btn-inline qualiflow-btn-sm" data-agent-decide="approve">Aprovar</button>
                <button type="button" class="qualiflow-hub-btn" data-agent-decide="reject">Recusar</button>
                <button type="button" class="qualiflow-hub-btn" data-agent-decide="stop">Parar</button>
            </div></div>`;
    }
    if (p.kind === 'human') {
        return `<div class="qualiflow-agent-card" role="alert">
            <strong>O agente pediu ajuda</strong>
            <div>${escapeHtml(p.reason)}</div>
            <textarea id="qualiflow-agent-human" class="qualiflow-textarea-edit" rows="2" placeholder="Dado ou orientação para o agente (ex.: o CPF válido é 000.000.000-00)">${escapeHtml(humanDraft)}</textarea>
            <div class="qualiflow-agent-actions">
                <button type="button" class="qualiflow-btn-inline qualiflow-btn-sm" data-agent-decide="data">Enviar e continuar</button>
                <button type="button" class="qualiflow-hub-btn" data-agent-decide="continue">Já fiz manualmente, continuar</button>
                <button type="button" class="qualiflow-hub-btn" data-agent-decide="take">Assumir o passo</button>
            </div></div>`;
    }
    const passed = p.step.verdict === 'passed';
    return `<div class="qualiflow-agent-card" role="alert">
        <strong>Veredito proposto: ${passed ? 'passou' : 'falhou'}</strong>
        <div>${escapeHtml(p.reason || 'Sem evidência descrita.')}</div>
        <div class="qualiflow-agent-actions">
            <button type="button" class="qualiflow-btn-inline qualiflow-btn-sm" data-agent-decide="accept">Aceitar veredito</button>
            <button type="button" class="qualiflow-hub-btn" data-agent-decide="reject">Discordar</button>
        </div></div>`;
}

function paint(panel) {
    const running = isAgentRunning();
    panel.querySelector('#qualiflow-agent-status').textContent = STATUS_LABEL[agent.status] || agent.status;
    panel.querySelector('#qualiflow-agent-status').dataset.state = agent.status;
    panel.querySelector('#qualiflow-agent-context').textContent = contextLabel();
    panel.querySelector('#qualiflow-agent-caps').textContent = capsLabel();
    syncContextFields(panel);
    panel.querySelector('[data-agent-run="step"]').disabled = running;
    panel.querySelector('[data-agent-run="ct"]').disabled = running;
    panel.querySelector('[data-agent-run="suite"]').disabled = running;
    panel.querySelector('#qualiflow-agent-stop').disabled = !running;
    if (lastPending !== agent.pending) {
        const box = panel.querySelector('#qualiflow-agent-pending');
        box.innerHTML = pendingHtml();
        lastPending = agent.pending;
        const draft = box.querySelector('#qualiflow-agent-human');
        if (draft) { draft.addEventListener('input', () => { humanDraft = draft.value; }); draft.focus(); }
    }
    const list = panel.querySelector('#qualiflow-agent-log');
    list.innerHTML = agent.log.length
        ? agent.log.map((l) => `<div class="qualiflow-agent-line is-${l.type}"><span aria-hidden="true">${LOG_ICON[l.type] || '·'}</span><span>${escapeHtml(l.text)}</span></div>`).join('')
        : '<p class="qualiflow-hub-muted qualiflow-ai-empty">O agente lê o caso de teste, olha a página (lista de elementos e, se o provedor permitir, a captura de tela) e executa o passo atual. Você aprova cada ação, ajuda quando ele travar e confirma o veredito.</p>';
    list.scrollTop = list.scrollHeight;
}

function syncContextFields(panel) {
    const all = panel.querySelector('#qualiflow-agent-ctx-all');
    const ct = panel.querySelector('#qualiflow-agent-ctx-ct');
    const tc = S.runnerState?.testCases?.[S.runnerState.currentTcIndex];
    if (document.activeElement !== all) all.value = agent.context.all;
    ct.disabled = !tc;
    panel.querySelector('#qualiflow-agent-ctx-ct-label').textContent = tc ? `Só para o CT #${tc.id}` : 'Só para este CT';
    if (document.activeElement !== ct) ct.value = tc ? (agent.context.byCt[tc.id] || '') : '';
}

function onState() {
    const panel = document.getElementById(PANEL_ID);
    if (panel) paint(panel);
}

function openAgent() {
    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.className = 'qualiflow-root qualiflow-hub qualiflow-assistant qualiflow-agent';
    panel.setAttribute('role', 'complementary');
    panel.setAttribute('aria-label', 'Agente de execução');
    const opt = (key, label) => `<label class="qualiflow-ai-opt"><input type="checkbox" data-agent-opt="${key}" ${agent.config[key] ? 'checked' : ''}> ${label}</label>`;
    panel.innerHTML = `
        <div class="qualiflow-hub-head" id="qualiflow-agent-head">
            <span class="qualiflow-hub-title">Agente de execução <span id="qualiflow-agent-status" class="qualiflow-agent-status"></span></span>
            <span>
                <button type="button" class="qualiflow-hub-link" id="qualiflow-agent-clear" title="Limpar o log">Limpar</button>
                <button type="button" class="qualiflow-close" id="qualiflow-agent-close" aria-label="Fechar agente" title="Fechar">&times;</button>
            </span>
        </div>
        <div class="qualiflow-ai-context" id="qualiflow-agent-context"></div>
        <div class="qualiflow-ai-context" id="qualiflow-agent-caps"></div>
        <details class="qualiflow-agent-ctx" id="qualiflow-agent-ctx">
            <summary>Contexto para o agente</summary>
            <label class="qualiflow-ai-context" for="qualiflow-agent-ctx-all">Geral (vale para todos os CTs)</label>
            <textarea id="qualiflow-agent-ctx-all" class="qualiflow-textarea-edit" rows="3" placeholder="Ex.: use o CPF 123.456.789-09; o ambiente é homologação; a empresa de teste é Acme Ltda"></textarea>
            <label class="qualiflow-ai-context" for="qualiflow-agent-ctx-ct" id="qualiflow-agent-ctx-ct-label">Só para este CT</label>
            <textarea id="qualiflow-agent-ctx-ct" class="qualiflow-textarea-edit" rows="3" placeholder="Dado ou orientação específica deste caso de teste"></textarea>
        </details>
        <div class="qualiflow-agent-controls">
            <button type="button" class="qualiflow-btn-inline qualiflow-btn-sm" data-agent-run="step">Executar passo</button>
            <button type="button" class="qualiflow-hub-btn" data-agent-run="ct">Executar caso de teste</button>
            <button type="button" class="qualiflow-hub-btn" data-agent-run="suite" title="Executa todos os CTs restantes e salva cada resultado no Azure. Para ao reprovar, ao pedir ajuda ou aprovação.">Executar todos os CTs</button>
            <button type="button" class="qualiflow-hub-btn" id="qualiflow-agent-stop">Parar</button>
        </div>
        <div id="qualiflow-agent-pending"></div>
        <div class="qualiflow-ai-list" id="qualiflow-agent-log" aria-live="polite"></div>
        ${opt('approveEach', 'Aprovar cada ação antes de executar')}
        ${opt('autoVerdict', 'Marcar o resultado do passo sem pedir confirmação')}
        ${opt('stopOnFailure', 'Na bateria, parar quando um passo for reprovado')}
        ${opt('attachEvidence', 'Anexar captura de tela como evidência no veredito')}
        ${opt('useScreenshot', 'Enviar captura de tela ao modelo (se o provedor permitir)')}`;
    document.body.appendChild(panel);
    panel.style.left = '420px';
    panel.style.top = '72px';
    setupDrag(panel, panel.querySelector('#qualiflow-agent-head'));

    panel.querySelector('#qualiflow-agent-close').addEventListener('click', closeAgent);
    panel.querySelector('#qualiflow-agent-clear').addEventListener('click', () => { if (!isAgentRunning()) clearAgentLog(); });
    panel.querySelector('#qualiflow-agent-stop').addEventListener('click', stopAgent);
    panel.addEventListener('keydown', (e) => e.stopPropagation()); // atalhos do runner nao disparam enquanto o QA digita
    const ctxAll = panel.querySelector('#qualiflow-agent-ctx-all');
    const ctxCt = panel.querySelector('#qualiflow-agent-ctx-ct');
    const currentTcId = () => S.runnerState?.testCases?.[S.runnerState.currentTcIndex]?.id;
    ctxAll.addEventListener('input', () => setAgentContext('all', ctxAll.value));
    ctxCt.addEventListener('input', () => { const id = currentTcId(); if (id != null) setAgentContext(id, ctxCt.value); });
    panel.addEventListener('change', (e) => {
        const key = e.target.dataset?.agentOpt;
        if (key) configureAgent({ [key]: e.target.checked });
    });
    panel.addEventListener('click', (e) => {
        const run = e.target.closest('[data-agent-run]');
        if (run) { startAgent(run.dataset.agentRun); return; }
        const decision = e.target.closest('[data-agent-decide]');
        if (!decision) return;
        const kind = decision.dataset.agentDecide;
        const text = kind === 'data' ? (panel.querySelector('#qualiflow-agent-human')?.value || '').trim() : '';
        if (kind === 'data' && !text) return;
        humanDraft = '';
        decide({ kind, text });
    });

    document.addEventListener('qualiflow:agent-state', onState);
    document.addEventListener('qualiflow:run-state', onState);
    lastPending = undefined;
    syncButton();
    paint(panel);
    if (!agent.capabilities) loadCapabilities();
    loadAgentContext();
}
