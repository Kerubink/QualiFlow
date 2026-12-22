import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aiKindForPath, buildMeasuredEvents, buildUsageEvent, payloadChars, requestsFor } from '../../src/domain/aiUsage.js';

test('aiKindForPath so reconhece chamadas de IA', () => {
    assert.equal(aiKindForPath('/api/scenarios/generate'), 'generate');
    assert.equal(aiKindForPath('/api/deploy/plan'), 'deploy');
    assert.equal(aiKindForPath('/api/gemini/models'), null);
    assert.equal(aiKindForPath('/auth/copilot/start'), null);
});

test('payloadChars ignora aiSettings (chaves) e conta imagem como tamanho fixo', () => {
    const chars = payloadChars({ cardData: 'abcd', aiSettings: { geminiKey: 'k'.repeat(900) }, images: ['data:image/png;base64,' + 'A'.repeat(50000)] });
    assert.ok(chars > 4000 && chars < 4100);
});

test('buildUsageEvent: provedor, modelo, requisicoes de lotes e falha', () => {
    const payload = { selectedAi: 'gemini', cardData: 'x'.repeat(400), aiSettings: { geminiModel: 'g-1', geminiKey: 'segredo' } };
    const e = buildUsageEvent({ path: '/api/scenarios/generate', payload, result: { a: 'y'.repeat(800) }, totalBatches: 3, now: 1000 });
    assert.equal(e.provider, 'gemini');
    assert.equal(e.model, 'g-1');
    assert.equal(e.requests, 4);
    assert.ok(e.inTok >= 4 * 3500);
    assert.ok(e.outTok > 150);
    assert.ok(!JSON.stringify(e).includes('segredo'));
    assert.equal(buildUsageEvent({ path: '/api/x', payload }), null);
    assert.equal(buildUsageEvent({ path: '/api/assistant/chat', payload, failed: true }).outTok, 0);
    assert.equal(buildUsageEvent({ path: '/api/assistant/chat', payload: { selectedAi: 'evil' } }).provider, 'copilot');
    assert.equal(requestsFor('chat'), 1);
});

test('buildMeasuredEvents usa o uso real do backend (tokens, AIU e cota) e ignora o que nao e medido', () => {
    const usage = { measured: true, models: [{ provider: 'copilot', model: 'claude', requests: 2, inputTokens: 1500, outputTokens: 90, nanoAiu: 4e6 }, { provider: 'x', model: 'm', requests: 1, inputTokens: -5, outputTokens: 1 }], copilotQuota: { used: 10, entitlement: 300 } };
    const events = buildMeasuredEvents({ path: '/api/scenarios/generate', usage, now: 5 });
    assert.equal(events.length, 2);
    assert.equal(events[0].inTok, 1500);
    assert.equal(events[0].measured, true);
    assert.equal(events[0].nanoAiu, 4e6);
    assert.equal(events[0].quota.used, 10);
    assert.equal(events[1].provider, 'copilot');
    assert.equal(events[1].inTok, 0);
    assert.equal('quota' in events[1], false);
    assert.deepEqual(buildMeasuredEvents({ path: '/api/gemini/models', usage }), []);
    assert.deepEqual(buildMeasuredEvents({ path: '/api/assistant/chat', usage: { measured: false } }), []);
    assert.deepEqual(buildMeasuredEvents({ path: '/api/assistant/chat' }), []);
});
