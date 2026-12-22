import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_RULES, normalizeRules, progress, toggleCheck } from '../src/shared/checklist.js';
import { csvToScenarios, importScenarios, parseCsv, scenariosToCsv, scenariosToMarkdown } from '../src/shared/importer.js';
import { shortSprint, sprintMetrics } from '../src/shared/metrics.js';
import { capacityPlan, pokerSummary } from '../src/shared/planning.js';
import { buildSprintReport } from '../src/shared/report.js';
import { buildRtm, filterRtm, iterationsOf, rtmSummary, rtmToCsv } from '../src/shared/rtm.js';
import { searchEntries } from '../src/shared/search.js';
import { formatDuration, hoursSince, startTimer, stopTimer, totalsByCard } from '../src/shared/timer.js';

const records = [
    { id: 1, title: 'Login', type: 'Product Backlog Item', state: 'Done', iterationPath: 'P\\Sprint 2', testCases: [{ id: 9 }] },
    { id: 2, title: 'Relatório', type: 'Product Backlog Item', state: 'Active', iterationPath: 'P\\Sprint 2', testCases: [] },
    { id: 3, title: 'Bug do menu', type: 'Bug', state: 'New', iterationPath: 'P\\Sprint 2', testCases: [] },
    { id: 4, title: 'Legado', type: 'Product Backlog Item', state: 'Done', iterationPath: 'P\\Sprint 1', testCases: [] },
    { id: 5, title: 'CT solto', type: 'Test Case', state: 'Design', iterationPath: 'P\\Sprint 1', testCases: [] }
];

test('RTM: status, resumo, filtros e CSV', () => {
    const rows = buildRtm(records);
    assert.equal(rows.length, 4); // Test Case fica de fora
    assert.deepEqual(rows.map((r) => r.status), ['covered', 'risk', 'risk', 'uncovered']);
    assert.deepEqual(rtmSummary(rows), { total: 4, covered: 1, risk: 2, uncovered: 1, coveragePct: 25 });
    assert.equal(filterRtm(rows, { iteration: 'P\\Sprint 2', status: 'risk' }).length, 2);
    assert.equal(filterRtm(rows, { query: 'relatorio' })[0].id, 2);
    assert.equal(iterationsOf(rows)[0], 'P\\Sprint 2');
    assert.match(rtmToCsv(rows), /^"ID","Titulo"/);
});

test('metricas por sprint', () => {
    const m = sprintMetrics(buildRtm(records));
    assert.equal(m[0].sprint, 'P\\Sprint 2');
    assert.deepEqual([m[0].total, m[0].covered, m[0].bugs, m[0].bugsOpen, m[0].coveragePct], [3, 1, 1, 1, 33]);
    assert.equal(shortSprint('P\\Sprint 2'), 'Sprint 2');
});

test('checklist: regras, progresso e alternancia', () => {
    assert.deepEqual(normalizeRules(null), DEFAULT_RULES);
    assert.equal(normalizeRules({ dor: [{ id: 'a', text: '  x ' }, { id: 'b', text: '' }] }).dor.length, 1);
    let state = toggleCheck({}, 7, 'dod', 'tests', true);
    state = toggleCheck(state, 7, 'dod', 'bugs', true);
    assert.deepEqual(progress(DEFAULT_RULES.dod, state[7].dod), { done: 2, total: 4, pct: 50, complete: false });
});

test('poker e capacidade', () => {
    assert.deepEqual(pokerSummary({ a: '3', b: '3' }).consensus, true);
    const s = pokerSummary({ a: '2', b: '5', c: '8', d: '?' });
    assert.equal(s.median, 5); assert.equal(s.suggestion, 5); assert.equal(s.consensus, false);
    assert.equal(pokerSummary({ a: '?' }).median, null);
    assert.deepEqual(capacityPlan([{ days: 10, hoursPerDay: 6, focus: 0.5 }], 20), { available: 30, need: 20, loadPct: 67, status: 'ok', gap: 10 });
    assert.equal(capacityPlan([{ days: 1, hoursPerDay: 8 }], 10).status, 'over');
    assert.equal(capacityPlan([], 5).status, 'over');
});

