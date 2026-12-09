import test from 'node:test';
import assert from 'node:assert/strict';
import {
    MAX_ACTIONS_PER_RUN, MAX_ACTIONS_PER_SUITE, MAX_HISTORY, assessAction, buildHistoryEntry, checkLimits,
    describeAction, isNavigationAllowed, isRepeating, isValidStep, trimHistory
} from '../../src/domain/agentRun.js';

test('assessAction: digitar em campo secreto e bloqueado', () => {
    const r = assessAction({ action: 'type', text: 'x' }, { secret: true, name: 'Senha' });
    assert.equal(r.blocked, true);
    assert.equal(r.needsApproval, true);
});

test('assessAction: risco marcado pelo modelo exige aprovacao', () => {
    assert.equal(assessAction({ action: 'click', risk: 'destructive' }, { name: 'OK' }).needsApproval, true);
    assert.equal(assessAction({ action: 'click', risk: 'sensitive' }, { name: 'OK' }).needsApproval, true);
    assert.equal(assessAction({ action: 'click', risk: 'none' }, { name: 'OK' }).needsApproval, false);
});

test('assessAction: nome destrutivo exige aprovacao mesmo com risk none; salvar/enviar nao', () => {
    for (const name of ['Excluir conta', 'Remover item', 'Apagar', 'Finalizar compra', 'Pagar agora', 'Cancelar assinatura']) {
        assert.equal(assessAction({ action: 'click', risk: 'none' }, { name }).needsApproval, true, name);
    }
    for (const name of ['Salvar', 'Enviar', 'Cadastrar', 'Cancelar', 'Voltar']) {
        assert.equal(assessAction({ action: 'click', risk: 'none' }, { name }).needsApproval, false, name);
    }
});

test('isNavigationAllowed: so mesma origem e protocolo http(s)', () => {
    const base = 'http://127.0.0.1:5174/dev/sistema.html';
    assert.equal(isNavigationAllowed('/dev/outra.html', base).ok, true);
    assert.equal(isNavigationAllowed('http://127.0.0.1:5174/x', base).ok, true);
    assert.equal(isNavigationAllowed('https://outro.com/x', base).ok, false);
    assert.equal(isNavigationAllowed('javascript:alert(1)', base).ok, false);
    assert.equal(isNavigationAllowed('', 'lixo').ok, false);
});

test('describeAction: cobre cada acao e desconhecida', () => {
    const el = { name: 'Salvar', role: 'button', tag: 'button' };
    assert.match(describeAction({ action: 'click' }, el), /Clicar em «Salvar»/);
    assert.match(describeAction({ action: 'type', text: 'abc' }, el), /Digitar "abc"/);
    assert.match(describeAction({ action: 'check', value: 'false' }, el), /Desmarcar/);
    assert.match(describeAction({ action: 'wait', ms: 99999 }, null), /5000 ms/);
    assert.match(describeAction({ action: 'xyz' }), /desconhecida/);
});

test('isRepeating: detecta a mesma acao no alvo repetida', () => {
    const click = { action: 'click', target: 3 };
    const history = [{ action: click }, { action: click }];
    assert.equal(isRepeating(history, click, 3), true);
    assert.equal(isRepeating(history, { action: 'click', target: 4 }, 3), false);
    assert.equal(isRepeating([{ action: click }], click, 3), false);
    assert.equal(isRepeating([{ action: { action: 'type', target: 1, text: 'a' } }, { action: { action: 'type', target: 1, text: 'b' } }], { action: 'type', target: 1, text: 'b' }, 3), false);
});

test('checkLimits: bloqueia ao atingir os limites por CT e por bateria', () => {
    assert.equal(checkLimits({ actionsInRun: 0 }).ok, true);
    assert.equal(checkLimits({ actionsInRun: MAX_ACTIONS_PER_RUN }).ok, false);
    assert.equal(checkLimits({ actionsInSuite: MAX_ACTIONS_PER_SUITE }).ok, false);
});

test('buildHistoryEntry e trimHistory: tiram o raciocinio e limitam o tamanho', () => {
    const entry = buildHistoryEntry({ action: 'click', target: 2, thought: 'x', evidence: 'y', question: 'z' }, 'a'.repeat(500));
    assert.deepEqual(entry.action, { action: 'click', target: 2 });
    assert.equal(entry.result.length, 240);
    const many = Array.from({ length: 30 }, (_, i) => ({ i }));
    assert.equal(trimHistory(many).length, MAX_HISTORY);
    assert.equal(trimHistory(many).at(-1).i, 29);
});

test('isValidStep: so acoes conhecidas', () => {
    assert.equal(isValidStep({ action: 'click' }), true);
    assert.equal(isValidStep({ action: 'format_disk' }), false);
    assert.equal(isValidStep(null), false);
});

test('fill_form: acao valida, descricao e historico com os valores preenchidos', () => {
    const step = { action: 'fill_form', fields: [{ target: 1, action: 'type', text: 'Ana' }, { target: 2, action: 'select', value: 'SP' }] };
    assert.equal(isValidStep(step), true);
    assert.match(describeAction(step), /2 campos/);
    const entry = buildHistoryEntry(step, 'x'.repeat(500));
    assert.equal(entry.action.fields, undefined);
    assert.match(entry.action.text, /Ana/);
    assert.equal(entry.result.length, 500);
});
