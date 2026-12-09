// Regras puras da estimativa de sprint: lotes para a IA, juncao das sugestoes e totais.

export const SUGGEST_BATCH_SIZE = 4;

const CONFIDENCE_LABELS = { high: 'Confiança alta', medium: 'Confiança média', low: 'Confiança baixa' };

export function chunkCards(cards, size = SUGGEST_BATCH_SIZE) {
    const list = Array.isArray(cards) ? cards : [];
    const out = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
}

export function confidenceLabel(value) {
    return CONFIDENCE_LABELS[value] || CONFIDENCE_LABELS.low;
}

export function formatHours(hours) {
    if (hours === null || hours === undefined || Number.isNaN(Number(hours))) return '—';
    const n = Number(hours);
    return `${Number.isInteger(n) ? n : n.toFixed(1).replace('.', ',')} h`;
}

// `suggestions`: { [id]: estimate | { error } }. Soma so o que ja foi sugerido.
export function summarizeEstimates(cards, suggestions) {
    const summary = { cards: (cards || []).length, suggested: 0, failed: 0, points: 0, testHours: 0, testCases: 0, lowConfidence: 0 };
    for (const card of cards || []) {
        const s = suggestions?.[card.id];
        if (!s) continue;
        if (s.error) { summary.failed += 1; continue; }
        summary.suggested += 1;
        summary.points += Number(s.storyPoints) || 0;
        summary.testHours += Number(s.testEffortHours) || 0;
        summary.testCases += Number(s.estimatedTestCases) || 0;
        if (s.confidence === 'low') summary.lowConfidence += 1;
    }
    summary.testHours = Math.round(summary.testHours * 10) / 10;
    return summary;
}

// Marca como erro os cards de um lote que a IA nao devolveu (ids sem sugestao).
export function mergeBatchResult(suggestions, batch, estimates, errorMessage = '') {
    const next = { ...suggestions };
    const byId = new Map((estimates || []).map((e) => [String(e.id), e]));
    for (const card of batch) {
        const found = byId.get(String(card.id));
        next[card.id] = found || { error: errorMessage || 'A IA não devolveu sugestão para este card.' };
    }
    return next;
}

// Texto simples (uma linha por card) para colar em chat ou planning.
export function suggestionsToText(cards, suggestions) {
    return (cards || [])
        .filter((c) => suggestions?.[c.id] && !suggestions[c.id].error)
        .map((c) => {
            const s = suggestions[c.id];
            return `#${c.id} ${c.title} — ${s.storyPoints} pts (${formatHours(s.testEffortHours)} de teste, ~${s.estimatedTestCases ?? '?'} CTs)`;
        })
        .join('\n');
}
