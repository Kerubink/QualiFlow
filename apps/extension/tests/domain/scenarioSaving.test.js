import test from 'node:test';
import assert from 'node:assert/strict';
import { saveScenarios } from '../../src/application/scenarioSaving.js';

function deps() {
    const calls = [];
    return {
        calls,
        getSettings: async () => ({ selectedBoard: 'azure', azureOrg: 'o', azureProject: 'p' }),
        azure: {
            azureCreateTestCase: async (item) => { calls.push(['create', item.title, item.id_original]); return { id: 900 + calls.length }; },
            azureUpdateTestCase: async (item) => { calls.push(['update', item.title, item.id_original]); return { id: item.id_original }; }
        },
        jira: {}
    };
}

test('salvar: id_original de CT do card atualiza; id desconhecido vira CT novo (nunca sobrescreve nem falha)', async () => {
    const d = deps();
    const res = await saveScenarios({
        provider: 'azure',
        existingTestIds: [22162],
        parentData: { id: 1, title: 'card' },
        scenarios: [
            { title: 'A', id_original: 22162, steps: [], parameters: {} },
            { title: 'B', id_original: 99999, steps: [], parameters: {} },
            { title: 'C', steps: [], parameters: {} }
        ]
    }, d);
    assert.equal(res.success, true);
    assert.deepEqual(d.calls, [['update', 'A', 22162], ['create', 'B', undefined], ['create', 'C', undefined]]);
    assert.deepEqual(res.results.map((r) => r.action), ['updated', 'created', 'created']);
    assert.match(res.message, /2 teste\(s\) criado\(s\) e 1 atualizado\(s\)/);
});
