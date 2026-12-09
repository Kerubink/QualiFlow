import test from 'node:test';
import assert from 'node:assert/strict';
import {
    MAX_HISTORY, QUICK_ACTIONS, buildAssistantContext, buildRequestMessages, findQuickAction, renderAssistantText
} from '../../src/domain/assistant.js';

const tc = {
    id: 7,
    title: '<b>Validar CPF</b>',
    steps: [
        { order: 1, action: '<p>Abrir tela</p>', expected: 'abre' },
        { order: 2, action: 'Informar CPF', expected: 'valida' }
    ]
};

test('QUICK_ACTIONS: ids unicos e findQuickAction encontra ou devolve null', () => {
    const ids = QUICK_ACTIONS.map((a) => a.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(findQuickAction('data').id, 'data');
    assert.equal(findQuickAction('inexistente'), null);
});

test('buildAssistantContext: limpa HTML, marca passo atual e junta resultados por passo', () => {
    const ctx = buildAssistantContext({
        workItem: { id: 1, title: 'PBI' },
        tc,
        stepResults: [{ outcome: 'Passed' }, { outcome: 'None', comment: ' travou ' }],
        stepIndex: 1,
        position: '1/3',
        passed: 1,
        failed: 0,
        consoleText: 'erro 500'
    });
    assert.equal(ctx.testCase.title, 'Validar CPF');
    assert.equal(ctx.testCase.currentStepOrder, 2);
    assert.deepEqual(ctx.testCase.steps[0], { order: 1, action: 'Abrir tela', expected: 'abre', outcome: 'Passed', comment: '' });
    assert.equal(ctx.testCase.steps[1].comment, 'travou');
    assert.deepEqual(ctx.run, { position: '1/3', passed: '1', failed: '0' });
    assert.equal(ctx.console, 'erro 500');
});

test('buildAssistantContext: sem CT ativo devolve testCase nulo e campos vazios', () => {
    const ctx = buildAssistantContext({});
    assert.equal(ctx.testCase, null);
    assert.equal(ctx.environment, '');
    assert.equal(ctx.notes, '');
});

test('buildRequestMessages: ignora pendentes, erros e vazias, e limita ao tamanho maximo', () => {
    const history = [
        { role: 'user', text: 'a' },
        { role: 'assistant', text: '', pending: true },
        { role: 'assistant', text: 'falhou', error: true },
        { role: 'system', text: 'x' },
        { role: 'user', text: '   ' }
    ];
    assert.deepEqual(buildRequestMessages(history), [{ role: 'user', text: 'a' }]);
    const many = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `m${i}` }));
    const kept = buildRequestMessages(many);
    assert.equal(kept.length, MAX_HISTORY);
    assert.equal(kept.at(-1).text, 'm39');
});

test('renderAssistantText: escapa HTML e converte so listas, negrito e codigo', () => {
    const html = renderAssistantText('Use **CPF** `11111111111`\n- primeiro\n- <img src=x onerror=alert(1)>\n\nFim');
    assert.equal(
        html,
        '<p>Use <strong>CPF</strong> <code>11111111111</code></p><ul><li>primeiro</li><li>&lt;img src=x onerror=alert(1)&gt;</li></ul><p>Fim</p>'
    );
    assert.ok(!html.includes('<img'));
});

test('renderAssistantText: texto vazio ou nulo vira string vazia', () => {
    assert.equal(renderAssistantText(''), '');
    assert.equal(renderAssistantText(null), '');
});
