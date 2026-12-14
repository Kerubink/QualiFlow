/*
 * Ciclo do agente de execucao: observar -> pedir a proxima acao ao backend -> (aprovar) -> agir -> verificar.
 * Executa o PASSO atual do CT, todos os passos restantes ou a BATERIA inteira (cada CT e salvo no Azure e o proximo comeca sozinho) usando o executor de agentDom.js. O QA pode:
 *  - aprovar cada acao (padrao) ou deixar o agente seguir sozinho (acoes destrutivas sempre pedem aprovacao);
 *  - ajudar quando o agente trava (fazer na mao, passar um dado ou assumir o passo);
 *  - aceitar ou recusar o veredito proposto (passou/falhou), com a captura anexada como evidencia.
 * Navegacao que recarrega a pagina: o estado e salvo antes de cada acao e o ciclo retoma sozinho ao recarregar.
 * Regras puras em domain/agentRun.js; a tela fica em agentPanel.js (so escuta 'qualiflow:agent-state').
 */
import { sendRuntimeMessage, getStorage, setStorage, removeStorage } from '../shared/runtime.js';
import { RuntimeActions } from '../../../contracts/runtimeActions.js';
import { S } from './state.js';
import { collectContext, ensureCriteria } from './assistantPanel.js';
import { currentStepTarget, markCurrentStep, saveCurrentCt } from './executionView.js';
import { captureBrowserTab } from './captureSources.js';
import { showQualiFlowUiAfterCapture } from './screenCapture.js';
import { addAndUploadEvidence, buildEvidenceFileName, getEvidenceKey } from './evidenceUpload.js';
import { executeAction, elementInfo, observe, sleep, snapshotPage } from './agentDom.js';
import { describeEffect, pushTrail } from '../../../domain/pageEffect.js';
import { persistRunNow } from './runStore.js';
import { describePlanEntry, planForCase } from '../../../domain/runPlan.js';
import { showToast } from './toast.js';
import {
    assessAction, buildHistoryEntry, checkLimits, describeAction, isRepeating, isValidStep, trimHistory
} from '../../../domain/agentRun.js';

const RESUME_KEY = 'qualiflowAgentResume';
const CONTEXT_KEY = 'qualiflowAgentContext';
// A retomada vale enquanto houver atividade recente (cada mudanca de estado renova): cobre esperas por aprovacao do QA e recargas manuais.
const RESUME_MAX_AGE_MS = 10 * 60 * 1000;
const RESUME_LOG_ENTRIES = 60;
const MAX_LOG = 200;
const SETTLE_MS = 500;

export const agent = {
    status: 'idle', // idle | observing | thinking | awaiting_approval | acting | awaiting_human | awaiting_verdict | finished | stopped | error
    log: [],
    history: [],
    trail: [], // paginas visitadas (nao zera a cada veredito: o agente lembra por onde passou)
    actionsInRun: 0,
    actionsInSuite: 0,
    humanNotes: '',
    pinnedSkills: [], // skills pedidas pelo agente (load_skill): ficam carregadas ate o fim do CT
    pending: null, // { step, element, reason, kind: 'action'|'human'|'verdict' }
    capabilities: null,
    // Contexto escrito pelo QA antes de rodar: geral (todos os CTs) e por CT. Fica salvo no navegador.
    context: { all: '', byCt: {} },
    config: { approveEach: false, autoVerdict: true, attachEvidence: true, useScreenshot: true, stopOnFailure: true }
};

let running = false;
let runScope = null; // escopo do ciclo em andamento (para salvar a retomada a cada mudanca de estado)
let stopRequested = false;
let waiter = null;

const emit = () => document.dispatchEvent(new CustomEvent('qualiflow:agent-state'));

function setStatus(status, pending = null) {
    agent.status = status;
    agent.pending = pending;
    if (running && runScope) saveResume(runScope, { flush: false }); // recarga da pagina em qualquer momento nao zera o agente
    emit();
}

function addLog(type, text) {
    agent.log.push({ t: Date.now(), type, text: String(text) });
    if (agent.log.length > MAX_LOG) agent.log.shift();
    emit();
}

export function isAgentRunning() { return running; }

