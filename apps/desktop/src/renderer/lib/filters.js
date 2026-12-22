// Barra de filtros reutilizavel para listas de cards (busca, estados, tipo, QA, stack, area, liberacao).
// So mostra os seletores que tem o que escolher nos cards carregados. O estado (`filters`) e mutado e devolvido ao `onChange`.
import { h } from './dom.js';
import { BUCKET_LABELS, BUCKETS } from '../../shared/workflowStates.js';
import { NO_QA, activeCount, emptyFilters, facets } from '../../shared/cardFilters.js';

const LIBERADO = { yes: 'Liberado', pending: 'Pendente', no: 'Com problema' };

function select(label, allLabel, options, value, onPick) {
    const el = h('select', { class: 'input fb-select', 'aria-label': label, title: label },
        h('option', { value: '' }, allLabel), options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
    el.onchange = () => onPick(el.value);
    return el;
}

// opts: { selected: Set|null (habilita "Só selecionados"), liberado: bool, placeholder }
export function filterBar(cards, filters, onChange, opts = {}) {
    const f = Object.assign(filters, { ...emptyFilters(), ...filters });
    const facet = facets(cards);
    const root = h('div', { class: 'filterbar', role: 'search' });
    const count = h('span', { class: 'fb-count', 'aria-live': 'polite' });
    let typing = null;

    const emit = () => { onChange(f); paintChips(); clearBtn.hidden = activeCount(f) === 0; };

    const query = h('input', { class: 'input fb-search', type: 'search', placeholder: opts.placeholder || 'Buscar por ID, título, QA, tag…', 'aria-label': 'Buscar cards', value: f.query });
    query.oninput = () => { f.query = query.value; clearTimeout(typing); typing = setTimeout(emit, 120); };

    const chipsBox = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por estado' });
    const paintChips = () => {
        chipsBox.replaceChildren(...BUCKETS.filter((b) => facet.buckets[b] > 0 || f.buckets.includes(b)).map((b) => {
            const on = f.buckets.includes(b);
            return h('button', { type: 'button', class: 'chip', 'aria-pressed': on ? 'true' : 'false', onclick: () => { f.buckets = on ? f.buckets.filter((x) => x !== b) : [...f.buckets, b]; emit(); } },
                BUCKET_LABELS[b], h('b', {}, String(facet.buckets[b])));
        }));
    };

    const selects = [];
    if (facet.types.length > 1) selects.push(select('Tipo', 'Todos os tipos', facet.types.map((t) => [t, t]), f.type, (v) => { f.type = v; emit(); }));
    if (facet.qas.length) selects.push(select('QA responsável', 'Todos os QAs', [...facet.qas.map((q) => [q, q]), ...(facet.withoutQa ? [[NO_QA, `Sem QA (${facet.withoutQa})`]] : [])], f.qa, (v) => { f.qa = v; emit(); }));
    if (facet.stacks.length > 1) selects.push(select('Stack', 'Todas as stacks', facet.stacks.map((s) => [s, s]), f.stack, (v) => { f.stack = v; emit(); }));
    if (facet.areas.length > 1) selects.push(select('Área', 'Todas as áreas', facet.areas.map((a) => [a, a]), f.area, (v) => { f.area = v; emit(); }));
    if (opts.liberado) selects.push(select('Liberação', 'Toda liberação', Object.entries(LIBERADO), f.liberado, (v) => { f.liberado = v; emit(); }));

    let onlySel = null;
    if (opts.selected) {
        onlySel = h('label', { class: 'fb-toggle' }, h('input', { type: 'checkbox', checked: f.onlySelected, onchange: (e) => { f.onlySelected = e.target.checked; emit(); } }), 'Só selecionados');
    }

    const clearBtn = h('button', { type: 'button', class: 'btn sm', hidden: activeCount(f) === 0, onclick: () => {
        Object.assign(f, emptyFilters());
        query.value = '';
        selects.forEach((s) => { s.value = ''; });
        if (onlySel) onlySel.querySelector('input').checked = false;
        emit();
    } }, 'Limpar filtros');

    root.append(h('div', { class: 'fb-top' }, query, count, clearBtn), chipsBox);
    if (selects.length || onlySel) root.append(h('div', { class: 'fb-selects' }, selects, onlySel));
    paintChips();
    // Quem desenha a lista informa quantos cards ficaram visiveis.
    root.setCount = (shown, total) => { count.textContent = shown === total ? `${total} cards` : `${shown} de ${total} cards`; };
    return root;
}
