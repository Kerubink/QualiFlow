import { api } from '../lib/api.js';
import { h, skeletons, toast } from '../lib/dom.js';
import { iterationSelect, loadIterations, needsBoard } from '../lib/context.js';
import { filterBar } from '../lib/filters.js';
import { applyFilters, emptyFilters, filterTree, flattenTree } from '../../shared/cardFilters.js';
import { chunk, formatHours, mergeBatch, toText, totals } from '../../shared/estimates.js';

const LIBERADO = { yes: ['ok', 'Liberado'], no: ['bad', 'Com problema'], pending: ['warn', 'Pendente'] };

function link(url, text) {
    return h('a', { class: 'link', href: '#', onclick: (e) => { e.preventDefault(); api.open(url).catch((err) => toast(err.message, 'error')); } }, text);
}

function deployNode(node) {
    const [cls, label] = LIBERADO[node.liberado] || ['', node.liberado];
    return h('div', { class: 'item' },
        h('div', { class: 'top' }, h('div', {}, h('div', { class: 'title' }, link(node.url, `#${node.id}`), ` ${node.title}`), h('div', { class: 'meta' }, `${node.type} · ${node.state}`),
                (node.stackTags?.length || node.qaResponsibles?.length) ? h('div', { class: 'tags', style: 'margin-top:6px' }, (node.stackTags || []).map((t) => h('span', { class: 'tag' }, t)), (node.qaResponsibles || []).map((q) => h('span', { class: 'tag', title: 'QA responsável' }, `QA: ${q}`))) : null),
            h('span', { class: `badge ${cls}` }, label)),
        node.issues?.length ? h('ul', { class: 'issues' }, node.issues.map((i) => h('li', {}, i))) : null,
        node.children?.length ? h('div', { class: 'children' }, node.children.map(deployNode)) : null);
}

async function deployTab(panel, path, ctx, alive) {
    panel.replaceChildren(skeletons(2));
    const data = await api.board('deployValidation', { iterationPath: path });
    if (!alive()) return;
    const s = data.summary;
    const filters = (ctx.filters.sprintDeploy ||= emptyFilters());
    const all = flattenTree(data.items);
    const list = h('div', { class: 'list' });
    let bar;
    const paint = () => {
        const tree = filterTree(data.items, filters);
        bar.setCount(flattenTree(tree).length, all.length);
        list.replaceChildren(...(tree.length ? tree.map(deployNode) : [h('div', { class: 'empty' }, data.items.length ? 'Nenhum card com esses filtros.' : 'Nenhum card encontrado nesta sprint.')]));
    };
    bar = filterBar(all, filters, paint, { liberado: true, placeholder: 'Buscar por ID, título, QA, tag ou problema…' });
    panel.replaceChildren(
        h('div', { class: 'row', style: 'margin-bottom:16px' },
            h('span', { class: 'badge ok' }, `${s.liberados} liberados`), h('span', { class: 'badge warn' }, `${s.pendentes} pendentes`), h('span', { class: 'badge bad' }, `${s.problemas} com problema`)),
        bar, list);
    paint();
}

