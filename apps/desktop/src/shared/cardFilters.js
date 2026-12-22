// Filtros de cards das telas do Hub (puro, sem DOM). Funciona com cards da validacao de deploy, da sustentacao e da estimativa:
// le os campos de forma defensiva (type, state, area, tags, stackTags, qaResponsibles, assignedTo).
import { BUCKETS, bucketOf } from './workflowStates.js';

export const NO_QA = '__sem_qa__';

export const emptyFilters = () => ({ query: '', buckets: [], type: '', area: '', qa: '', stack: '', liberado: '', onlySelected: false });

export const fold = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function assigneeOf(card) {
    const a = card?.assignedTo;
    if (!a) return '';
    if (typeof a === 'string') return a;
    return String(a.displayName || a.uniqueName || '');
}

const listOf = (value) => (Array.isArray(value) ? value.map(String).filter(Boolean) : []);
export const qaOf = (card) => listOf(card?.qaResponsibles);
export const stackOf = (card) => listOf(card?.stackTags);

function haystack(card) {
    return fold([card.id, card.title, card.type, card.state, card.area, card.tags, qaOf(card).join(' '), stackOf(card).join(' '), assigneeOf(card), listOf(card.issues).join(' ')].join(' '));
}

export function matches(card, filters, selected = null) {
    const f = { ...emptyFilters(), ...filters };
    if (f.onlySelected && !(selected && selected.has(card.id))) return false;
    if (f.buckets.length && !f.buckets.includes(bucketOf(card.state))) return false;
    if (f.type && card.type !== f.type) return false;
    if (f.area && card.area !== f.area) return false;
    if (f.liberado && card.liberado !== f.liberado) return false;
    if (f.stack && !stackOf(card).includes(f.stack)) return false;
    if (f.qa) {
        const qa = qaOf(card);
        if (f.qa === NO_QA ? qa.length > 0 : !qa.includes(f.qa)) return false;
    }
    const terms = fold(f.query).replace(/#/g, '').split(/\s+/).filter(Boolean);
    if (terms.length) {
        const text = haystack(card);
        if (!terms.every((t) => text.includes(t))) return false;
    }
    return true;
}

export const applyFilters = (cards, filters, selected = null) => (cards || []).filter((card) => matches(card, filters, selected));

// Arvore (cards com `children`): mantem o no se ele ou algum descendente casa; um no que casa leva os filhos que casam,
// e um pai que so aparece por causa do filho mantem apenas os filhos que casam.
export function filterTree(nodes, filters, selected = null) {
    const out = [];
    for (const node of nodes || []) {
        const children = filterTree(node.children, filters, selected);
        if (matches(node, filters, selected) || children.length) out.push({ ...node, children });
    }
    return out;
}

const sorted = (set) => [...set].sort((a, b) => a.localeCompare(b, 'pt-BR'));

// Opcoes disponiveis nos cards (so mostra um seletor quando ha o que escolher).
export function facets(cards) {
    const types = new Set(); const areas = new Set(); const qas = new Set(); const stacks = new Set();
    const counts = Object.fromEntries(BUCKETS.map((b) => [b, 0]));
    let withoutQa = 0;
    for (const card of cards || []) {
        if (card.type) types.add(card.type);
        if (card.area) areas.add(card.area);
        const qa = qaOf(card);
        qa.forEach((q) => qas.add(q));
        if (!qa.length) withoutQa += 1;
        stackOf(card).forEach((s) => stacks.add(s));
        counts[bucketOf(card.state)] += 1;
    }
    return { types: sorted(types), areas: sorted(areas), qas: sorted(qas), stacks: sorted(stacks), withoutQa, buckets: counts };
}

export function activeCount(filters) {
    const f = { ...emptyFilters(), ...filters };
    return [f.query.trim(), f.buckets.length, f.type, f.area, f.qa, f.stack, f.liberado, f.onlySelected].filter(Boolean).length;
}

export const flattenTree = (nodes, out = []) => { for (const n of nodes || []) { out.push(n); flattenTree(n.children, out); } return out; };
