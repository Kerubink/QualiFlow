/* Plano de execucao do runner: ordem produtiva dos CTs agrupados por modulo/tela. Modulo PURO (sem DOM nem chrome.*). */

export const MAX_PLAN_CASES = 60;
export const DEFAULT_GROUP = 'Outros';

const idOf = (tc) => String(tc?.id ?? '');
const stepText = (s) => ({ action: String(s?.action ?? s?.title ?? '').trim(), expected: String(s?.expected ?? '').trim() });

/** CTs no formato enviado ao backend (id, titulo e passos curtos). */
export function casesForBackend(testCases = []) {
    return testCases.slice(0, MAX_PLAN_CASES).map((tc) => ({
        id: idOf(tc),
        title: String(tc?.title ?? ''),
        steps: (Array.isArray(tc?.steps) ? tc.steps : []).map(stepText).filter((s) => s.action)
    }));
}

export function hasPlan(plan) {
    return !!plan && Array.isArray(plan.order) && plan.order.length > 0;
}

/** CTs na ordem do plano; o que o plano nao citar vai ao fim, na ordem original (nunca perde nem duplica CT). */
export function applyPlanOrder(testCases = [], plan) {
    if (!hasPlan(plan)) return [...testCases];
    const byId = new Map(testCases.map((tc) => [idOf(tc), tc]));
    const used = new Set();
    const ordered = [];
    plan.order.forEach((entry) => {
        const tc = byId.get(String(entry.id));
        if (tc && !used.has(idOf(tc))) { used.add(idOf(tc)); ordered.push(tc); }
    });
    testCases.forEach((tc) => { if (!used.has(idOf(tc))) ordered.push(tc); });
    return ordered;
}

const entryFor = (plan, tcId) => (hasPlan(plan) ? plan.order.find((e) => String(e.id) === String(tcId)) : null);

/** Grupos na ordem dos CTs informados: [{ name, items: [{ tc, route, reason, risk, resetState }] }]. */
export function groupCases(testCases = [], plan) {
    const groups = [];
    testCases.forEach((tc) => {
        const entry = entryFor(plan, tc.id);
        const name = entry?.group || DEFAULT_GROUP;
        let group = groups[groups.length - 1];
        if (!group || group.name !== name) { group = { name, items: [] }; groups.push(group); }
        group.items.push({ tc, route: entry?.route || null, reason: entry?.reason || '', risk: entry?.risk || 'none', resetState: !!entry?.resetState });
    });
    return groups;
}

/**
 * O que o agente recebe sobre o CT atual: grupo/tela, rota, CTs vizinhos (na ordem REAL da execucao, que o QA pode ter
 * filtrado) e dicas da bateria. `null` quando nao ha plano para o CT.
 */
export function planForCase(plan, tcId, testCases = []) {
    const entry = entryFor(plan, tcId);
    if (!entry) return null;
    const index = testCases.findIndex((tc) => idOf(tc) === String(tcId));
    const groupOf = (tc) => entryFor(plan, tc?.id)?.group || DEFAULT_GROUP;
    const sameGroup = testCases.filter((tc) => groupOf(tc) === entry.group);
    const position = sameGroup.findIndex((tc) => idOf(tc) === String(tcId)) + 1;
    return {
        group: entry.group,
        route: entry.route || '',
        reason: entry.reason || '',
        risk: entry.risk || 'none',
        // CT que abre um grupo novo (o anterior era de outra tela) ja parte de uma navegacao; o plano pode exigir estado limpo
        resetState: !!entry.resetState,
        previousGroup: index > 0 ? groupOf(testCases[index - 1]) : '',
        nextGroup: index >= 0 && index < testCases.length - 1 ? groupOf(testCases[index + 1]) : '',
        positionInGroup: position > 0 ? `${position}/${sameGroup.length}` : '',
        strategy: Array.isArray(plan.strategy) ? plan.strategy.slice(0, 4) : []
    };
}

/** Linha curta para o log do agente ao entrar num CT. */
export function describePlanEntry(plan, tcId, testCases = []) {
    const ctx = planForCase(plan, tcId, testCases);
    if (!ctx) return '';
    const parts = [`grupo «${ctx.group}»`];
    if (ctx.route) parts.push(`rota ${ctx.route}`);
    if (ctx.resetState) parts.push('estado limpo');
    return parts.join(' · ');
}
