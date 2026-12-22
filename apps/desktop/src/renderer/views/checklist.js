import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { cardSelect, needsBoard, sprintCards } from '../lib/context.js';
import { bar, empty, pageHead } from '../lib/ui.js';
import { newRuleId, normalizeRules, progress, toggleCheck } from '../../shared/checklist.js';

export async function renderChecklist(main, ctx, alive) {
    main.append(pageHead('Checklists DoR / DoD', 'Definition of Ready e Definition of Done por card, com regras do seu time.'));
    let rules = normalizeRules(await api.read('checklistRules'));
    let state = (await api.read('checklistState')) || {};
    const save = () => Promise.all([api.write('checklistRules', rules), api.write('checklistState', state)]);

    let cards = [];
    if (!needsBoard(ctx.settings, ctx)) cards = await sprintCards(ctx.settings).catch(() => []);
    if (!alive()) return;
    let card = ctx.params?.card ? { id: ctx.params.card.id, title: ctx.params.card.title } : null;
    const area = h('div', {});
    const manualId = h('input', { class: 'input', placeholder: 'ou digite o ID/nome do card', style: 'max-width:260px', 'aria-label': 'Card manual' });
    const choose = (c) => { card = c; draw(); };
    main.append(h('div', { class: 'row', style: 'margin-bottom:16px' }, h('div', { style: 'min-width:340px' }, cardSelect(cards, choose)), manualId,
        h('button', { class: 'btn', onclick: () => manualId.value.trim() && choose({ id: manualId.value.trim(), title: 'Card manual' }) }, 'Usar')), area);

    function column(kind, title) {
        const checks = state[card.id]?.[kind] || {};
        const p = progress(rules[kind], checks);
        const list = h('div', { class: 'list' }, rules[kind].map((r) => h('label', { class: 'item row' },
            h('input', { type: 'checkbox', checked: Boolean(checks[r.id]), onchange: (e) => { state = toggleCheck(state, card.id, kind, r.id, e.target.checked); save(); draw(); } }),
            h('span', { style: 'flex:1' }, r.text),
            h('button', { class: 'btn sm danger', title: 'Remover regra', onclick: (e) => { e.preventDefault(); rules = { ...rules, [kind]: rules[kind].filter((x) => x.id !== r.id) }; save(); draw(); } }, '✕'))));
        const input = h('input', { class: 'input', placeholder: 'Nova regra…', 'aria-label': `Nova regra ${title}` });
        const add = () => { if (!input.value.trim()) return; rules = { ...rules, [kind]: [...rules[kind], { id: newRuleId(), text: input.value.trim() }] }; save(); draw(); };
        input.onkeydown = (e) => { if (e.key === 'Enter') add(); };
        return h('div', { class: 'card' }, h('h3', {}, `${title} · ${p.done}/${p.total}`), bar(p.pct, p.complete ? 'ok' : 'info'), h('div', { style: 'height:12px' }), list, h('div', { class: 'row', style: 'margin-top:12px' }, input, h('button', { class: 'btn', onclick: add }, 'Adicionar')));
    }

    function draw() {
        if (!card) return area.replaceChildren(empty('Escolha um card para ver os checklists.'));
        area.replaceChildren(h('h3', { style: 'margin:0 0 12px' }, `#${card.id} ${card.title}`), h('div', { class: 'grid cols-2' }, column('dor', 'Definition of Ready'), column('dod', 'Definition of Done')));
    }
    draw();
}
