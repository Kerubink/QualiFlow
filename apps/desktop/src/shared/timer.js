// Cronometro de sessao de teste por card e log de tempo. Modulo PURO (recebe "agora").

export function startTimer(card, now) {
    return { cardId: String(card.id ?? ''), title: String(card.title ?? '').slice(0, 200), start: now };
}

export function stopTimer(timer, now, note = '') {
    const end = Math.max(now, timer.start);
    return { id: `t${timer.start.toString(36)}`, cardId: timer.cardId, title: timer.title, start: timer.start, end, ms: end - timer.start, note: String(note).slice(0, 500) };
}

export function formatDuration(ms) {
    const total = Math.floor(Math.max(0, ms) / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h ? `${h}h ${String(m).padStart(2, '0')}min` : m ? `${m}min ${String(s).padStart(2, '0')}s` : `${s}s`;
}

export function totalsByCard(log) {
    const map = new Map();
    for (const e of log || []) {
        const cur = map.get(e.cardId) || { cardId: e.cardId, title: e.title, ms: 0, sessions: 0 };
        cur.ms += e.ms; cur.sessions += 1; map.set(e.cardId, cur);
    }
    return [...map.values()].sort((a, b) => b.ms - a.ms);
}

export function hoursSince(log, sinceMs) {
    const ms = (log || []).filter((e) => e.start >= sinceMs).reduce((s, e) => s + e.ms, 0);
    return Math.round((ms / 3600000) * 10) / 10;
}
