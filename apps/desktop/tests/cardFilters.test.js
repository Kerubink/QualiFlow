import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_QA, activeCount, applyFilters, assigneeOf, emptyFilters, facets, filterTree, flattenTree, matches } from '../src/shared/cardFilters.js';

const cards = [
    { id: 101, title: 'Cadastro de cliente', type: 'Product Backlog Item', state: 'Active', area: 'Portal', qaResponsibles: ['Kauã'], stackTags: ['Backend'], tags: 'Backend; Liberado deploy', liberado: 'yes' },
    { id: 102, title: 'Relatório de vendas', type: 'Bug', state: 'Closed', area: 'Portal', qaResponsibles: [], stackTags: ['Front'], tags: 'Front', liberado: 'no' },
    { id: 103, title: 'Integração de pagamento', type: 'Product Backlog Item', state: 'Em correção', area: 'API', qaResponsibles: ['Marcos', 'Kauã'], stackTags: ['Backend', 'Front'], tags: '', liberado: 'pending', assignedTo: { displayName: 'Ana Souza' } }
];
const ids = (list) => list.map((c) => c.id);

test('busca ignora acento/caixa, aceita #id e exige todos os termos', () => {
    assert.deepEqual(ids(applyFilters(cards, { query: 'relatorio' })), [102]);
    assert.deepEqual(ids(applyFilters(cards, { query: '#101' })), [101]);
    assert.deepEqual(ids(applyFilters(cards, { query: 'portal bug' })), [102]);
    assert.deepEqual(ids(applyFilters(cards, { query: 'ana' })), [103]);
    assert.deepEqual(ids(applyFilters(cards, { query: 'integracao zzz' })), []);
    assert.equal(ids(applyFilters(cards, emptyFilters())).length, 3);
});

test('filtros por estado (bucket), tipo, area, QA, stack e liberacao se combinam', () => {
    assert.deepEqual(ids(applyFilters(cards, { buckets: ['done'] })), [102]);
    assert.deepEqual(ids(applyFilters(cards, { buckets: ['doing', 'fixing'] })), [101, 103]);
    assert.deepEqual(ids(applyFilters(cards, { type: 'Bug' })), [102]);
    assert.deepEqual(ids(applyFilters(cards, { area: 'API' })), [103]);
    assert.deepEqual(ids(applyFilters(cards, { qa: 'Kauã' })), [101, 103]);
    assert.deepEqual(ids(applyFilters(cards, { qa: NO_QA })), [102]);
    assert.deepEqual(ids(applyFilters(cards, { stack: 'Front' })), [102, 103]);
    assert.deepEqual(ids(applyFilters(cards, { liberado: 'pending' })), [103]);
    assert.deepEqual(ids(applyFilters(cards, { qa: 'Kauã', stack: 'Front', buckets: ['fixing'] })), [103]);
});

test('so selecionados usa o conjunto informado', () => {
    assert.deepEqual(ids(applyFilters(cards, { onlySelected: true }, new Set([102]))), [102]);
    assert.equal(matches(cards[0], { onlySelected: true }, null), false);
});

test('filterTree mantem pai por causa do filho e filhos do pai que casa', () => {
    const tree = [{ id: 1, title: 'Pai', state: 'Active', children: [{ id: 2, title: 'Filho alvo', state: 'Active', children: [] }, { id: 3, title: 'Outro', state: 'Active', children: [] }] }, { id: 4, title: 'Solto', state: 'Active', children: [] }];
    const byChild = filterTree(tree, { query: 'alvo' });
    assert.deepEqual(flattenTree(byChild).map((n) => n.id), [1, 2]);
    const byParent = filterTree(tree, { query: 'pai' });
    assert.deepEqual(flattenTree(byParent).map((n) => n.id), [1]);
    assert.equal(filterTree(tree, {}).length, 2);
    assert.equal(tree[0].children.length, 2); // nao altera a arvore original
});

test('facets lista opcoes e conta por estado', () => {
    const f = facets(cards);
    assert.deepEqual(f.types, ['Bug', 'Product Backlog Item']);
    assert.deepEqual(f.qas, ['Kauã', 'Marcos']);
    assert.equal(f.withoutQa, 1);
    assert.deepEqual(f.stacks, ['Backend', 'Front']);
    assert.equal(f.buckets.done, 1);
});

test('activeCount e assigneeOf', () => {
    assert.equal(activeCount(emptyFilters()), 0);
    assert.equal(activeCount({ query: ' x ', buckets: ['done'], qa: 'A' }), 3);
    assert.equal(assigneeOf({ assignedTo: 'a@b.com' }), 'a@b.com');
    assert.equal(assigneeOf({}), '');
});
