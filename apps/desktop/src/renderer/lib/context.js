// Helpers compartilhados pelas telas: pre-requisitos de board e carga de iteracoes.
import { api } from './api.js';
import { h } from './dom.js';
import { applyFilters } from '../../shared/cardFilters.js';

export function needsBoard(settings, ctx) {
    if (settings?.has_azureAuth && settings.azureOrg && settings.azureProject) return null;
    return h('div', { class: 'empty' },
        h('p', {}, 'Conecte o Azure DevOps e escolha organização e projeto para usar esta tela.'),
        h('button', { class: 'btn primary', onclick: () => ctx.go('settings') }, 'Abrir configurações'));
}

let iterationsCache = null;
export async function loadIterations(force = false) {
    if (!iterationsCache || force) iterationsCache = await api.board('iterations');
    return iterationsCache;
}
export function resetIterations() {
    iterationsCache = null;
}

export function iterationSelect(iterations, current, onChange) {
    const select = h('select', { class: 'input', 'aria-label': 'Sprint', onchange: () => onChange(select.value) },
        h('option', { value: '' }, 'Selecione a sprint'),
        iterations.map((it) => h('option', { value: it.path, selected: it.path === current }, it.name)));
    return select;
}

export function flatten(items, out = []) {
    for (const item of items || []) {
        out.push(item);
        flatten(item.children, out);
    }
    return out;
}

// Cards da sprint selecionada (arvore achatada da validacao de deploy): usados em seletores.
export async function sprintCards(settings) {
    const iterations = await loadIterations();
    const path = settings.iterationPath || iterations[0]?.path;
    if (!path) return [];
    const deploy = await api.board('deployValidation', { iterationPath: path });
    return flatten(deploy.items);
}

// Seletor de card com busca: o campo filtra as opcoes por ID/titulo/tag enquanto voce digita.
export function cardSelect(cards, onChange, placeholder = 'Escolha um card da sprint') {
    const select = h('select', { class: 'input', 'aria-label': 'Card', onchange: () => onChange(cards.find((c) => String(c.id) === select.value) || null) });
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Filtrar cards por ID, título, QA…', 'aria-label': 'Filtrar cards' });
    const count = h('span', { class: 'hint' });
    const paint = () => {
        const shown = applyFilters(cards, { query: search.value });
        const keep = select.value;
        select.replaceChildren(h('option', { value: '' }, placeholder), ...shown.map((c) => h('option', { value: c.id, selected: String(c.id) === keep }, `#${c.id} ${c.title}`.slice(0, 90))));
        count.textContent = search.value.trim() ? `${shown.length} de ${cards.length} cards` : `${cards.length} cards`;
        if (select.value !== keep) onChange(cards.find((c) => String(c.id) === select.value) || null);
    };
    search.oninput = paint;
    paint();
    return h('div', { class: 'cardpicker' }, search, select, count);
}
