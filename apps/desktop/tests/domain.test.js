import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDailyText } from '../src/shared/daily.js';
import { chunk, mergeBatch, totals } from '../src/shared/estimates.js';
import { firstName, greetingFor } from '../src/shared/greeting.js';
import { removeNote, upsertNote, visibleNotes } from '../src/shared/notes.js';
import { fillPrompt, promptVariables } from '../src/shared/prompts.js';
import { bucketOf, countByBucket, percent } from '../src/shared/workflowStates.js';

test('bucketOf classifica estados em PT e EN', () => {
    assert.equal(bucketOf('Done'), 'done');
    assert.equal(bucketOf('Em correção'), 'fixing');
    assert.equal(bucketOf('Bloqueado'), 'blocked');
    assert.equal(bucketOf('Active'), 'doing');
    assert.equal(bucketOf('New'), 'todo');
    assert.equal(bucketOf(''), 'todo');
    assert.equal(bucketOf('Estado estranho'), 'doing');
});

test('countByBucket e percent', () => {
    assert.deepEqual(countByBucket([{ state: 'Done' }, { state: 'New' }, { state: 'Done' }]), { todo: 1, doing: 0, fixing: 0, blocked: 0, done: 2 });
    assert.equal(percent(1, 3), 33);
    assert.equal(percent(5, 0), 0);
});

test('saudacao e primeiro nome', () => {
    assert.equal(greetingFor(new Date(2026, 0, 1, 9)), 'Bom dia');
    assert.equal(greetingFor(new Date(2026, 0, 1, 20)), 'Boa noite');
    assert.equal(firstName('Silva, Ana Maria'), 'Ana');
    assert.equal(firstName('Ana Silva'), 'Ana');
    assert.equal(firstName(''), '');
});

test('buildDailyText separa ontem, hoje e impedimentos', () => {
    const text = buildDailyText([{ id: 1, title: 'A', state: 'Done' }, { id: 2, title: 'B', state: 'Active' }, { id: 3, title: 'C', state: 'Blocked' }], { blockers: 'Ambiente fora' });
    assert.match(text, /Ontem\n• #1 A/);
    assert.match(text, /Hoje\n• #2 B/);
    assert.match(text, /• #3 C\n• Ambiente fora/);
    assert.match(buildDailyText([]), /Sem entregas concluídas/);
});

test('prompts: variaveis e preenchimento mantem pendentes visiveis', () => {
    assert.deepEqual(promptVariables('{{a}} e {{ b }} e {{a}}'), ['a', 'b']);
    assert.equal(fillPrompt('x {{a}} y {{b}}', { a: ' 1 ' }), 'x 1 y {{b}}');
});

test('notas: upsert, fixadas primeiro, busca sem acento e remocao', () => {
    let notes = upsertNote([], { id: 'a', title: 'Reunião', body: 'x', pinned: false }, 1);
    notes = upsertNote(notes, { id: 'b', title: 'Outra', body: 'y', pinned: true }, 2);
    assert.deepEqual(visibleNotes(notes).map((n) => n.id), ['b', 'a']);
    assert.deepEqual(visibleNotes(notes, 'reuniao').map((n) => n.id), ['a']);
    assert.deepEqual(removeNote(notes, 'a').map((n) => n.id), ['b']);
});

test('estimativas: lotes, merge com erro e totais', () => {
    assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
    const cards = [{ id: 1 }, { id: 2 }];
    const merged = mergeBatch({}, cards, [{ id: 1, storyPoints: 3, testEffortHours: 2.5 }]);
    assert.equal(merged[2].error.length > 0, true);
    assert.deepEqual(totals(cards, merged), { suggested: 1, failed: 1, points: 3, testHours: 2.5 });
});