async function estimateTab(panel, path, ctx, alive) {
    panel.replaceChildren(skeletons(2));
    const data = await api.board('sprintEstimation', { iterationPath: path });
    if (!alive()) return;
    const cards = data.unestimated;
    let suggestions = {};
    const filters = (ctx.filters.sprintEstimate ||= emptyFilters());
    const results = h('div', { class: 'list' });
    let bar;
    const totalsBox = h('div', { class: 'row' });
    const runBtn = h('button', { class: 'btn primary', disabled: !cards.length }, '✦ Sugerir com IA');
    const copyBtn = h('button', { class: 'btn', disabled: true }, 'Copiar resumo');

    const draw = () => {
        const shown = applyFilters(cards, filters);
        bar?.setCount(shown.length, cards.length);
        results.replaceChildren(...(shown.length ? shown : [null]).map((c) => {
            if (!c) return h('div', { class: 'empty' }, 'Nenhum card com esses filtros.');
            const s = suggestions[c.id];
            return h('div', { class: 'item' },
                h('div', { class: 'top' }, h('div', {}, h('div', { class: 'title' }, link(c.url, `#${c.id}`), ` ${c.title}`), h('div', { class: 'meta' }, `${c.type} · ${c.existing_test_count} CTs existentes`)),
                    s?.error ? h('span', { class: 'badge bad' }, 'Falhou') : s ? h('span', { class: 'badge info' }, `${s.storyPoints} pts · ${formatHours(s.testEffortHours)}`) : h('span', { class: 'badge' }, 'Sem sugestão')),
                s?.error ? h('div', { class: 'meta' }, s.error) : s?.rationale ? h('div', { class: 'meta' }, s.rationale) : null);
        }));
        const t = totals(cards, suggestions);
        totalsBox.replaceChildren(h('span', { class: 'badge' }, `${cards.length} cards`), h('span', { class: 'badge info' }, `${t.points} pts sugeridos`), h('span', { class: 'badge' }, `${formatHours(t.testHours)} de teste`));
        copyBtn.disabled = t.suggested === 0;
    };

    bar = filterBar(cards, filters, draw);

    runBtn.onclick = async () => {
        runBtn.disabled = true;
        for (const batch of chunk(cards)) {
            runBtn.textContent = `Estimando… ${Object.keys(suggestions).length}/${cards.length}`;
            try {
                const estimates = await api.estimates({ cards: batch, reference: data.reference });
                suggestions = mergeBatch(suggestions, batch, estimates);
            } catch (error) {
                suggestions = mergeBatch(suggestions, batch, [], error.message);
            }
            if (!alive()) return;
            draw();
        }
        runBtn.textContent = '✦ Sugerir novamente';
        runBtn.disabled = false;
    };
    copyBtn.onclick = () => navigator.clipboard.writeText(toText(cards, suggestions)).then(() => toast('Resumo copiado.', 'ok'));

    panel.replaceChildren(
        h('p', { class: 'hint' }, 'A IA só sugere: nada é gravado no board. Os cards pontuados da sprint calibram a escala.'),
        h('div', { class: 'row', style: 'margin:12px 0' }, runBtn, copyBtn, totalsBox),
        cards.length ? bar : null,
        cards.length ? results : h('div', { class: 'empty' }, 'Todos os cards estimáveis desta sprint já têm story points.'));
    draw();
}

export async function renderSprint(main, ctx, alive) {
    main.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Sprint'), h('p', {}, 'Liberação de deploy e estimativa de story points.'))));
    const blocked = needsBoard(ctx.settings, ctx);
    if (blocked) return main.append(blocked);

    const iterations = await loadIterations();
    if (!alive()) return;
    let tab = ctx.params?.tab === 'estimate' ? 'estimate' : 'deploy';
    let path = ctx.settings.iterationPath || iterations[0]?.path || '';
    const panel = h('div', {});
    const tabs = h('div', { class: 'tabs', role: 'tablist' });

    const load = async () => {
        tabs.replaceChildren(...[['deploy', 'Liberação'], ['estimate', 'Estimativa']].map(([id, label]) =>
            h('button', { class: 'tab', role: 'tab', 'aria-selected': tab === id ? 'true' : 'false', onclick: () => { tab = id; load(); } }, label)));
        if (!path) return panel.replaceChildren(h('div', { class: 'empty' }, 'Selecione uma sprint.'));
        try {
            await (tab === 'deploy' ? deployTab : estimateTab)(panel, path, ctx, alive);
        } catch (error) {
            if (alive()) panel.replaceChildren(h('div', { class: 'empty' }, error.message));
        }
    };

    const select = iterationSelect(iterations, path, async (value) => {
        path = value;
        await api.updateSettings({ iterationPath: value });
        ctx.settings.iterationPath = value;
        load();
    });
    main.append(h('div', { class: 'row', style: 'margin-bottom:16px;max-width:420px' }, select), tabs, panel);
    load();
}
