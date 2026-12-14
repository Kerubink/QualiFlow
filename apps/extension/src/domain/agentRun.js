/* Regras puras do agente de execucao: seguranca das acoes, limites do ciclo e historico. Sem DOM nem chrome.* */

export const AGENT_ACTIONS = Object.freeze(['click', 'type', 'select', 'check', 'press', 'scroll', 'wait', 'navigate', 'fill_form', 'load_skill', 'ask_human', 'verdict', 'done']);
export const ELEMENT_ACTIONS = Object.freeze(['click', 'type', 'select', 'check']);
export const MAX_ACTIONS_PER_RUN = 1000; // por caso de teste
export const MAX_ACTIONS_PER_SUITE = 10000; // somando todos os CTs de uma bateria
export const MAX_HISTORY = 12;
export const MAX_WAIT_MS = 5000;

const DESTRUCTIVE_NAME_RE = /exclu|remov|apag|delet|descart|cancelar\s+(assinatura|conta|pedido|plano)|encerrar\s+conta|pagar|pagamento|comprar|finalizar\s+(compra|pedido)|transfer|confirmar\s+(pagamento|compra)/i;

/** Descobre se a acao precisa de aprovacao do QA ou deve ser bloqueada, mesmo com a aprovacao automatica ligada. */
export function assessAction(step = {}, element = null) {
    if (step.action === 'type' && element?.secret) {
        return { blocked: true, needsApproval: true, reason: 'Campo secreto (senha, cartão ou código): o agente não preenche. Faça você mesmo.' };
    }
    if (step.risk === 'destructive' || step.risk === 'sensitive') {
        return { blocked: false, needsApproval: true, reason: step.risk === 'destructive' ? 'O agente marcou a ação como destrutiva.' : 'O agente marcou a ação como sensível.' };
    }
    if ((step.action === 'click' || step.action === 'check') && DESTRUCTIVE_NAME_RE.test(element?.name || '')) {
        return { blocked: false, needsApproval: true, reason: `A ação parece destrutiva ("${element.name}").` };
    }
    return { blocked: false, needsApproval: false, reason: '' };
}

/** Navegacao so dentro da mesma origem da pagina atual. */
export function isNavigationAllowed(url, baseHref) {
    try {
        const base = new URL(baseHref);
        const target = new URL(String(url || ''), base);
        if (!['http:', 'https:'].includes(target.protocol)) return { ok: false, url: null };
        return { ok: target.origin === base.origin, url: target.href };
    } catch {
        return { ok: false, url: null };
    }
}

/** Texto curto da acao, para o log e para o pedido de aprovacao. */
export function describeAction(step = {}, element = null) {
    const label = element ? `«${element.name || element.tag}» (${element.role || element.tag})` : '';
    switch (step.action) {
        case 'click': return `Clicar em ${label}`;
        case 'type': return `Digitar "${String(step.text ?? '')}" em ${label}`;
        case 'select': return `Selecionar "${String(step.value ?? '')}" em ${label}`;
        case 'check': return `${String(step.value) === 'false' ? 'Desmarcar' : 'Marcar'} ${label}`;
        case 'press': return `Pressionar ${String(step.key || '?')}`;
        case 'scroll': return `Rolar a página (${String(step.direction || 'down')})`;
        case 'wait': return `Aguardar ${Math.min(Number(step.ms) || 1000, MAX_WAIT_MS)} ms`;
        case 'navigate': return `Abrir ${String(step.url || '?')}`;
        case 'fill_form': return `Preencher ${Array.isArray(step.fields) ? step.fields.length : 0} campos do formulário`;
        case 'load_skill': return `Consultar a skill ${String(step.value || '?')}`;
        case 'ask_human': return `Pedir ajuda: ${String(step.question || '')}`;
        case 'verdict': return `Veredito do passo: ${String(step.verdict || '?')}`;
        case 'done': return 'Concluir o caso de teste';
        default: return `Ação desconhecida (${String(step.action)})`;
    }
}

const sameAction = (a, b) => a && b && a.action === b.action && (a.target ?? null) === (b.target ?? null)
    && String(a.text ?? a.value ?? a.key ?? a.url ?? '') === String(b.text ?? b.value ?? b.key ?? b.url ?? '');

/** O agente repetiu a mesma acao `times` vezes seguidas (provavel laco): o ciclo deve parar e pedir ajuda. */
export function isRepeating(history = [], step, times = 3) {
    if (times < 2 || history.length < times - 1) return false;
    return history.slice(-(times - 1)).every((h) => sameAction(h.action, step));
}

export function checkLimits({ actionsInRun = 0, actionsInSuite = 0 } = {}) {
    if (actionsInRun >= MAX_ACTIONS_PER_RUN) return { ok: false, reason: `Limite de ${MAX_ACTIONS_PER_RUN} ações neste caso de teste atingido.` };
    if (actionsInSuite >= MAX_ACTIONS_PER_SUITE) return { ok: false, reason: `Limite de ${MAX_ACTIONS_PER_SUITE} ações na bateria atingido.` };
    return { ok: true, reason: '' };
}

/** Item de historico enviado ao backend (acao + resultado curto). */
export function buildHistoryEntry(step, result) {
    const { thought, evidence, question, fields, ...action } = step || {};
    void thought; void evidence; void question;
    // Preenchimento em lote: o historico leva os alvos/valores (para o laco ser detectado) e um resumo maior por campo.
    if (action.action === 'fill_form') action.text = JSON.stringify((fields || []).map((f) => [f.target, f.text ?? f.value ?? null])).slice(0, 200);
    return { action, result: String(result ?? '').slice(0, action.action === 'fill_form' ? 800 : 240) };
}

export function trimHistory(history = []) {
    return history.slice(-MAX_HISTORY);
}

/** Resposta do backend minimamente valida para o ciclo (acao conhecida). */
export function isValidStep(step) {
    return !!step && AGENT_ACTIONS.includes(step.action);
}
