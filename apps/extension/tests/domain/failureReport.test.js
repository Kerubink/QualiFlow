import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildConsolidatedBugHtml, buildFailureEntry, buildTechnicalDetails, firstFailedStepIndex,
    normalizeKind, parseReproSteps, reproStepsToText, withKindPrefix
} from '../../src/domain/failureReport.js';

const tc = { id: 19835, title: 'INT &lt;API&gt;', steps: [
    { order: 1, action: 'Abrir', expected: 'ok' },
    { order: 2, action: 'Salvar', expected: 'salvo' }
] };

test('normalizeKind cai em bug para valor desconhecido', () => {
    assert.equal(normalizeKind('FIX'), 'fix');
    assert.equal(normalizeKind('x'), 'bug');
    assert.equal(normalizeKind(undefined), 'bug');
});

test('withKindPrefix troca prefixo anterior e ignora titulo vazio', () => {
    assert.equal(withKindPrefix('fix', '[BUG] CT 1 quebra'), 'FIX : CT 1 quebra');
    assert.equal(withKindPrefix('bug', 'FIX : x'), '[BUG] x');
    assert.equal(withKindPrefix('bug', '  '), '');
});

test('firstFailedStepIndex', () => {
    assert.equal(firstFailedStepIndex([{ outcome: 'Passed' }, { outcome: 'Failed' }]), 1);
    assert.equal(firstFailedStepIndex([{ outcome: 'Passed' }]), -1);
});

test('buildFailureEntry marca o passo reprovado e decodifica o titulo', () => {
    const e = buildFailureEntry({ tc, stepIndex: 1, stepResults: [{ outcome: 'Passed' }, {}], actual: ' erro 500 ', consoleText: 'x' });
    assert.equal(e.title, 'INT <API>');
    assert.equal(e.failedStepOrder, 2);
    assert.deepEqual(e.steps.map((s) => s.outcome), ['Passed', 'Failed']);
    assert.equal(e.actual, 'erro 500');
});

test('buildTechnicalDetails junta so o que existe', () => {
    assert.equal(buildTechnicalDetails({}), '');
    const t = buildTechnicalDetails({ technical: 'dica', failures: [{ testCaseId: 1, title: 'A' }], environment: 'Chrome' });
    assert.match(t, /dica/);
    assert.match(t, /- CT #1: A/);
    assert.match(t, /Ambiente:\nChrome/);
});

test('parseReproSteps remove numeracao e linhas vazias; ida e volta', () => {
    assert.deepEqual(parseReproSteps('1. a\n\n2) b\n c '), ['a', 'b', 'c']);
    assert.equal(reproStepsToText(['a', 'b']), '1. a\n2. b');
});

test('buildConsolidatedBugHtml escapa HTML', () => {
    const html = buildConsolidatedBugHtml({ found: '<script>', expected: 'ok', reproSteps: ['x'], technical: 'a<b', severityLabel: '2 - Alta' });
    assert.ok(!html.includes('<script>'));
    assert.match(html, /<li>x<\/li>/);
    assert.match(html, /Severidade/);
});

import { buildDefaultFields } from '../../src/domain/failureReport.js';

test('buildDefaultFields: um CT, sem prefixo; passos ate o que falhou', () => {
    const e = buildFailureEntry({ tc, stepIndex: 1, stepResults: [{ outcome: 'Passed' }, {}], actual: 'erro 500' });
    const d = buildDefaultFields([e]);
    assert.equal(d.found, 'erro 500');
    assert.equal(d.expected, 'salvo');
    assert.deepEqual(d.reproSteps, ['Abrir', 'Salvar']);
});

test('buildDefaultFields: varios CTs ganham prefixo CT #id', () => {
    const a = buildFailureEntry({ tc, stepIndex: 0, actual: 'x' });
    const b = buildFailureEntry({ tc: { ...tc, id: 2 }, stepIndex: 1, actual: 'y' });
    const d = buildDefaultFields([a, b]);
    assert.equal(d.found, 'CT #19835: x\nCT #2: y');
    assert.deepEqual(d.reproSteps, ['CT #19835: Abrir', 'CT #2: Abrir', 'CT #2: Salvar']);
});