test('cronometro e log', () => {
    const t = startTimer({ id: 1, title: 'A' }, 1000);
    const e = stopTimer(t, 61000);
    assert.equal(e.ms, 60000);
    assert.equal(stopTimer(t, 500).ms, 0);
    assert.equal(formatDuration(3723000), '1h 02min');
    assert.equal(formatDuration(65000), '1min 05s');
    assert.equal(totalsByCard([e, { ...e, id: 'x', ms: 1000 }])[0].sessions, 2);
    assert.equal(hoursSince([{ start: 10, ms: 3600000 }], 5), 1);
});

test('importacao CSV (aspas, ; e continuação) e JSON', () => {
    assert.deepEqual(parseCsv('a;b\n"x;y";2'), [['a', 'b'], ['x;y', '2']]);
    const csv = 'Título,Passo,Resultado esperado\nLogin,"Abrir, a tela",Tela aberta\n,Logar,Home\nSair,Clicar,Deslogado';
    const sc = csvToScenarios(csv);
    assert.equal(sc.length, 2); assert.equal(sc[0].steps.length, 2); assert.equal(sc[0].steps[0].action, 'Abrir, a tela');
    assert.throws(() => csvToScenarios('a,b\n1,2'), /colunas/);
    assert.equal(importScenarios('x.json', '[{"title":"T","steps":[{"action":"a","expected":"b"}]}]')[0].steps[0].expected, 'b');
    assert.equal(csvToScenarios(scenariosToCsv(sc))[0].title, 'Login');
    assert.match(scenariosToMarkdown(sc), /### 1\. Login/);
});

test('relatorio de sprint e busca global', () => {
    const deploy = { summary: { total: 2, liberados: 1, problemas: 1, pendentes: 0 }, items: [{ id: 3, title: 'X', liberado: 'no', issues: ['sem CT'], children: [] }] };
    const md = buildSprintReport({ sprintPath: 'P\\Sprint 2', deploy, rtmRows: buildRtm(records), support: { open: 2 }, hoursTested: 4.5, date: new Date(2026, 0, 5) });
    assert.match(md, /# Relatório de QA — Sprint 2/); assert.match(md, /#3 X: sem CT/); assert.match(md, /4.5 h/); assert.match(md, /#2 Relatório/);
    const entries = [{ id: 12, title: 'Login SSO' }, { id: 13, title: 'Outro', hint: 'login antigo' }];
    assert.deepEqual(searchEntries(entries, 'login').map((e) => e.id), [12, 13]);
    assert.equal(searchEntries(entries, '#13')[0].id, 13);
    assert.deepEqual(searchEntries(entries, ''), []);
});

import { buildBugComment, failureEntry, reportFromDraft, withBugPrefix } from '../src/shared/bug.js';

test('bug: prefixo, escape de HTML, rascunho e entrada de falha', () => {
    assert.equal(withBugPrefix('Fix : Erro no login'), '[BUG] Erro no login');
    assert.equal(withBugPrefix('  '), '');
    const html = buildBugComment({ found: '<script>x</script>\nlinha2', steps: ['a & b'], failures: [{ testCaseId: 5, title: 'CT <1>' }] });
    assert.ok(!html.includes('<script>')); assert.match(html, /&lt;script&gt;x&lt;\/script&gt;<br>linha2/); assert.match(html, /a &amp; b/); assert.match(html, /#5 CT &lt;1&gt;/);
    assert.deepEqual(reportFromDraft({ title: 'T', severity: 'weird', repro_steps: [1, 2] }), { title: 'T', severity: 'medium', found: '', expected: '', technical: '', steps: ['1', '2'] });
    const f = failureEntry({ id: 9, title: 'CT', steps: [{ action: 'a', expected: 'b' }, { action: 'c', expected: 'd' }] }, { stepIndex: 1, actual: ' x ' });
    assert.equal(f.failedStepOrder, 2); assert.equal(f.steps[1].outcome, 'Failed'); assert.equal(f.actual, 'x');
});
