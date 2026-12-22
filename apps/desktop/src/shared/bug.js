// Textos de bug a partir do rascunho da IA. Modulo PURO (todo texto vai escapado: o campo do Azure e HTML).

export const SEVERITIES = [['critical', 'Crítica'], ['high', 'Alta'], ['medium', 'Média'], ['low', 'Baixa']];

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const para = (t) => esc(t).replace(/\n/g, '<br>');

export function withBugPrefix(title) {
    const clean = String(title ?? '').trim().replace(/^(\[(bug|fix)\]|(bug|fix)\s*:)\s*/i, '');
    return clean ? `[BUG] ${clean}` : '';
}

export function buildBugComment({ found = '', expected = '', technical = '', steps = [], failures = [] } = {}) {
    const parts = [];
    if (steps.length) parts.push(`<b>Passos para reproduzir</b><ol>${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`);
    if (found) parts.push(`<b>Comportamento encontrado</b><p>${para(found)}</p>`);
    if (expected) parts.push(`<b>Comportamento esperado</b><p>${para(expected)}</p>`);
    if (technical) parts.push(`<b>Detalhes técnicos</b><p>${para(technical)}</p>`);
    if (failures.length) parts.push(`<b>Casos de teste reprovados</b><ul>${failures.map((f) => `<li>#${esc(f.testCaseId)} ${esc(f.title)}</li>`).join('')}</ul>`);
    return parts.join('');
}

export function reportFromDraft(report) {
    return {
        title: String(report?.title ?? ''), severity: SEVERITIES.some(([k]) => k === report?.severity) ? report.severity : 'medium',
        found: String(report?.found_behavior ?? ''), expected: String(report?.expected_behavior ?? ''),
        technical: String(report?.technical_details ?? ''), steps: Array.isArray(report?.repro_steps) ? report.repro_steps.map(String) : []
    };
}

// Item de `failures` enviado ao backend para o rascunho. `tc`: { id, title, steps:[{order,action,expected}] }.
export function failureEntry(tc, { stepIndex = 0, actual = '', environment = '' } = {}) {
    const steps = (tc.steps || []).map((s, i) => ({ order: s.order ?? i + 1, action: String(s.action ?? ''), expected: String(s.expected ?? ''), outcome: i === stepIndex ? 'Failed' : 'None' }));
    return { testCaseId: tc.id, title: tc.title, failedStepOrder: steps[stepIndex]?.order ?? '?', actual: String(actual).trim(), steps, environment: String(environment) };
}
