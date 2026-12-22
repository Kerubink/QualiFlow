import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { filterBar } from '../lib/filters.js';
import { flatten, iterationSelect, loadIterations, needsBoard } from '../lib/context.js';
import { link } from '../lib/ui.js';
import { buildDailyText, dailyPolishPrompt } from '../../shared/daily.js';
import { applyFilters, emptyFilters, qaOf, stackOf } from '../../shared/cardFilters.js';
import { bucketOf, BUCKET_LABELS } from '../../shared/workflowStates.js';

const BUCKET_CLS = { todo: '', doing: 'info', fixing: 'warn', blocked: 'bad', done: 'ok' };

export async function renderDaily(main, ctx, alive) {
    main.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Daily'), h('p', {}, 'Filtre os cards, marque os que entram na daily e copie o texto pronto.'))));

    const saved = (await api.read('dailyDraft')) || { selected: [], blockers: '' };
    const filters = (ctx.filters.daily ||= emptyFilters());
    let cards = [];
    const blocked = needsBoard(ctx.settings, ctx);
    const body = h('div', {});
    const sprintBox = h('div', { style: 'max-width:420px;margin-bottom:16px' });
    main.append(sprintBox, body);
    if (blocked) return body.append(blocked);

    let iterations = [];
    try { iterations = await loadIterations(); } catch (error) { toast(error.message, 'error'); }
    if (!alive()) return;
    let path = ctx.settings.iterationPath || iterations[0]?.path || '';

    const selected = new Set(saved.selected);
    const blockers = h('textarea', { class: 'input', placeholder: 'Impedimentos extras (opcional)', rows: 3, 'aria-label': 'Impedimentos' });
    blockers.value = saved.blockers || '';
    const output = h('textarea', { class: 'input', rows: 14, 'aria-label': 'Texto da daily' });
    const polishBtn = h('button', { class: 'btn' }, '✦ Melhorar com IA');
    const copyBtn = h('button', { class: 'btn primary' }, 'Copiar');
    const summary = h('span', {});

    const rebuild = () => {
        const chosen = cards.filter((c) => selected.has(c.id));
        output.value = buildDailyText(chosen, { blockers: blockers.value });
        summary.textContent = `${selected.size} selecionado${selected.size === 1 ? '' : 's'}`;
        api.write('dailyDraft', { selected: [...selected], blockers: blockers.value }).catch(() => {});
    };
    blockers.oninput = rebuild;
    copyBtn.onclick = () => navigator.clipboard.writeText(output.value).then(() => toast('Daily copiada.', 'ok'));
    polishBtn.onclick = async () => {
        polishBtn.disabled = true;
        try {
            output.value = await api.chat({ instructions: 'Você ajuda QAs a escreverem a Daily.', messages: [{ role: 'user', content: dailyPolishPrompt(output.value) }] });
        } catch (error) { toast(error.message, 'error'); }
        polishBtn.disabled = false;
    };

    const draw = () => {
        const list = h('div', { class: 'cardlist', role: 'list' });
        let bar;
        let shown = [];
        const paint = () => {
            shown = applyFilters(cards, filters, selected);
            bar.setCount(shown.length, cards.length);
            list.replaceChildren(...(shown.length ? shown.map((c) => {
                const bucket = bucketOf(c.state);
                const box = h('input', { type: 'checkbox', checked: selected.has(c.id), 'aria-label': `Selecionar #${c.id}` });
                const row = h('label', { class: `cardrow ${selected.has(c.id) ? 'on' : ''}`, role: 'listitem' }, box,
                    h('div', {}, h('div', { class: 'ct' }, link(c.url, `#${c.id}`), ` ${c.title}`),
                        h('div', { class: 'tags' }, h('span', { class: `badge ${BUCKET_CLS[bucket]}` }, BUCKET_LABELS[bucket]), c.type ? h('span', { class: 'tag' }, c.type) : null,
                            stackOf(c).map((s) => h('span', { class: 'tag' }, s)), qaOf(c).map((q) => h('span', { class: 'tag', title: 'QA responsável' }, `QA: ${q}`)))));
                box.onchange = () => { box.checked ? selected.add(c.id) : selected.delete(c.id); row.classList.toggle('on', box.checked); rebuild(); if (filters.onlySelected) paint(); };
                return row;
            }) : [h('div', { class: 'empty' }, cards.length ? 'Nenhum card com esses filtros.' : 'Sem cards na sprint selecionada.')]));
        };
        bar = filterBar(cards, filters, paint, { selected });
        const selectAll = h('button', { class: 'btn sm', onclick: () => { shown.forEach((c) => selected.add(c.id)); paint(); rebuild(); } }, 'Marcar visíveis');
        const none = h('button', { class: 'btn sm', onclick: () => { selected.clear(); paint(); rebuild(); } }, 'Limpar seleção');
        body.replaceChildren(h('div', { class: 'layout-2' },
            h('div', {}, bar, h('div', { class: 'toolbar' }, selectAll, none, h('span', { class: 'grow' }), summary), list),
            h('div', { class: 'sticky' }, h('div', { class: 'panel-title' }, h('h2', {}, 'Texto da daily'), h('span', {}, 'editável')), output, h('div', { style: 'height:8px' }), blockers, h('div', { class: 'row end', style: 'margin-top:12px' }, polishBtn, copyBtn))));
        paint();
        rebuild();
    };

    const load = async () => {
        body.replaceChildren(h('div', { class: 'skeleton' }));
        cards = [];
        if (path) {
            try { cards = flatten((await api.board('deployValidation', { iterationPath: path })).items); } catch (error) { toast(error.message, 'error'); }
        }
        if (alive()) draw();
    };
    sprintBox.append(iterationSelect(iterations, path, (value) => { path = value; Object.assign(filters, { ...emptyFilters(), query: filters.query }); load(); }));
    await load();
}