export function loadAgentContext() {
    return new Promise((resolve) => getStorage([CONTEXT_KEY], (d) => {
        const saved = d[CONTEXT_KEY];
        if (saved && typeof saved === 'object') agent.context = { all: String(saved.all || ''), byCt: saved.byCt && typeof saved.byCt === 'object' ? saved.byCt : {} };
        emit();
        resolve(agent.context);
    }));
}

/** scope: 'all' ou o id do CT. Texto vazio apaga a entrada do CT. */
export function setAgentContext(scope, text) {
    if (scope === 'all') agent.context.all = text;
    else if (text.trim()) agent.context.byCt[scope] = text;
    else delete agent.context.byCt[scope];
    setStorage({ [CONTEXT_KEY]: agent.context });
}

/** Contexto do QA para o CT atual + dicas dadas durante a execucao (o que o agente recebe como ORIENTACOES DO QA). */
export function notesFor(tcId) {
    const parts = [];
    if (agent.context.all.trim()) parts.push(`Contexto geral:\n${agent.context.all.trim()}`);
    const own = agent.context.byCt[tcId];
    if (own && own.trim()) parts.push(`Contexto deste caso de teste:\n${own.trim()}`);
    if (agent.humanNotes) parts.push(`Respostas do QA durante a execução:\n${agent.humanNotes}`);
    return parts.join('\n\n');
}

export function configureAgent(partial) {
    Object.assign(agent.config, partial);
    emit();
}

export function clearAgentLog() {
    agent.log = [];
    emit();
}

/** Aguarda uma decisao do QA pelo painel (aprovar, ajudar, aceitar veredito). stop() resolve com { kind: 'stop' }. */
function waitForDecision(status, pending) {
    setStatus(status, pending);
    return new Promise((resolve) => {
        waiter = (decision) => { waiter = null; resolve(decision); };
    });
}

export function decide(decision) {
    if (waiter) waiter(decision);
}

export function stopAgent() {
    stopRequested = true;
    if (waiter) waiter({ kind: 'stop' });
}

export function loadCapabilities() {
    return new Promise((resolve) => {
        sendRuntimeMessage({ action: RuntimeActions.AGENT_CAPABILITIES }, (r) => {
            agent.capabilities = r && !r.error ? r.capabilities : { vision: false, nativeSkills: false, provider: '?', mode: '?' };
            emit();
            resolve(agent.capabilities);
        });
    });
}

function askBackend(context, observation) {
    return new Promise((resolve, reject) => {
        sendRuntimeMessage({
            action: RuntimeActions.AGENT_STEP, context, observation, history: trimHistory(agent.history), pinnedSkills: agent.pinnedSkills
        }, (r) => {
            if (!r || r.error || !r.step) reject(new Error(r?.error || 'sem resposta do agente'));
            else resolve(r.step);
        });
    });
}

// `flush`: grava tambem o estado da execucao (antes de uma acao que pode recarregar a pagina).
// `pendingEntry`: a acao que esta prestes a rodar; se a pagina recarregar no meio dela, o agente a encontra no historico
// em vez de repeti-la as cegas.
function saveResume(scope, { flush = true, pendingEntry = null } = {}) {
    if (flush) persistRunNow();
    setStorage({
        [RESUME_KEY]: {
            at: Date.now(), scope, workItemId: S.activeSession?.workItemId,
            history: trimHistory(pendingEntry ? [...agent.history, pendingEntry] : agent.history), trail: agent.trail,
            log: agent.log.slice(-RESUME_LOG_ENTRIES),
            actionsInRun: agent.actionsInRun, actionsInSuite: agent.actionsInSuite, humanNotes: agent.humanNotes, pinnedSkills: agent.pinnedSkills, config: agent.config
        }
    });
}

const clearResume = () => removeStorage(RESUME_KEY);

async function attachEvidence(tc, idx) {
    try {
        const dataUrl = await captureBrowserTab();
        showQualiFlowUiAfterCapture();
        const key = getEvidenceKey(tc, idx);
        if (!S.runnerState.evidences[key]) S.runnerState.evidences[key] = [];
        await addAndUploadEvidence(tc, idx, S.runnerState.evidences[key], key, {
            name: buildEvidenceFileName(tc, idx, 'agente', 'png'), dataUrl, type: 'image/png', status: 'pending'
        });
    } catch {
        showQualiFlowUiAfterCapture();
        addLog('error', 'Não consegui anexar a captura como evidência.');
    }
}

