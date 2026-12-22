// Checklists de Definition of Ready / Done por card, com regras editaveis. Modulo PURO.

export const DEFAULT_RULES = {
    dor: [
        { id: 'criteria', text: 'Critérios de aceite claros e testáveis' },
        { id: 'design', text: 'Protótipo/regra de negócio disponível' },
        { id: 'deps', text: 'Dependências e ambientes identificados' },
        { id: 'estimate', text: 'Estimado pelo time' }
    ],
    dod: [
        { id: 'tests', text: 'Casos de teste executados e aprovados' },
        { id: 'bugs', text: 'Sem bugs críticos ou altos abertos' },
        { id: 'regression', text: 'Regressão da área verificada' },
        { id: 'evidence', text: 'Evidências anexadas ao card' }
    ]
};

export function newRuleId(now = Date.now(), seed = Math.random()) {
    return `r${now.toString(36)}${Math.floor(seed * 1e5).toString(36)}`;
}

export function normalizeRules(stored) {
    const clean = (list, fallback) => (Array.isArray(list) && list.length
        ? list.filter((r) => r && String(r.text ?? '').trim()).map((r) => ({ id: String(r.id), text: String(r.text).trim().slice(0, 200) }))
        : fallback);
    return { dor: clean(stored?.dor, DEFAULT_RULES.dor), dod: clean(stored?.dod, DEFAULT_RULES.dod) };
}

export function progress(rules, checks) {
    const total = rules.length;
    const done = rules.filter((r) => checks?.[r.id]).length;
    return { done, total, pct: total ? Math.round((done / total) * 100) : 0, complete: total > 0 && done === total };
}

export function toggleCheck(state, cardId, kind, ruleId, value) {
    const card = state?.[cardId] || { dor: {}, dod: {} };
    return { ...state, [cardId]: { ...card, [kind]: { ...card[kind], [ruleId]: Boolean(value) } } };
}
