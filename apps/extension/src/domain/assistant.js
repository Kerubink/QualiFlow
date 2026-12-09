/* Assistente de QA do runner: acoes rapidas, contexto enviado a IA e texto da resposta. Modulo PURO. */
import { escapeHtmlText, plainText } from './runReport.js';

export const MAX_HISTORY = 14;

/** Perguntas prontas, todas ancoradas no passo e no CT em execucao (o contexto vai junto em cada mensagem). */
export const QUICK_ACTIONS = Object.freeze([
    { id: 'explain', label: 'Explicar o passo', prompt: 'Explique o passo atual: o que devo observar na tela e como confirmo que o resultado esperado aconteceu?' },
    { id: 'data', label: 'Dados de teste', prompt: 'Sugira dados de teste para o passo atual: valores válidos, de limite e inválidos, todos fictícios.' },
    { id: 'edge', label: 'Casos de borda', prompt: 'Que variações e casos de borda vale explorar além do roteiro deste caso de teste?' },
    { id: 'console', label: 'Analisar console', prompt: 'Analise os erros de console e rede capturados: algum deles pode estar ligado ao passo atual ou a um bug?' },
    { id: 'criteria', label: 'Conferir critérios', prompt: 'O resultado esperado deste passo cobre os critérios de aceite do card? Falta algo a verificar?' },
    { id: 'note', label: 'Redigir anotação', prompt: 'Redija em 2 frases, para a anotação do passo, o que foi encontrado versus o que era esperado. Baseie-se só no que o QA já anotou e nos erros capturados.' },
    { id: 'retest', label: 'O que retestar', prompt: 'Depois que o dev corrigir este problema, o que devo reverificar para garantir que nada quebrou?' }
]);

export function findQuickAction(id) {
    return QUICK_ACTIONS.find((a) => a.id === id) || null;
}

/**
 * Contexto da execucao enviado ao backend junto da conversa (o backend nao guarda estado).
 * @param {object} d { workItem, tc, stepResults, stepIndex, position, passed, failed, environmentText, consoleText, notes }
 */
export function buildAssistantContext(d) {
    const { tc, stepResults = [] } = d;
    const steps = tc?.steps || [];
    return {
        workItem: d.workItem || null,
        testCase: tc ? {
            id: tc.id,
            title: plainText(tc.title),
            currentStepOrder: steps[d.stepIndex]?.order ?? (d.stepIndex >= 0 ? d.stepIndex + 1 : null),
            steps: steps.map((s, i) => ({
                order: s.order,
                action: plainText(s.action),
                expected: plainText(s.expected),
                outcome: stepResults[i]?.outcome || 'None',
                comment: String(stepResults[i]?.comment || '').trim()
            }))
        } : null,
        run: { position: d.position || '', passed: String(d.passed ?? 0), failed: String(d.failed ?? 0) },
        environment: d.environmentText || '',
        console: d.consoleText || '',
        notes: String(d.notes || '').trim()
    };
}

/** Historico enviado ao backend: so mensagens validas da conversa (sem as pendentes ou com erro), limitado. */
export function buildRequestMessages(history = []) {
    return history
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.pending && !m.error && String(m.text || '').trim())
        .map((m) => ({ role: m.role, text: String(m.text).trim() }))
        .slice(-MAX_HISTORY);
}

function inline(escaped) {
    return escaped
        .replace(/`([^`\n]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}

/** Texto da IA -> HTML seguro: tudo e escapado primeiro; so listas com "-", **negrito** e `codigo` viram tags. */
export function renderAssistantText(text) {
    const blocks = [];
    let list = null;
    String(text ?? '').replace(/\r/g, '').split('\n').forEach((raw) => {
        const line = raw.trim();
        const item = /^[-*•]\s+(.*)$/.exec(line);
        if (item) {
            if (!list) { list = []; blocks.push(list); }
            list.push(inline(escapeHtmlText(item[1])));
            return;
        }
        list = null;
        if (line) blocks.push(`<p>${inline(escapeHtmlText(line))}</p>`);
    });
    return blocks.map((b) => (Array.isArray(b) ? `<ul>${b.map((li) => `<li>${li}</li>`).join('')}</ul>` : b)).join('');
}
