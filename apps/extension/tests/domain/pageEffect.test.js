import test from 'node:test';
import assert from 'node:assert/strict';
import { describeEffect, hashText, pushTrail } from '../../src/domain/pageEffect.js';

const base = { url: 'https://x.com/a', title: 'A', dialog: '', alerts: [], textHash: '1', interactive: 10, scrollY: 0 };

test('describeEffect: sem diferenca avisa que a acao nao teve efeito', () => {
    assert.match(describeEffect(base, { ...base }), /nenhuma mudança visível/);
});

test('describeEffect: URL, dialogo, mensagens novas e contagem de elementos', () => {
    assert.match(describeEffect(base, { ...base, url: 'https://x.com/b?q=1' }), /URL mudou para \/b\?q=1/);
    assert.match(describeEffect(base, { ...base, dialog: 'Novo contrato' }), /abriu o diálogo «Novo contrato»/);
    assert.match(describeEffect({ ...base, dialog: 'D' }, { ...base }), /diálogo fechou/);
    assert.match(describeEffect(base, { ...base, alerts: ['CPF inválido'] }), /«CPF inválido»/);
    assert.doesNotMatch(describeEffect({ ...base, alerts: ['x'] }, { ...base, alerts: ['x'], textHash: '2' }), /mensagens/);
    assert.match(describeEffect(base, { ...base, interactive: 14 }), /subiu 4/);
});

test('describeEffect: so conteudo ou so rolagem; entrada ausente devolve vazio', () => {
    assert.match(describeEffect(base, { ...base, textHash: '2' }), /conteúdo da página mudou/);
    assert.match(describeEffect(base, { ...base, scrollY: 300 }), /rolagem mudou/);
    assert.equal(describeEffect(null, base), '');
});

test('hashText e estavel e distingue textos', () => {
    assert.equal(hashText('abc'), hashText('abc'));
    assert.notEqual(hashText('abc'), hashText('abd'));
});

test('pushTrail: nao repete a mesma pagina, limita e ignora url vazia', () => {
    let t = pushTrail([], { url: 'u1', title: 'T1' });
    t = pushTrail(t, { url: 'u1', title: 'T1' });
    assert.equal(t.length, 1);
    t = pushTrail(t, { url: 'u2', title: 'T2' });
    assert.deepEqual(t.map((p) => p.url), ['u1', 'u2']);
    for (let i = 0; i < 20; i++) t = pushTrail(t, { url: `n${i}` });
    assert.equal(t.length, 8);
    assert.equal(pushTrail(t, {}), t);
});
