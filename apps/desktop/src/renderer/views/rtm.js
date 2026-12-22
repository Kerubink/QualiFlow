import { api } from '../lib/api.js';
import { cached } from '../lib/cache.js';
import { needsBoard } from '../lib/context.js';
import { h, skeletons } from '../lib/dom.js';
import { badge, empty, exportText, link, pageHead, tile } from '../lib/ui.js';
import { buildRtm, filterRtm, iterationsOf, rtmSummary, rtmToCsv } from '../../shared/rtm.js';
import { shortSprint } from '../../shared/metrics.js';

export const loadRtm = (force = false) => cached('dashboard', 5 * 60 * 1000, async () => buildRtm(await api.board('dashboard')), force);

const STATUS = { covered: ['ok', 'Coberto'], risk: ['bad', 'Risco'], uncovered: ['warn', 'Sem CT (concluído)'] };

export async function renderRtm(main, ctx, alive) {
    const refresh = h('button', { class: 'btn' }, '↻ Atualizar');
    const csv = h('button', { class: 'btn' }, 'Exportar CSV');
    main.append(pageHead('Matriz de cobertura', 'Quais cards têm casos de teste e quais são risco.', refresh, csv));
    const blocked = needsBoard(ctx.settings, ctx);
    if (blocked) return main.append(blocked);

    const body = h('div', {}, skeletons(3));
    main.append(body);
    const draw = async (force) => {
        body.replaceChildren(skeletons(3));
        let rows;
        try { rows = await loadRtm(force); } catch (error) { return body.replaceChildren(empty(error.message)); }
        if (!alive()) return;
        const state = { iteration: iterationsOf(rows)[0] || '', status: '', query: '' };
        const summaryBox = h('div', { class: 'grid cols-3' });
        const list = h('div', { class: 'list' });
        const sel = h('select', { class: 'input', 'aria-label': 'Sprint' }, h('option', { value: '' }, 'Todas as sprints'), iterationsOf(rows).map((i) => h('option', { value: i, selected: i === state.iteration }, shortSprint(i))));
        const st = h('select', { class: 'input', 'aria-label': 'Status' }, h('option', { value: '' }, 'Todos os status'), Object.entries(STATUS).map(([k, [, l]]) => h('option', { value: k }, l)));
        const q = h('input', { class: 'input', placeholder: 'Buscar por título ou ID…', 'aria-label': 'Buscar' });
        let shown = [];
        const paint = () => {
            shown = filterRtm(rows, state);
            const s = rtmSummary(shown);
            summaryBox.replaceChildren(tile('Cobertura', `${s.coveragePct}%`), tile('Cobertos', s.covered), tile('Em risco', s.risk), tile('Sem CT (concluídos)', s.uncovered));
            list.replaceChildren(...(shown.length ? shown.map((r) => h('div', { class: 'item' },
                h('div', { class: 'top' }, h('div', {}, h('div', { class: 'title' }, link(r.url, `#${r.id}`), ` ${r.title}`), h('div', { class: 'meta' }, `${r.type} · ${r.state} · ${shortSprint(r.iterationPath)}`)),
                    h('div', { class: 'row' }, badge(`${r.testCount} CT${r.testCount === 1 ? '' : 's'}`), badge(STATUS[r.status][1], STATUS[r.status][0]))),
                r.tests.length ? h('div', { class: 'meta', style: 'margin-top:6px' }, r.tests.slice(0, 6).map((t) => `#${t.id} ${t.title}`).join(' · ')) : null)) : [empty('Nada encontrado com esses filtros.')]));
        };
        sel.onchange = () => { state.iteration = sel.value; paint(); };
        st.onchange = () => { state.status = st.value; paint(); };
        q.oninput = () => { state.query = q.value; paint(); };
        csv.onclick = () => exportText('matriz-cobertura.csv', rtmToCsv(shown), 'csv');
        body.replaceChildren(summaryBox, h('div', { class: 'row', style: 'margin:16px 0' }, sel, st, q), list);
        paint();
    };
    refresh.onclick = () => draw(true);
    draw(false);
}
