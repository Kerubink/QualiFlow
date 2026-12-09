import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readZipEntries, safeZipPath } from '../../src/domain/zipReader.js';
import { MAX_CONTENT } from '../../src/domain/agentSkills.js';
import { buildSkillsFromFiles } from '../../src/domain/skillPackage.js';

/** ZIP minimo: method 8 (deflate) ou 0 (guardado). */
function makeZip(files, { method = 8 } = {}) {
    const parts = []; const central = []; let offset = 0;
    for (const [name, text] of Object.entries(files)) {
        const nameBuf = Buffer.from(name); const raw = Buffer.from(text);
        const data = method === 8 ? deflateRawSync(raw) : raw;
        const crc = 0; // o leitor nao confere CRC
        const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
        local.writeUInt16LE(method, 8); local.writeUInt32LE(crc >>> 0, 14); local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
        parts.push(local, nameBuf, data);
        const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6);
        c.writeUInt16LE(method, 10); c.writeUInt32LE(crc >>> 0, 16); c.writeUInt32LE(data.length, 20);
        c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(offset, 42);
        central.push(c, nameBuf);
        offset += 30 + nameBuf.length + data.length;
    }
    const cdSize = central.reduce((n, b) => n + b.length, 0);
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
    end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([...parts, ...central, end]));
}

test('safeZipPath recusa caminhos perigosos', () => {
    assert.equal(safeZipPath('../x.md'), null);
    assert.equal(safeZipPath('/etc/passwd'), null);
    assert.equal(safeZipPath('a\\b.md'), 'a/b.md');
});

test('readZipEntries lista arquivos e devolve os bytes', () => {
    const entries = readZipEntries(makeZip({ 'crm/SKILL.md': 'oi', 'crm/rotas.md': 'rotas' }, { method: 0 }));
    assert.deepEqual(entries.map((e) => e.path), ['crm/SKILL.md', 'crm/rotas.md']);
    assert.equal(new TextDecoder().decode(entries[0].data), 'oi');
    const deflated = readZipEntries(makeZip({ 'a.md': 'conteudo' }));
    assert.equal(deflated[0].method, 8);
});

test('readZipEntries rejeita arquivo que nao e ZIP', () => {
    assert.throws(() => readZipEntries(new Uint8Array(40)), /ZIP válido/);
});

test('buildSkillsFromFiles junta referencias na skill da pasta', () => {
    const { skills, warnings } = buildSkillsFromFiles([
        { path: 'crm/SKILL.md', text: '---\nname: crm\ndescription: Sistema CRM\n---\n\nRegras gerais' },
        { path: 'crm/rotas.md', text: '/contratos/novo' },
        { path: 'crm/img.png', text: 'ignorado' }
    ], 'pacote');
    assert.equal(skills.length, 1);
    assert.equal(skills[0].name, 'crm');
    assert.match(skills[0].content, /Regras gerais[\s\S]*Referência: rotas\.md[\s\S]*\/contratos\/novo/);
    assert.equal(warnings.length, 0);
});

test('buildSkillsFromFiles cria varias skills e usa nome da pasta/descricao padrao', () => {
    const { skills, warnings } = buildSkillsFromFiles([
        { path: 'a/SKILL.md', text: 'texto A' },
        { path: 'b/SKILL.md', text: '---\nname: bee\ndescription: B\n---\ntexto B' }
    ], 'pacote');
    assert.deepEqual(skills.map((s) => s.name), ['a', 'bee']);
    assert.ok(warnings.some((w) => w.includes('"a"')));
});

test('buildSkillsFromFiles sem SKILL.md usa cada .md e corta o excesso', () => {
    const { skills, warnings } = buildSkillsFromFiles([{ path: 'Minhas Rotas.md', text: 'x'.repeat(MAX_CONTENT + 1000) }], 'pacote');
    assert.equal(skills[0].name, 'minhas-rotas');
    assert.equal(skills[0].content.length, MAX_CONTENT);
    assert.ok(warnings.some((w) => w.includes('cortado')));
});
