import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPlanOrder, casesForBackend, describePlanEntry, groupCases, hasPlan, planForCase } from '../../src/domain/runPlan.js';
import { buildSkillIndex, selectEnabledSkills } from '../../src/domain/agentSkills.js';
import { AGENT_ACTIONS, describeAction, isValidStep } from '../../src/domain/agentRun.js';
import { restoreRun, serializeRun } from '../../src/domain/runSnapshot.js';

const TCS = [{ id: 1, title: 'Excluir', steps: [{ action: 'Clicar', expected: 'ok' }] }, { id: 2, title: 'Login' }, { id: 3, title: 'Criar' }];
const PLAN = {
    summary: 's', strategy: ['a', 'b', 'c', 'd', 'e'],
    order: [
        { id: '2', group: 'Login', route: '/login', reason: 'acesso', risk: 'none', resetState: false },
        { id: '3', group: 'Clientes', route: '/clientes', reason: '', risk: 'none', resetState: true },
        { id: '1', group: 'Clientes', route: '/clientes', reason: '', risk: 'destructive', resetState: false }
    ]
};

test('casesForBackend envia id como texto e passos limpos', () => {
    const out = casesForBackend(TCS);
    assert.equal(out[0].id, '1');
    assert.deepEqual(out[0].steps, [{ action: 'Clicar', expected: 'ok' }]);
    assert.deepEqual(out[1].steps, []);
});

test('applyPlanOrder segue o plano, nunca perde nem duplica CT', () => {
    assert.deepEqual(applyPlanOrder(TCS, PLAN).map((t) => t.id), [2, 3, 1]);
    const parcial = { order: [{ id: '3', group: 'A' }, { id: '3', group: 'A' }, { id: '99', group: 'B' }] };
    assert.deepEqual(applyPlanOrder(TCS, parcial).map((t) => t.id), [3, 1, 2]);
    assert.deepEqual(applyPlanOrder(TCS, null).map((t) => t.id), [1, 2, 3]);
    assert.equal(hasPlan({ order: [] }), false);
});

test('groupCases reune por grupo na ordem informada', () => {
    const groups = groupCases(applyPlanOrder(TCS, PLAN), PLAN);
    assert.deepEqual(groups.map((g) => [g.name, g.items.length]), [['Login', 1], ['Clientes', 2]]);
    assert.equal(groups[1].items[0].resetState, true);
    assert.equal(groupCases(TCS, null)[0].name, 'Outros');
});

test('planForCase usa a ordem real da execucao (filtrada pelo QA)', () => {
    const ordered = applyPlanOrder(TCS, PLAN);
    const ctx = planForCase(PLAN, 3, ordered);
    assert.equal(ctx.group, 'Clientes');
    assert.equal(ctx.previousGroup, 'Login');
    assert.equal(ctx.nextGroup, 'Clientes');
    assert.equal(ctx.positionInGroup, '1/2');
    assert.equal(ctx.resetState, true);
    assert.equal(ctx.strategy.length, 4);
    // QA desmarcou o CT de login: o vizinho anterior some
    assert.equal(planForCase(PLAN, 3, ordered.filter((t) => t.id !== 2)).previousGroup, '');
    assert.equal(planForCase(PLAN, 77, ordered), null);
    assert.equal(planForCase(null, 3, ordered), null);
    assert.match(describePlanEntry(PLAN, 3, ordered), /Clientes.*\/clientes.*estado limpo/);
});

test('skills: fixadas vem primeiro e o indice lista as que ficaram de fora', () => {
    const skills = [
        { name: 'login-ecos', description: 'login e senha', content: 'rota /login', enabled: true },
        { name: 'pedidos', description: 'tela de pedidos', content: 'menu pedidos', enabled: true },
        { name: 'desligada', description: 'x', content: 'y', enabled: false }
    ];
    const pinned = selectEnabledSkills(skills, 'pedidos', { pinned: ['login-ecos'] });
    assert.deepEqual(pinned.map((s) => s.name), ['login-ecos', 'pedidos']);
    const few = selectEnabledSkills(skills, 'pedidos', { budget: 20 }).slice(0, 1);
    assert.deepEqual(buildSkillIndex(skills, few).map((s) => s.name), few[0].name === 'pedidos' ? ['login-ecos'] : ['pedidos']);
    assert.deepEqual(buildSkillIndex(skills, []).map((s) => s.name), ['login-ecos', 'pedidos']);
});

test('agente: load_skill e uma acao valida e descrita', () => {
    assert.ok(AGENT_ACTIONS.includes('load_skill'));
    assert.equal(isValidStep({ action: 'load_skill', value: 'x' }), true);
    assert.match(describeAction({ action: 'load_skill', value: 'login-ecos' }), /login-ecos/);
});

test('snapshot da execucao preserva o plano', () => {
    const state = { runId: 1, testCases: TCS, plan: PLAN, currentTcIndex: 0, runTimer: {}, ctTimers: {} };
    const snap = serializeRun(state, { workItemId: 9 });
    assert.deepEqual(snap.plan, PLAN);
    assert.deepEqual(restoreRun(snap).plan, PLAN);
    assert.equal(restoreRun({ ...snap, plan: undefined }).plan, null);
});
