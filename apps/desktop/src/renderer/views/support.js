import { api } from '../lib/api.js';
import { h, skeletons, toast } from '../lib/dom.js';
import { needsBoard } from '../lib/context.js';
import { badge, empty, link, pageHead } from '../lib/ui.js';
import { filterBar } from '../lib/filters.js';
import { applyFilters, emptyFilters } from '../../shared/cardFilters.js';
import { BUCKET_LABELS, bucketOf } from '../../shared/workflowStates.js';

const CLS = { todo: '', doing: 'info', fixing: 'warn', blocked: 'bad', done: 'ok' };

export async function renderSupport(main, ctx, alive) {
    const refresh = h('button', { class: 'btn' }, '↻ Atualizar');
    main.append(pageHead('Sustentação e bugs', 'Fila de cards de sustentação com mudança de estado e responsável.', refresh));
    const blocked = needsBoard(ctx.settings, ctx);
    if (blocked) return main.append(blocked);
    const body = h('div', {}, skeletons(2));
    main.append(body);
    const filters = (ctx.filters.support ||= emptyFilters());

    const load = async () => {
        body.replaceChildren(skeletons(2));
        let cards;
        try { cards = await api.board('supportCards'); } catch (error) { return body.replaceChildren(empty(error.message)); }
        if (!alive()) return;
        const list = h('div', { class: 'list' });
        const paint = () => {
            const shown = applyFilters(cards, filters);
            bar.setCount(shown.length, cards.length);
            list.replaceChildren(...(shown.length ? shown.map((c) => {
                const state = h('input', { class: 'input', style: 'max-width:200px', value: c.state, 'aria-label': 'Novo estado' });
                const who = h('input', { class: 'input', style: 'max-width:240px', placeholder: 'Responsável (e-mail)', 'aria-label': 'Responsável' });
                return h('div', { class: 'item' },
                    h('div', { class: 'top' }, h('div', {}, h('div', { class: 'title' }, link(c.url, `#${c.id}`), ` ${c.title}`), h('div', { class: 'meta' }, `${c.type || "Card"} · ${typeof c.assignedTo === 'object' ? c.assignedTo?.displayName || '—' : c.assignedTo || '—'}`)), badge(c.state, CLS[bucketOf(c.state)])),
                    h('div', { class: 'row', style: 'margin-top:8px' }, state, h('button', { class: 'btn sm', onclick: async () => { try { await api.board('workItemsState', { ids: [c.id], newState: state.value.trim() }); c.state = state.value.trim(); toast('Estado atualizado.', 'ok'); paint(); } catch (e) { toast(e.message, 'error'); } } }, 'Mudar estado'),
                        who, h('button', { class: 'btn sm', onclick: async () => { if (!who.value.trim()) return toast('Informe o responsável.', 'error'); try { await api.board('workItemsAssignee', { ids: [c.id], assignedTo: who.value.trim() }); toast('Responsável atualizado.', 'ok'); } catch (e) { toast(e.message, 'error'); } } }, 'Atribuir')));
            }) : [empty(cards.length ? 'Nenhum card com esses filtros.' : 'Nenhum card de sustentação encontrado.')]));
        };
        const bar = filterBar(cards, filters, paint);
        body.replaceChildren(bar, list);
        paint();
    };
    refresh.onclick = load;
    load();
}
