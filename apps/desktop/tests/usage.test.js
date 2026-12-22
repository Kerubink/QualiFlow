import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventsFromMeasured, sanitizeQuota, payloadChars, estimateTokens, makeEvent, sanitizeIncoming, mergeEvents, parseMultipliers, summarize, generationRequests, MAX_EVENTS } from '../src/shared/usage.js';

const NOW = new Date(2026, 11, 15, 12, 0, 0).getTime();

test('payloadChars ignora segredos e troca imagens por tamanho fixo', () => {
    const chars = payloadChars({ cardData: { title: 'abcd' }, aiSettings: { geminiKey: 'x'.repeat(500) }, images: ['data:image/png;base64,' + 'A'.repeat(100000)] });
    assert.ok(chars < 4100 && chars > 4000);
    assert.equal(estimateTokens(400), 100);
});

test('makeEvent soma o custo fixo do prompt por requisicao', () => {
    const e = makeEvent({ ts: NOW, provider: 'copilot', model: 'm', kind: 'generate', inputChars: 400, outputChars: 800, requests: 3 });
    assert.equal(e.inTok, 100 + 3 * 3500);
    assert.equal(e.outTok, 200);
    assert.equal(makeEvent({ kind: 'xx', provider: 'foo' }).kind, 'other');
});

test('sanitizeIncoming limita, descarta lixo e marca origem', () => {
    const good = { id: 'a', ts: NOW, provider: 'gemini', model: 'g', kind: 'chat', requests: 1, inTok: 10, outTok: 5 };
    const out = sanitizeIncoming([good, null, { ...good, ts: 1 }, { ...good, id: 'b', provider: 'evil', inTok: -5, source: 'hub' }, 'x'], NOW);
    assert.equal(out.length, 2);
    assert.equal(out[0].id, 'ext-a');
    assert.equal(out[1].provider, 'copilot');
    assert.equal(out[1].inTok, 0);
    assert.ok(out.every((e) => e.source === 'extension'));
    assert.equal(sanitizeIncoming(Array(500).fill(good), NOW).length, 100);
});

test('mergeEvents nao duplica e limita o historico', () => {
    const a = [{ id: '1', ts: 1 }, { id: '2', ts: 2 }];
    assert.equal(mergeEvents(a, [{ id: '2', ts: 2 }, { id: '3', ts: 3 }]).length, 3);
    const many = Array.from({ length: MAX_EVENTS + 10 }, (_, i) => ({ id: String(i), ts: i }));
    assert.equal(mergeEvents([], many).length, MAX_EVENTS);
});

test('parseMultipliers aceita virgula e ignora linhas invalidas', () => {
    assert.deepEqual(parseMultipliers('Claude-Sonnet-4.5 = 1\ngpt-4.1=0\nlixo\nx=1,5'), { 'claude-sonnet-4.5': 1, 'gpt-4.1': 0, x: 1.5 });
});

test('summarize: mes, premium com multiplicador, custo e alerta', () => {
    const ev = (o) => makeEvent({ ts: NOW - 3600e3, provider: 'copilot', model: 'opus', kind: 'chat', inputChars: 0, outputChars: 0, ...o });
    const events = [ev({ requests: 100 }), ev({ requests: 100 }), makeEvent({ ts: new Date(2026, 10, 1).getTime(), provider: 'copilot', kind: 'chat', requests: 999 })];
    const s = summarize(events, { usageCopilotLimit: 300, usageMultipliers: 'opus=1.5' }, NOW);
    assert.equal(s.month.requests, 200);
    assert.equal(s.month.premium, 300);
    assert.ok(Math.abs(s.month.cost - 300 * 0.04) < 1e-9);
    assert.equal(s.alerts[0].level, 'danger');
    assert.equal(s.days.length, 14);
    assert.ok(s.projection.premium > 300);
});

test('summarize: alerta de aviso a 80% e preco por milhao para gemini', () => {
    const e = makeEvent({ ts: NOW, provider: 'gemini', kind: 'chat', inputChars: 4e6, outputChars: 0, requests: 0 });
    const s = summarize([e], { usageGeminiIn: 2, usageTokenLimit: 1.2e6 }, NOW);
    assert.equal(s.month.inTok, 1e6);
    assert.ok(Math.abs(s.month.cost - 2) < 1e-9);
    assert.equal(s.alerts[0].id, 'tokens');
    assert.equal(s.alerts[0].level, 'warn');
});

test('generationRequests conta decomposicao mais lotes', () => {
    assert.equal(generationRequests(4), 5);
    assert.equal(generationRequests(undefined), 2);
});

test('eventsFromMeasured gera um evento real por modelo, sem custo fixo de prompt', () => {
    const usage = { measured: true, models: [{ provider: 'copilot', model: 'claude', requests: 2, inputTokens: 1000, outputTokens: 200, nanoAiu: 5e6 }, { provider: 'gemini', model: 'g', requests: 1, inputTokens: 10, outputTokens: 1 }] };
    const events = eventsFromMeasured(usage, { kind: 'generate', ts: NOW });
    assert.equal(events.length, 2);
    assert.equal(events[0].inTok, 1000);
    assert.equal(events[0].measured, true);
    assert.equal(events[0].nanoAiu, 5e6);
    assert.deepEqual(eventsFromMeasured({ measured: false }, { kind: 'chat' }), []);
    assert.deepEqual(eventsFromMeasured(null, { kind: 'chat' }), []);
});

test('summarize separa requisicoes medidas e soma AIU', () => {
    const real = eventsFromMeasured({ measured: true, models: [{ provider: 'copilot', model: 'm', requests: 3, inputTokens: 100, outputTokens: 10, nanoAiu: 2e9 }] }, { kind: 'chat', ts: NOW });
    const est = [makeEvent({ ts: NOW, provider: 'copilot', kind: 'chat', requests: 1 })];
    const s = summarize([...real, ...est], {}, NOW);
    assert.equal(s.month.measuredRequests, 3);
    assert.equal(s.month.requests, 4);
    assert.equal(s.month.nanoAiu, 2e9);
});

test('cota real do Copilot tem prioridade nos alertas', () => {
    const quota = sanitizeQuota({ name: 'premium_interactions', entitlement: 300, used: 290, remainingPercentage: 3.3, resetDate: '2026-12-31T00:00:00Z', lixo: 'x' }, NOW);
    assert.equal(quota.used, 290);
    assert.equal('lixo' in quota, false);
    const s = summarize([], { usageCopilotLimit: 1000 }, NOW, quota);
    assert.equal(s.alerts[0].level, 'warn');
    assert.match(s.alerts[0].text, /cota real/);
    assert.equal(sanitizeQuota({ name: 'x' }, NOW), null);
    assert.equal(sanitizeQuota({ entitlement: 5, used: 6, unlimited: true }, NOW).unlimited, true);
});

test('sanitizeIncoming aceita campos reais e ignora cota invalida', () => {
    const e = { id: 'z', ts: NOW, provider: 'copilot', model: 'm', kind: 'chat', requests: 1, inTok: 5, outTok: 1, measured: true, nanoAiu: 7, quota: { used: 4, entitlement: 300 } };
    const [ok, bad] = sanitizeIncoming([e, { ...e, id: 'y', quota: 'x', nanoAiu: -3, measured: 'sim' }], NOW);
    assert.equal(ok.measured, true);
    assert.equal(ok.quota.used, 4);
    assert.equal(bad.quota, null);
    assert.equal(bad.nanoAiu, 0);
    assert.equal(bad.measured, false);
});
