/* Bug/Fix a partir de CTs reprovados: escolha do tipo, entrada do rascunho por IA e textos finais. Modulo PURO. */
import { escapeHtmlText, plainText } from './runReport.js';

export const FAILURE_KINDS = Object.freeze([
    { key: 'bug', label: 'Bug', prefix: '[BUG]' },
    { key: 'fix', label: 'Fix', prefix: 'FIX :' }
]);

export function normalizeKind(value) {
    const key = String(value || '').toLowerCase();
    return FAILURE_KINDS.some((k) => k.key === key) ? key : 'bug';
}

/** Aplica o prefixo do tipo ("[BUG] ..." / "FIX : ..."), trocando um prefixo anterior se houver. */
export function withKindPrefix(kind, title) {
    const clean = String(title || '').trim().replace(/^(\[(bug|fix)\]|(bug|fix)\s*:)\s*/i, '');
    const prefix = FAILURE_KINDS.find((k) => k.key === normalizeKind(kind)).prefix;
    return clean ? `${prefix} ${clean}` : '';
}

/** Indice do primeiro passo reprovado (-1 se nao houver). */
export function firstFailedStepIndex(stepResults = []) {
    return stepResults.findIndex((r) => r && r.outcome === 'Failed');
}

/**
 * Item de 'failures' enviado ao backend para o rascunho por IA.
 * @param {object} d { tc, stepIndex, stepResults, actual, environment, consoleText }
 */
export function buildFailureEntry(d) {
    const { tc, stepIndex, stepResults = [] } = d;
    return {
        testCaseId: tc.id,
        title: plainText(tc.title),
        failedStepOrder: tc.steps[stepIndex]?.order ?? stepIndex + 1,
        actual: String(d.actual || '').trim(),
        steps: tc.steps.map((s, i) => ({
            order: s.order,
            action: plainText(s.action),
            expected: plainText(s.expected),
            outcome: i === stepIndex ? 'Failed' : (stepResults[i]?.outcome || 'None')
        })),
        environment: d.environment || '',
        console: d.consoleText || ''
    };
}

/** Detalhes tecnicos finais: o texto da IA + lista de CTs de origem + ambiente + console/rede (quando marcados). */
export function buildTechnicalDetails({ technical = '', failures = [], environment = '', probeText = '' } = {}) {
    const parts = [];
    if (String(technical).trim()) parts.push(String(technical).trim());
    if (failures.length) {
        parts.push(`Casos de teste de origem:\n${failures.map((f) => `- CT #${f.testCaseId}: ${f.title}`).join('\n')}`);
    }
    if (environment) parts.push(`Ambiente:\n${environment}`);
    if (probeText) parts.push(`Erros de console e rede:\n${probeText}`);
    return parts.join('\n\n');
}

/** Linhas de um textarea -> lista de passos (sem vazios nem numeracao inicial "1." / "1)"). */
export function parseReproSteps(text) {
    return String(text || '').split('\n').map((l) => l.trim().replace(/^\d+[.)]\s*/, '')).filter(Boolean);
}

export function reproStepsToText(steps = []) {
    return steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
}

const pre = (text) => `<pre>${escapeHtmlText(text)}</pre>`;
const section = (title, body) => `<h3>${escapeHtmlText(title)}</h3>${body}`;
const paragraphs = (text) => String(text || '').split('\n').filter((l) => l.trim()).map((l) => `<p>${escapeHtmlText(l.trim())}</p>`).join('');

/** HTML do Repro Steps de um bug consolidado (varios CTs reprovados). */
export function buildConsolidatedBugHtml(d) {
    const parts = [];
    if (d.severityLabel) parts.push(`<p><b>Severidade:</b> ${escapeHtmlText(d.severityLabel)}</p>`);
    parts.push(section('Comportamento encontrado', paragraphs(d.found) || '<p>(não informado)</p>'));
    parts.push(section('Comportamento esperado', paragraphs(d.expected) || '<p>(não informado)</p>'));
    if (d.reproSteps?.length) {
        parts.push(section('Como reproduzir', `<ol>${d.reproSteps.map((s) => `<li>${escapeHtmlText(s)}</li>`).join('')}</ol>`));
    }
    if (d.technical) parts.push(section('Detalhes técnicos', pre(d.technical)));
    parts.push('<p><i>Aberto pelo QualiFlow Runner.</i></p>');
    return parts.join('');
}

/**
 * Texto inicial dos campos (sem IA) a partir das entradas de falha: o QA ja tem algo util para editar.
 * Com varias falhas, cada linha/passo ganha o prefixo "CT #id".
 */
export function buildDefaultFields(entries = []) {
    const multi = entries.length > 1;
    const tag = (e) => (multi ? `CT #${e.testCaseId}: ` : '');
    const found = entries.map((e) => `${tag(e)}${e.actual || '(descreva o que aconteceu)'}`).join('\n');
    const expected = entries.map((e) => {
        const step = e.steps.find((s) => s.outcome === 'Failed');
        return `${tag(e)}${step?.expected && step.expected !== '(não informado)' ? step.expected : ''}`.trimEnd();
    }).filter((l) => l && !/^CT #\S+:$/.test(l)).join('\n');
    const reproSteps = entries.flatMap((e) => {
        const upTo = e.steps.slice(0, e.steps.findIndex((s) => s.outcome === 'Failed') + 1 || e.steps.length);
        return upTo.map((s) => `${tag(e)}${s.action}`);
    });
    return { found, expected, reproSteps };
}
