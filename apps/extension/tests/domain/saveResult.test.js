import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSaveErrorMessage, countSuccesses } from '../../src/domain/saveResult.js';

test('buildSaveErrorMessage: usa mensagem padrao quando nao ha erro', () => {
    assert.equal(buildSaveErrorMessage({}), 'Erro desconhecido ao salvar testes.');
});

test('buildSaveErrorMessage: lista os testes que falharam', () => {
    const msg = buildSaveErrorMessage({
        error: 'Falha',
        results: [
            { status: 'error', title: 'CT1', error: 'campo invalido' },
            { status: 'error', title: 'CT2' }
        ]
    });
    assert.match(msg, /- CT1: campo invalido/);
    assert.match(msg, /- CT2: Sem mensagem/);
});

test('buildSaveErrorMessage: sucesso parcial informa contagens', () => {
    const msg = buildSaveErrorMessage({
        error: 'Falha',
        partialSuccess: true,
        results: [{ status: 'success' }, { status: 'success' }, { status: 'error', title: 'CT3' }]
    });
    assert.match(msg, /SUCESSO PARCIAL: 2 teste\(s\) criado\(s\), 1 falharam/);
});

test('countSuccesses: aceita undefined e conta so os sucessos', () => {
    assert.equal(countSuccesses(undefined), 0);
    assert.equal(countSuccesses([{ status: 'success' }, { status: 'error' }]), 1);
});
