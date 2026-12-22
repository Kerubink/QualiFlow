// Busca global (Ctrl+K): indexa notas, prompts, dados de teste e cards ja carregados.
import { api } from './api.js';
import { peek } from './cache.js';
import { clear, h } from './dom.js';
import { BUILTIN_PROMPTS } from '../../shared/prompts.js';
import { searchEntries } from '../../shared/search.js';

async function buildIndex(ctx) {
    const [notes, prompts, data] = await Promise.all([api.read('notes'), api.read('customPrompts'), api.read('testData')]);
    const entries = [
        ...(ctx.routes || []).map((r) => ({ type: 'Ir para', id: '', title: r.label, hint: r.group || '', route: r.id })),
        ...(notes || []).map((n) => ({ type: 'Anotação', id: n.id, title: n.title || 'Sem título', hint: n.body, route: 'notes' })),
        ...[...BUILTIN_PROMPTS, ...(prompts || [])].map((p) => ({ type: 'Prompt', id: p.id, title: p.title, hint: p.description, route: 'prompts' })),
        ...(data || []).map((d) => ({ type: 'Dados de teste', id: d.id, title: d.label, hint: d.env, route: 'testdata' }))
    ];
    if (ctx.settings?.has_azureAuth) {
        const rows = peek('dashboard', 5 * 60 * 1000); // so usa o que ja foi carregado (a busca nao dispara chamadas pesadas)
        for (const r of rows || []) entries.push({ type: 'Card', id: r.id, title: r.title, hint: r.type, route: 'rtm' });
    }
    return entries;
}

export function installGlobalSearch(ctx) {
    let overlay = null;
    const close = () => { overlay?.remove(); overlay = null; };
    document.addEventListener('keydown', async (e) => {
        if (e.key === 'Escape' && overlay) return close();
        if (!(e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) return;
        e.preventDefault();
        if (overlay) return close();
        const entries = await buildIndex(ctx).catch(() => []);
        const results = h('div', { class: 'list', style: 'margin-top:12px;max-height:340px;overflow:auto', role: 'listbox' });
        const input = h('input', { class: 'input', placeholder: 'Buscar anotações, prompts, dados de teste, cards…', 'aria-label': 'Busca global' });
        const paint = () => {
            const found = searchEntries(entries, input.value);
            clear(results).append(...(found.length ? found.map((f) => h('button', { class: 'item', role: 'option', onclick: () => { close(); ctx.go(f.route); } }, h('div', { class: 'title' }, f.title), h('div', { class: 'meta' }, `${f.type}${f.id ? ` · ${f.id}` : ''}`))) : [h('div', { class: 'meta' }, input.value ? 'Nada encontrado.' : 'Digite para buscar.')]));
        };
        input.oninput = paint;
        overlay = h('div', { class: 'overlay', onclick: (ev) => { if (ev.target === overlay) close(); } }, h('div', { class: 'palette' }, input, results));
        document.body.append(overlay);
        input.focus(); paint();
    });
}
