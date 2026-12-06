import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBackendUrl, normalizeBackendUrl } from '../../src/domain/backendUrl.js';
import { DEFAULT_BACKEND_URL } from '../../src/domain/constants.js';

test('parseBackendUrl: vazio retorna a URL padrao', () => {
    assert.deepEqual(parseBackendUrl('   '), { ok: true, url: DEFAULT_BACKEND_URL });
    assert.deepEqual(parseBackendUrl(undefined), { ok: true, url: DEFAULT_BACKEND_URL });
});

test('parseBackendUrl: remove barras finais e preserva o caminho', () => {
    assert.equal(parseBackendUrl('http://localhost:3000///').url, 'http://localhost:3000');
    assert.equal(parseBackendUrl('https://api.exemplo.com/v1/').url, 'https://api.exemplo.com/v1');
});

test('parseBackendUrl: descarta query, hash e credenciais embutidas', () => {
    const { url } = parseBackendUrl('https://user:senha@api.exemplo.com/x?a=1#h');
    assert.equal(url, 'https://api.exemplo.com/x');
});

test('parseBackendUrl: rejeita texto sem protocolo e protocolos nao HTTP', () => {
    assert.equal(parseBackendUrl('localhost:3000').ok, false);
    assert.equal(parseBackendUrl('ftp://servidor.com').ok, false);
    assert.equal(parseBackendUrl('javascript:alert(1)').ok, false);
});

test('normalizeBackendUrl: URL invalida ou nao HTTP cai na padrao', () => {
    assert.equal(normalizeBackendUrl('lixo'), DEFAULT_BACKEND_URL);
    assert.equal(normalizeBackendUrl('ftp://servidor.com'), DEFAULT_BACKEND_URL);
    assert.equal(normalizeBackendUrl(''), DEFAULT_BACKEND_URL);
});

test('normalizeBackendUrl: URL valida e normalizada como em parseBackendUrl', () => {
    assert.equal(normalizeBackendUrl(' http://localhost:3000/ '), 'http://localhost:3000');
});
