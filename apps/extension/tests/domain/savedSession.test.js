import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSavedSession, restoreSavedSession, removeSession } from '../../src/domain/savedSession.js';

test('buildSavedSession: monta o formato persistido em qualiflowSavedSessions', () => {
    const scenarios = [{ title: 'CT1' }];
    const session = buildSavedSession(
        { workItem: { id: 1 }, scenarios, coverageData: { score: 80 }, copyContext: { mode: 'manual' } },
        1234
    );
    assert.deepEqual(Object.keys(session).sort(), ['copyContext', 'coverageData', 'scenariosData', 'timestamp', 'workItem']);
    assert.equal(session.timestamp, 1234);
    assert.equal(session.scenariosData, scenarios);
    assert.equal(session.coverageData.test_cases, scenarios);
});

test('buildSavedSession: sem coverageData nao quebra', () => {
    const session = buildSavedSession({ workItem: {}, scenarios: [] }, 1);
    assert.equal(session.coverageData, undefined);
});

test('restoreSavedSession: sessoes antigas sem coverageData usam scenariosData', () => {
    const scenarios = { test_cases: [{ title: 'antigo' }] };
    const restored = restoreSavedSession({ workItem: { id: 2 }, scenariosData: scenarios });
    assert.equal(restored.coverageData, scenarios);
    assert.equal(restored.copyContext, null);
});

test('restoreSavedSession: coverageData.test_cases aponta para os cenarios salvos', () => {
    const scenarios = [{ title: 'novo' }];
    const restored = restoreSavedSession({
        workItem: {},
        scenariosData: scenarios,
        coverageData: { test_cases: [{ title: 'velho' }] },
        copyContext: { mode: 'adapted' }
    });
    assert.equal(restored.coverageData.test_cases, scenarios);
    assert.deepEqual(restored.copyContext, { mode: 'adapted' });
});

test('removeSession: nao muta o objeto original', () => {
    const sessions = { a: 1, b: 2 };
    const next = removeSession(sessions, 'a');
    assert.deepEqual(next, { b: 2 });
    assert.deepEqual(sessions, { a: 1, b: 2 });
});
