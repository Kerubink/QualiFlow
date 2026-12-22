import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as b from '../src/shared/bridge.js';

test('host e origin: so loopback e extensao', () => {
    assert.equal(b.isAllowedHost('127.0.0.1:47615', 47615), true);
    assert.equal(b.isAllowedHost('evil.com:47615', 47615), false);
    assert.equal(b.isAllowedHost('127.0.0.1.evil.com:47615', 47615), false);
    assert.equal(b.isAllowedOrigin('chrome-extension://abcdefghijklmnop'), true);
    assert.equal(b.isAllowedOrigin(undefined), true);
    assert.equal(b.isAllowedOrigin('https://dev.azure.com'), false);
    assert.equal(b.isAllowedOrigin('http://localhost:3000'), false);
});

test('token: hash, comparacao e header Bearer', () => {
    const t = b.newToken();
    assert.ok(t.length >= 40);
    assert.equal(b.tokenMatches(t, [b.hashToken('outro'), b.hashToken(t)]), true);
    assert.equal(b.tokenMatches(t, [b.hashToken('outro')]), false);
    assert.equal(b.tokenMatches(t, []), false);
    assert.equal(b.bearerOf(`Bearer ${t}`), t);
    assert.equal(b.bearerOf('Bearer curto'), '');
    assert.equal(b.bearerOf(undefined), '');
});

test('pareamento: sucesso, expiracao, erro e bloqueio', () => {
    const p = b.createPairing(1000, () => 42);
    assert.equal(p.code, '00000042');
    assert.deepEqual(b.consumePairing(p, '00000042', 2000), { ok: true, pairing: null });
    assert.equal(b.consumePairing(p, '00000042', 1000 + b.PAIR_TTL_MS + 1).reason, 'expired');
    assert.equal(b.consumePairing(null, '1', 1).reason, 'no_pairing');
    let cur = p; let res;
    for (let i = 0; i < b.MAX_FAILED_PAIRS; i += 1) { res = b.consumePairing(cur, '99999999', 2000); cur = res.pairing; }
    assert.equal(res.reason, 'locked');
    assert.equal(b.consumePairing(cur, '00000042', 2001).reason, 'locked'); // ate o codigo certo e recusado durante o bloqueio
    assert.equal(b.consumePairing(cur, '00000042', 2000 + b.LOCKOUT_MS + 1).ok, true);
});

test('URLs abriveis: so https em hosts de board', () => {
    assert.equal(b.isOpenableUrl('https://dev.azure.com/o/p/_workitems/edit/1'), true);
    assert.equal(b.isOpenableUrl('https://empresa.atlassian.net/browse/A-1'), true);
    assert.equal(b.isOpenableUrl('http://dev.azure.com/x'), false);
    assert.equal(b.isOpenableUrl('https://dev.azure.com.evil.com/x'), false);
    assert.equal(b.isOpenableUrl('javascript:alert(1)'), false);
    assert.equal(b.isOpenableUrl('file:///etc/passwd'), false);
});

test('fila de comandos: ids, TTL e cursor', () => {
    let q = b.pushCommand([], { type: 'open-url', url: 'u1' }, 1000);
    q = b.pushCommand(q, { type: 'open-url', url: 'u2' }, 2000);
    assert.deepEqual(b.commandsAfter(q, 1, 3000), { commands: [{ type: 'open-url', url: 'u2', id: 2 }], last: 2 });
    assert.deepEqual(b.commandsAfter(q, 0, 2000 + b.COMMAND_TTL_MS + 1).commands, []);
    for (let i = 0; i < 80; i += 1) q = b.pushCommand(q, { type: 'x' }, 3000);
    assert.equal(q.length, b.MAX_COMMANDS);
});

test('inbox: card e falhas sao validados e limitados', () => {
    const item = b.normalizeInboxItem({ type: 'card', card: { id: 5, title: 'T'.repeat(999), url: 'https://evil.com/x', provider: 'jira', existing_tests: [{ id: 1, title: 'a' }] } }, 1);
    assert.equal(item.card.title.length, 300); assert.equal(item.card.url, ''); assert.equal(item.card.provider, 'jira'); assert.equal(item.card.existing_tests.length, 1);
    assert.throws(() => b.normalizeInboxItem({ type: 'card', card: {} }, 1), /sem id/);
    assert.throws(() => b.normalizeInboxItem({ type: 'x' }, 1), /desconhecido/);
    const f = b.normalizeInboxItem({ type: 'failures', workItem: { id: 1 }, failures: [{ testCaseId: 9, title: 'CT', steps: [{ action: 'a', expected: 'b' }] }] }, 1);
    assert.equal(f.failures[0].id, '9'); assert.equal(f.failures[0].steps[0].order, 1);
    assert.throws(() => b.normalizeInboxItem({ type: 'failures', failures: [] }, 1), /Nenhuma falha/);
    assert.equal(b.addInbox(Array(60).fill({}), item).length, b.MAX_INBOX);
});

test('sync: o Hub nunca devolve segredos; aceita da extensao so valores validos', () => {
    // Hub -> extensao: nada de segredos
    assert.deepEqual(b.pickSyncSettings({ backendUrl: 'http://x', geminiKey: 'SEGREDO', azureSessionToken: 'T', azurePat: 'P' }), { backendUrl: 'http://x' });
    // extensao -> Hub: valores invalidos caem, vazios nao apagam nada
    assert.deepEqual(b.acceptSyncSettings({ backendUrl: 'javascript:1', selectedAi: 'evil', geminiKey: 'curta', azureOrg: ' https://dev.azure.com/o ' }), { azureOrg: 'https://dev.azure.com/o' });
    assert.deepEqual(b.acceptSyncSettings({ geminiKey: '', azureOrg: '  ' }), {});
    // aceita URL http(s), chaves de IA, PAT e sessoes
    const ok = b.acceptSyncSettings({ backendUrl: 'https://api.exemplo.com', selectedAi: 'groq', geminiKey: ' chave-gemini-fake ', groqKey: 'chave-groq-fake-1', azurePat: 'pat-fake-0123456789', azureSessionToken: 'sessao-azure-fake', copilotSessionToken: 'sessao-copilot-fake', jiraSessionToken: 'sessao-jira-fake' });
    assert.equal(ok.backendUrl, 'https://api.exemplo.com');
    assert.equal(ok.geminiKey, 'chave-gemini-fake');
    assert.deepEqual(Object.keys(ok).sort(), ['azurePat', 'azureSessionToken', 'backendUrl', 'copilotSessionToken', 'geminiKey', 'groqKey', 'jiraSessionToken', 'selectedAi']);
    // segredo com espaco/controle ou gigante e descartado; chaves desconhecidas nunca entram
    assert.deepEqual(b.acceptSyncSettings({ azurePat: 'tem espaco no meio', groqKey: 'x'.repeat(5000), bridgePort: '1', notifyEnabled: 'true' }), {});
});
