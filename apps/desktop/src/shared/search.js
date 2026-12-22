// Busca global (Ctrl+K): indice simples sobre entradas { type, id, title, hint, route }. Modulo PURO.
const fold = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function searchEntries(entries, query, limit = 12) {
    const q = fold(query).trim();
    if (!q) return [];
    const scored = [];
    for (const e of entries || []) {
        const title = fold(e.title); const id = String(e.id ?? '');
        let score = 0;
        if (id === q.replace('#', '')) score = 100;
        else if (title.startsWith(q)) score = 60;
        else if (title.includes(q)) score = 40;
        else if (fold(e.hint).includes(q)) score = 15;
        if (score) scored.push({ ...e, score });
    }
    return scored.sort((a, b) => b.score - a.score || String(a.title).localeCompare(b.title)).slice(0, limit);
}
