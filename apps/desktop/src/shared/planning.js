// Planning poker (votos informados pelo facilitador) e capacidade de teste da sprint. Modulo PURO.

export const DECK = ['0', '1', '2', '3', '5', '8', '13', '21', '?'];

export function pokerSummary(votes) {
    const numeric = Object.values(votes || {}).filter((v) => v !== '?' && v !== '' && !Number.isNaN(Number(v))).map(Number).sort((a, b) => a - b);
    const total = Object.keys(votes || {}).length;
    if (!numeric.length) return { total, numeric: 0, median: null, min: null, max: null, consensus: false, suggestion: null };
    const mid = Math.floor(numeric.length / 2);
    const median = numeric.length % 2 ? numeric[mid] : (numeric[mid - 1] + numeric[mid]) / 2;
    const nearest = DECK.filter((d) => d !== '?').map(Number).reduce((best, v) => (Math.abs(v - median) < Math.abs(best - median) ? v : best));
    return { total, numeric: numeric.length, median, min: numeric[0], max: numeric.at(-1), consensus: numeric.length === total && numeric[0] === numeric.at(-1), suggestion: nearest };
}

// members: [{ name, days, hoursPerDay, focus (0-1) }]; testHours: horas de teste estimadas.
export function capacityPlan(members, testHours) {
    const available = (members || []).reduce((sum, m) => sum + (Number(m.days) || 0) * (Number(m.hoursPerDay) || 0) * (m.focus == null ? 1 : Number(m.focus)), 0);
    const need = Number(testHours) || 0;
    const loadPct = available > 0 ? Math.round((need / available) * 100) : need > 0 ? 999 : 0;
    const status = loadPct > 100 ? 'over' : loadPct > 85 ? 'tight' : 'ok';
    return { available: Math.round(available * 10) / 10, need: Math.round(need * 10) / 10, loadPct, status, gap: Math.round((available - need) * 10) / 10 };
}
