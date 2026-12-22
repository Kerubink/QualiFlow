// Anotacoes locais do QA. Modulo PURO: recebe lista e devolve nova lista.

export const MAX_NOTES = 500;
export const MAX_NOTE_CHARS = 20000;

export function newNote(now = Date.now(), idSeed = Math.random()) {
    return { id: `n${now.toString(36)}${Math.floor(idSeed * 1e6).toString(36)}`, title: '', body: '', pinned: false, createdAt: now, updatedAt: now };
}

export function upsertNote(notes, note, now = Date.now()) {
    const clean = {
        ...note,
        title: String(note.title ?? '').slice(0, 200),
        body: String(note.body ?? '').slice(0, MAX_NOTE_CHARS),
        updatedAt: now
    };
    const list = Array.isArray(notes) ? notes : [];
    const exists = list.some((n) => n.id === clean.id);
    const next = exists ? list.map((n) => (n.id === clean.id ? clean : n)) : [clean, ...list];
    return next.slice(0, MAX_NOTES);
}

export function removeNote(notes, id) {
    return (notes || []).filter((n) => n.id !== id);
}

// Fixadas primeiro, depois as mais recentes. `query` filtra por titulo/corpo (sem acento/caixa).
export function visibleNotes(notes, query = '') {
    const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const q = fold(query).trim();
    return (notes || [])
        .filter((n) => !q || fold(n.title).includes(q) || fold(n.body).includes(q))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
}
