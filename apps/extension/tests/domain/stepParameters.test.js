import test from 'node:test';
import assert from 'node:assert/strict';
import { applyParameters, highlightParameters, parameterEntries } from '../../src/domain/stepParameters.js';

const params = { empresa: 'Empresa Teste', valor: 'R$ 1', valor_hora: 'R$ 100,00', vazio: '' };

test('applyParameters: troca @nome pelo valor, do nome mais longo ao mais curto', () => {
    assert.equal(applyParameters('Abre @empresa e mostra @valor_hora (@valor)', params), 'Abre Empresa Teste e mostra R$ 100,00 (R$ 1)');
});

test('applyParameters: ignora parametro sem valor, @ desconhecido e e-mails', () => {
    assert.equal(applyParameters('@vazio, @outro e ana@empresa.com', params), '@vazio, @outro e ana@empresa.com');
});

test('applyParameters: aceita chaves com @ e texto sem parametros', () => {
    assert.equal(applyParameters('x @a', { '@a': '1' }), 'x 1');
    assert.equal(applyParameters('sem nada', params), 'sem nada');
    assert.equal(applyParameters('x @a', null), 'x @a');
});

test('highlightParameters: destaca o valor escapado e guarda o nome no tooltip', () => {
    const html = highlightParameters('Abre @empresa', { empresa: '<b>A&B</b>' });
    assert.equal(html, 'Abre <span class="qualiflow-run-param" title="@empresa">&lt;b&gt;A&amp;B&lt;/b&gt;</span>');
});

test('parameterEntries: so valores preenchidos', () => {
    assert.deepEqual(parameterEntries(params).map(([n]) => n), ['valor_hora', 'empresa', 'valor']);
});
