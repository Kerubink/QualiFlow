// Regras puras da estimativa de sprint na UI do hub (lotes para a IA e totais).
export const BATCH_SIZE = 4;

export function chunk(list, size = BATCH_SIZE) {
    const out = [];
    for (let i = 0; i < (list || []).length; i += size) out.push(list.slice(i, i + size));
    return out;
}

export function formatHours(value) {
    const n = Number(value);
    if (value == null || Number.isNaN(n)) return '—';
    return `${Number.isInteger(n) ? n : n.toFixed(1).replace('.', ',')} h`;
}

// `suggestions`: { [id]: estimate | { error } }.
export function totals(cards, suggestions) {
    const sum = { suggested: 0, failed: 0, points: 0, testHours: 0 };
    for (const card of cards || []) {
        const s = suggestions?.[card.id];
        if (!s) continue;
        if (s.error) { sum.failed += 1; continue; }
        sum.suggested += 1;
        sum.points += Number(s.storyPoints) || 0;
        sum.testHours += Number(s.testEffortHours) || 0;
    }
    sum.testHours = Math.round(sum.testHours * 10) / 10;
    return sum;
}

export function mergeBatch(suggestions, batch, estimates, errorMessage = '') {
    const next = { ...suggestions };
    const byId = new Map((estimates || []).map((e) => [String(e.id), e]));
    for (const card of batch) next[card.id] = byId.get(String(card.id)) || { error: errorMessage || 'A IA não devolveu sugestão para este card.' };
    return next;
}

export function toText(cards, suggestions) {
    return (cards || [])
        .filter((c) => suggestions?.[c.id] && !suggestions[c.id].error)
        .map((c) => `#${c.id} ${c.title} — ${suggestions[c.id].storyPoints} pts (${formatHours(suggestions[c.id].testEffortHours)} de teste)`)
        .join('\n');
}