async function applyVerdict(step, target) {
    const outcome = step.verdict === 'passed' ? 'Passed' : 'Failed';
    const { tc, idx } = target;
    markCurrentStep(outcome);
    const field = document.querySelector(`.step-comment[data-idx="${idx}"]`);
    if (field && (outcome === 'Failed' || !field.value.trim()) && step.evidence) {
        field.value = `[Agente] ${step.evidence}`;
        field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (agent.config.attachEvidence) await attachEvidence(tc, idx);
    addLog('verdict', `Passo ${tc.steps[idx].order}: ${outcome === 'Passed' ? 'aprovado' : 'reprovado'}. ${step.evidence || ''}`);
}

/** Ajuda humana: devolve true para seguir o ciclo, false para encerrar. */
async function askHuman(reason, step = null) {
    addLog('human', reason);
    const d = await waitForDecision('awaiting_human', { kind: 'human', step, reason });
    if (d.kind === 'stop' || d.kind === 'take') {
        addLog('info', d.kind === 'take' ? 'O QA assumiu o passo.' : 'Execução interrompida.');
        return false;
    }
    if (d.kind === 'data' && d.text) {
        agent.humanNotes = `${agent.humanNotes}\n${d.text}`.trim();
        agent.history.push({ action: { action: 'ask_human' }, result: `O QA respondeu: ${d.text}`.slice(0, 240) });
        addLog('human', `QA: ${d.text}`);
    } else {
        agent.history.push({ action: { action: 'ask_human' }, result: 'O QA fez a ação manualmente; observe a página de novo.' });
        addLog('human', 'QA: já fiz manualmente, continue.');
    }
    return true;
}

function finish(status, message) {
    running = false;
    runScope = null;
    clearResume();
    addLog('info', message);
    setStatus(status);
}

const saveCt = () => new Promise((resolve) => saveCurrentCt(resolve));

/** Bateria: grava o CT atual no Azure e prepara o ciclo para o proximo. Devolve false se nao conseguiu salvar. */
async function completeCtAndAdvance(tc) {
    const ok = await saveCt();
    if (!ok) return false;
    const outcome = S.runnerState.finalOutcomes[tc.id];
    addLog('info', `CT #${tc.id} salvo no Azure: ${outcome === 'Passed' ? 'aprovado' : outcome === 'Failed' ? 'reprovado' : outcome}.`);
    agent.history = [];
    agent.actionsInRun = 0;
    agent.pinnedSkills = []; // cada CT recarrega so o que precisa
    const next = S.runnerState.testCases[S.runnerState.currentTcIndex];
    if (next) {
        const where = describePlanEntry(S.runnerState.plan, next.id, S.runnerState.testCases);
        addLog('info', `Próximo: CT #${next.id} (${S.runnerState.currentTcIndex + 1} de ${S.runnerState.testCases.length})${where ? ` — ${where}` : ''}.`);
    }
    await sleep(SETTLE_MS);
    return true;
}

function suiteSummary() {
    const outcomes = Object.values(S.runnerState?.finalOutcomes || {});
    return `${outcomes.filter((o) => o === 'Passed').length} aprovado(s), ${outcomes.filter((o) => o === 'Failed').length} reprovado(s)`;
}

async function runLoop(scope) {
    const startTarget = currentStepTarget();
    if (!startTarget) { finish('finished', 'Não há passo pendente neste caso de teste.'); return; }
    if (scope === 'suite') addLog('info', `Bateria: ${S.runnerState.testCases.length - S.runnerState.currentTcIndex} caso(s) de teste a partir do CT #${startTarget.tc.id}.`);
    let startedIdx = startTarget.idx;
    const caps = agent.capabilities || await loadCapabilities();

    while (!stopRequested) {
        const target = currentStepTarget();
        const results = target ? S.runnerState.stepResults[target.tc.id] : [];
        if (!target) {
            if (S.runnerState?.testCases?.[S.runnerState.currentTcIndex]) { finish('stopped', 'Este caso de teste não tem passos para executar. Parei para você decidir.'); return; }
            finish('finished', scope === 'suite' ? `Bateria concluída: ${suiteSummary()}.` : 'Todos os passos do caso de teste têm resultado.');
            return;
        }
        if (results.every((r) => r.outcome && r.outcome !== 'None')) {
            if (scope !== 'suite') { finish('finished', 'Todos os passos do caso de teste têm resultado.'); return; }
            if (!(await completeCtAndAdvance(target.tc))) { finish('stopped', 'Não consegui salvar o resultado do CT no Azure. Parei para você verificar.'); return; }
            startedIdx = -1;
            continue;
        }
        if (startedIdx === -1) startedIdx = target.idx;
        if (target.idx !== startedIdx) {
            if (scope === 'step') { finish('finished', 'Passo concluído.'); return; }
            startedIdx = target.idx;
            agent.history = [];
        }
        const limit = checkLimits({ actionsInRun: agent.actionsInRun, actionsInSuite: agent.actionsInSuite });
        if (!limit.ok) { finish('stopped', limit.reason); return; }

        setStatus('observing');
        const observation = await observe({ withScreenshot: !!(caps.vision && agent.config.useScreenshot) });
        agent.trail = pushTrail(agent.trail, observation);
        observation.trail = agent.trail.slice(0, -1); // so as anteriores: a pagina atual ja esta na observacao
        setStatus('thinking');
        let step;
        try {
            await new Promise((resolve) => ensureCriteria(resolve));
            step = await askBackend({
                ...collectContext(), humanNotes: notesFor(target.tc.id),
                plan: planForCase(S.runnerState.plan, target.tc.id, S.runnerState.testCases)
            }, observation);
        } catch (error) {
            finish('error', `Erro ao consultar o agente: ${error.message}`);
            return;
        }
        if (stopRequested) break;
        if (!isValidStep(step)) { finish('error', 'O agente devolveu uma ação desconhecida.'); return; }
        if (step.thought) addLog('thought', step.thought);

        if (isRepeating(agent.history, step)) {
            if (!(await askHuman('O agente repetiu a mesma ação várias vezes e parece travado. Ajude-o.', step))) break;
            continue;
        }

        if (step.action === 'done') {
            if (scope !== 'suite') { finish('finished', 'O agente concluiu o caso de teste.'); return; }
            agent.history.push(buildHistoryEntry(step, 'ainda há passos sem resultado; dê o veredito de cada um antes de concluir.'));
            continue;
        }

        if (step.action === 'load_skill') {
            const already = agent.pinnedSkills.includes(step.value);
            if (!already) agent.pinnedSkills = [...agent.pinnedSkills, step.value];
            addLog('info', already ? `Skill ${step.value} já estava carregada.` : `Skill carregada: ${step.value}.`);
            agent.history.push(buildHistoryEntry(step, already ? 'skill ja carregada acima: use-a' : 'skill carregada: o conteudo dela esta nas SKILLS DO QA a partir de agora'));
            continue;
        }

        if (step.action === 'ask_human') {
            if (!(await askHuman(step.question || 'O agente precisa da sua ajuda.', step))) break;
            continue;
        }

        if (step.action === 'verdict') {
            if (step.verdict === 'blocked') {
                if (!(await askHuman(step.evidence || 'O agente não consegue concluir este passo sozinho.', step))) break;
                continue;
            }
            let accepted = agent.config.autoVerdict;
            if (!accepted) {
                const d = await waitForDecision('awaiting_verdict', { kind: 'verdict', step, reason: step.evidence || '' });
                if (d.kind === 'stop') break;
                accepted = d.kind === 'accept';
            }
            if (!accepted) {
                agent.history.push({ action: { action: 'verdict', verdict: step.verdict }, result: 'O QA discordou do veredito; continue investigando.' });
                addLog('info', 'O QA discordou do veredito.');
                continue;
            }
            await applyVerdict(step, target);
            agent.history = [];
            if (scope === 'step') { finish('finished', 'Passo concluído.'); return; }
            if (scope === 'suite' && step.verdict === 'failed') {
                if (agent.config.stopOnFailure) {
                    finish('stopped', `Passo reprovado no CT #${target.tc.id}. Parei para você analisar (o CT ainda não foi salvo no Azure).`);
                    return;
                }
                // sem parar: grava o CT como reprovado (passos restantes herdam o resultado) e segue
                if (!(await completeCtAndAdvance(target.tc))) { finish('stopped', 'Não consegui salvar o resultado do CT no Azure. Parei para você verificar.'); return; }
                startedIdx = -1;
            }
            continue;
        }

        // acao na pagina
        const element = ['click', 'type', 'select', 'check', 'press'].includes(step.action) ? elementInfo(step.target) : null;
        const assessment = assessAction(step, element);
        if (assessment.blocked) {
            agent.history.push(buildHistoryEntry(step, `bloqueado: ${assessment.reason}`));
            if (!(await askHuman(assessment.reason, step))) break;
            continue;
        }
        if (agent.config.approveEach || assessment.needsApproval) {
            const d = await waitForDecision('awaiting_approval', { kind: 'action', step, element, reason: assessment.reason });
            if (d.kind === 'stop') break;
            if (d.kind === 'reject') {
                agent.history.push(buildHistoryEntry(step, 'o QA recusou esta ação; escolha outra.'));
                addLog('info', 'Ação recusada pelo QA.');
                continue;
            }
        }
        addLog('action', describeAction(step, element));
        setStatus('acting');
        saveResume(scope, { pendingEntry: buildHistoryEntry(step, 'executada, mas a página recarregou antes de eu ver o resultado: confira na observação o que mudou e NÃO repita a ação') });
        const before = snapshotPage();
        const result = await executeAction(step);
        const entry = buildHistoryEntry(step, result.ok ? result.message : `erro: ${result.message}`);
        agent.history.push(entry);
        agent.actionsInRun += 1;
        agent.actionsInSuite += 1;
        addLog(result.ok ? 'result' : 'error', result.message);
        if (result.navigating) return; // a pagina vai recarregar; o ciclo retoma sozinho
        await sleep(SETTLE_MS);
        // diz ao agente o que a acao mudou na pagina (ou que nao mudou nada): sem isso ele fica as cegas
        if (result.ok && step.action !== 'wait') {
            const effect = describeEffect(before, snapshotPage());
            if (effect) entry.result = `${entry.result} ${effect}`.slice(0, step.action === 'fill_form' ? 1100 : 480);
        }
    }
    finish('stopped', 'Agente parado.');
}

/** Inicia o ciclo. scope: 'step' (so o passo atual), 'ct' (passos restantes do CT) ou 'suite' (todos os CTs restantes, salvando cada um). */
export function startAgent(scope = 'step', { resumed = false } = {}) {
    if (running) return;
    if (!S.runnerState?.testCases?.length) { showToast('Inicie a execução de um caso de teste antes de usar o agente.'); return; }
    running = true;
    runScope = scope;
    stopRequested = false;
    if (!resumed) { agent.history = []; agent.actionsInRun = 0; agent.actionsInSuite = 0; agent.humanNotes = agent.humanNotes || ''; agent.pinnedSkills = []; }
    addLog('info', resumed ? 'Retomando após a navegação da página.' : `Agente iniciado (${{ suite: 'bateria de testes', ct: 'caso de teste' }[scope] || 'passo atual'}).`);
    runLoop(scope).catch((error) => finish('error', `Falha inesperada: ${error.message}`));
}

/** Chamado ao carregar a pagina alvo: se o ciclo estava no meio de uma acao que navegou, reabre o runner e retoma. */
export function initAgentResume() {
    getStorage([RESUME_KEY], async (data) => {
        const saved = data[RESUME_KEY];
        if (!saved) return;
        if (Date.now() - saved.at > RESUME_MAX_AGE_MS) { clearResume(); return; }
        document.getElementById('qualiflow-fab-run')?.click();
        for (let i = 0; i < 50 && !document.getElementById('qualiflow-restore-btn') && !S.runnerState?.runId; i++) await sleep(100);
        document.getElementById('qualiflow-restore-btn')?.click();
        for (let i = 0; i < 30 && !S.runnerState?.runId; i++) await sleep(100);
        if (!S.runnerState?.runId || String(S.activeSession?.workItemId) !== String(saved.workItemId)) { clearResume(); return; }
        Object.assign(agent.config, saved.config || {});
        Object.assign(agent, { log: Array.isArray(saved.log) ? saved.log : agent.log, trail: saved.trail || [], history: saved.history || [], actionsInRun: saved.actionsInRun || 0, actionsInSuite: saved.actionsInSuite || 0, humanNotes: saved.humanNotes || '', pinnedSkills: Array.isArray(saved.pinnedSkills) ? saved.pinnedSkills : [] });
        document.getElementById('qualiflow-runner-agent')?.click();
        await sleep(400);
        startAgent(saved.scope || 'step', { resumed: true });
    });
}
