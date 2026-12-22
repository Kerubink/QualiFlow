import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    HUB_DEFAULT_URL, actionableCommands, buildCardPayload, buildFailuresPayload, fromHubSettings, isOpenableUrl, normalizeHubUrl, parsePairCode, toHubSettings
} from '../../src/domain/hubBridge.js';

test('normalizeHubUrl: so loopback http (o token nunca vai a outro host)', () => {
    assert.equal(normalizeHubUrl(''), HUB_DEFAULT_URL);
    assert.equal(normalizeHubUrl('http://localhost:48000/x'), 'http://localhost:48000');
    assert.equal(normalizeHubUrl('http://127.0.0.1'), 'http://127.0.0.1:47615');
    assert.equal(normalizeHubUrl('http://evil.com:47615'), HUB_DEFAULT_URL);
    assert.equal(normalizeHubUrl('https://127.0.0.1:47615'), HUB_DEFAULT_URL);
    assert.equal(normalizeHubUrl('http://127.0.0.1.evil.com:47615'), HUB_DEFAULT_URL);
    assert.equal(normalizeHubUrl('lixo'), HUB_DEFAULT_URL);
});

test('parsePairCode aceita 8 digitos com separadores', () => {
    assert.equal(parsePairCode('1234 5678'), '12345678');
    assert.equal(parsePairCode('1234-5678'), '12345678');
    assert.equal(parsePairCode('1234567'), null);
    assert.equal(parsePairCode('abcdefgh'), null);
    assert.equal(parsePairCode(null), null);
});

test('isOpenableUrl e actionableCommands: so https em hosts de board', () => {
    assert.equal(isOpenableUrl('https://dev.azure.com/o/p/_workitems/edit/1'), true);
    assert.equal(isOpenableUrl('https://x.visualstudio.com/p'), true);
    assert.equal(isOpenableUrl('http://dev.azure.com/o'), false);
    assert.equal(isOpenableUrl('https://dev.azure.com.evil.io/o'), false);
    assert.equal(isOpenableUrl('chrome://settings'), false);
    const cmds = [{ type: 'open-url', url: 'https://dev.azure.com/o' }, { type: 'open-url', url: 'https://evil.com' }, { type: 'run-js', url: 'https://dev.azure.com/o' }, null];
    assert.deepEqual(actionableCommands(cmds).map((c) => c.url), ['https://dev.azure.com/o']);
    assert.deepEqual(actionableCommands(undefined), []);
});

test('payloads: card limitado e falhas obrigatorias', () => {
    const p = buildCardPayload({ id: 7, title: 'T'.repeat(999), existing_tests: [{ id: 1, title: 'a', xmlStepsRaw: 'x' }], segredo: 'nao vai' }, 'jira');
    assert.equal(p.card.title.length, 300); assert.equal(p.card.provider, 'jira'); assert.deepEqual(p.card.existing_tests, [{ id: '1', title: 'a' }]);
    assert.equal('segredo' in p.card, false);
    assert.throws(() => buildCardPayload(null), /Abra um card/);
    assert.throws(() => buildFailuresPayload({ id: 1 }, []), /Nenhuma falha/);
    assert.equal(buildFailuresPayload({ id: 1, title: 'x' }, [{ id: 9 }]).failures.length, 1);
});

test('sincronizacao: mapeia configuracoes e leva chaves/login (nunca o token do Hub)', () => {
    const ext = { copilotBackendUrl: 'http://localhost:3000', selectedAi: 'groq', geminiKey: 'SEGREDO', azureSessionToken: 'T', azurePat: 'P', hubToken: 'H', azureOrg: 'https://dev.azure.com/o' };
    assert.deepEqual(toHubSettings(ext), { backendUrl: 'http://localhost:3000', selectedAi: 'groq', azureOrg: 'https://dev.azure.com/o', geminiKey: 'SEGREDO', azureSessionToken: 'T', azurePat: 'P' });
    assert.equal('hubToken' in toHubSettings(ext), false);
    assert.equal('copilotToken' in toHubSettings({ copilotToken: 'x' }), false);
    assert.deepEqual(fromHubSettings({ backendUrl: 'https://api.x.com', selectedAi: 'copilot', geminiKey: 'k', azureProject: 'P' }), { copilotBackendUrl: 'https://api.x.com', selectedAi: 'copilot', azureProject: 'P' });
    assert.deepEqual(fromHubSettings({ backendUrl: 'javascript:1', selectedAi: 'evil' }), {});
});
