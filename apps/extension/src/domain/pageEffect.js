/* Efeito de uma acao do agente na pagina: compara dois retratos (antes/depois) e devolve um texto curto para o historico.
 * Sem isso o agente so le "Cliquei." e nao sabe se algo aconteceu. Modulo PURO (sem DOM). */

export const MAX_TRAIL = 8;

/** Hash curto e estavel de um texto (so para detectar "o conteudo mudou"). */
export function hashText(text) {
    let h = 5381;
    const s = String(text ?? '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return String(h >>> 0);
}

const pathOf = (href) => {
    try { const u = new URL(href); return `${u.pathname}${u.search}${u.hash}`; } catch { return String(href || ''); }
};

/**
 * `before`/`after`: { url, title, dialog, alerts[], textHash, interactive, scrollY }.
 * Devolve frases separadas por " | ". Sem nenhuma diferenca, avisa que a acao provavelmente nao teve efeito.
 */
export function describeEffect(before, after) {
    if (!before || !after) return '';
    const notes = [];
    if (before.url !== after.url) notes.push(`a URL mudou para ${pathOf(after.url)}`);
    else if (before.title !== after.title) notes.push(`o título mudou para «${after.title}»`);
    if (!before.dialog && after.dialog) notes.push(`abriu o diálogo «${after.dialog}»: aja dentro dele`);
    else if (before.dialog && !after.dialog) notes.push('o diálogo fechou');
    else if (before.dialog && after.dialog && before.dialog !== after.dialog) notes.push(`o diálogo agora é «${after.dialog}»`);
    const known = new Set(before.alerts || []);
    const fresh = (after.alerts || []).filter((a) => !known.has(a)).slice(0, 3);
    if (fresh.length) notes.push(`apareceram mensagens: ${fresh.map((a) => `«${a}»`).join(', ')}`);
    const diff = (after.interactive || 0) - (before.interactive || 0);
    if (diff !== 0) notes.push(`a quantidade de elementos clicáveis ${diff > 0 ? 'subiu' : 'caiu'} ${Math.abs(diff)} (a lista de ELEMENTOS mudou: leia de novo)`);
    if (!notes.length && before.textHash !== after.textHash) notes.push('o conteúdo da página mudou');
    if (!notes.length && before.scrollY !== after.scrollY) notes.push('a rolagem mudou');
    if (!notes.length) return 'Efeito: nenhuma mudança visível na página. A ação provavelmente não fez nada: tente outro elemento (o rótulo, o ícone ou o item pai), espere (wait) ou role.';
    return `Efeito: ${notes.join(' | ')}.`;
}

/** Trilha das paginas visitadas (mais antiga primeiro), sem repetir seguidas, limitada. */
export function pushTrail(trail = [], page, max = MAX_TRAIL) {
    const url = String(page?.url || '');
    if (!url) return trail;
    const last = trail[trail.length - 1];
    if (last && last.url === url) return trail;
    return [...trail, { url, title: String(page?.title || '').slice(0, 120) }].slice(-max);
}
