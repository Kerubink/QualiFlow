import test from 'node:test';
import assert from 'node:assert/strict';
import {
    chunkCards, confidenceLabel, formatHours, mergeBatchResult, summarizeEstimates, suggestionsToText
} from '../../src/domain/sprintEstimate.js';

test('chunkCards divide em lotes e tolera entrada invalida', () => {
    assert.deepEqual(chunkCards([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
    assert.deepEqual(chunkCards(null), []);
});

test('formatHours e confidenceLabel', () => {
    assert.equal(formatHours(4), '4 h');
    assert.equal(formatHours(1.5), '1,5 h');
    assert.equal(formatHours(null), '—');
    assert.equal(confidenceLabel('high'), 'Confiança alta');
    assert.equal(confidenceLabel('x'), 'Confiança baixa');
});

test('mergeBatchResult marca como erro o card que a IA nao devolveu', () => {
    const out = mergeBatchResult({}, [{ id: 1 }, { id: 2 }], [{ id: 1, storyPoints: 3 }]);
    assert.equal(out[1].storyPoints, 3);
    assert.match(out[2].error, /não devolveu/);
    const falha = mergeBatchResult({}, [{ id: 3 }], undefined, 'timeout');
    assert.equal(falha[3].error, 'timeout');
});

test('summarizeEstimates soma so o que foi sugerido e conta falhas e baixa confianca', () => {
    const cards = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    const sug = {
        1: { storyPoints: 5, testEffortHours: 2.5, estimatedTestCases: 6, confidence: 'high' },
        2: { storyPoints: 3, testEffortHours: 1, estimatedTestCases: 2, confidence: 'low' },
        3: { error: 'x' }
    };
    assert.deepEqual(summarizeEstimates(cards, sug), {
        cards: 4, suggested: 2, failed: 1, points: 8, testHours: 3.5, testCases: 8, lowConfidence: 1
    });
});

test('suggestionsToText lista so os cards com sugestao', () => {
    const text = suggestionsToText(
        [{ id: 1, title: 'A' }, { id: 2, title: 'B' }],
        { 1: { storyPoints: 5, testEffortHours: 2, estimatedTestCases: 4 }, 2: { error: 'x' } }
    );
    assert.equal(text, '#1 A — 5 pts (2 h de teste, ~4 CTs)');
});
