import test from 'node:test';
import assert from 'node:assert/strict';
import {
    MAX_CONTENT, MAX_SKILLS, STARTER_SKILLS, parseSkillMarkdown, removeSkill, selectEnabledSkills, setSkillEnabled,
    slugifySkillName, toSkillMarkdown, upsertSkill, validateSkill
} from '../../src/domain/agentSkills.js';

const ok = { name: 'minha-skill', description: 'Use quando X', content: 'Faça Y' };

test('slugifySkillName: remove acentos e simbolos', () => {
    assert.equal(slugifySkillName('Formulários & Validações!'), 'formularios-validacoes');
    assert.equal(slugifySkillName('  --A--  '), 'a');
    assert.equal(slugifySkillName(''), '');
});

test('validateSkill: nome, descricao e conteudo', () => {
    assert.deepEqual(validateSkill(ok), []);
    assert.ok(validateSkill({ ...ok, name: 'Maiuscula' }).length);
    assert.ok(validateSkill({ ...ok, name: 'a' }).length);
    assert.ok(validateSkill({ ...ok, description: '' }).length);
    assert.ok(validateSkill({ ...ok, content: 'x'.repeat(MAX_CONTENT + 1) }).length);
});

test('parseSkillMarkdown e toSkillMarkdown: ida e volta com frontmatter', () => {
    const md = toSkillMarkdown(ok);
    assert.deepEqual(parseSkillMarkdown(md), ok);
    assert.deepEqual(parseSkillMarkdown('so texto'), { name: '', description: '', content: 'so texto' });
});

test('upsertSkill: adiciona, substitui pelo nome, valida e respeita o maximo', () => {
    let list = upsertSkill([], ok);
    assert.equal(list.length, 1);
    assert.equal(list[0].enabled, true);
    list = upsertSkill(list, { ...ok, content: 'novo' });
    assert.equal(list.length, 1);
    assert.equal(list[0].content, 'novo');
    assert.throws(() => upsertSkill(list, { ...ok, name: 'Ruim' }), /Nome inválido/);
    let full = [];
    for (let i = 0; i < MAX_SKILLS; i++) full = upsertSkill(full, { ...ok, name: `skill-${i}` });
    assert.throws(() => upsertSkill(full, { ...ok, name: 'extra-x' }), /No máximo/);
});

test('removeSkill e setSkillEnabled', () => {
    const list = upsertSkill(upsertSkill([], ok), { ...ok, name: 'outra-skill' });
    assert.equal(removeSkill(list, 'outra-skill').length, 1);
    assert.equal(setSkillEnabled(list, 'minha-skill', false)[0].enabled, false);
});

test('selectEnabledSkills: so ativas e validas, no formato do backend, sem o campo enabled', () => {
    const list = [
        { ...ok, enabled: true },
        { ...ok, name: 'desligada', enabled: false },
        { name: 'Invalida', description: 'd', content: 'c', enabled: true }
    ];
    assert.deepEqual(selectEnabledSkills(list), [ok]);
    assert.deepEqual(selectEnabledSkills(undefined), []);
});

test('STARTER_SKILLS: todas validas', () => {
    STARTER_SKILLS.forEach((s) => assert.deepEqual(validateSkill(s), [], s.name));
});

test('selectEnabledSkills: com contexto, as mais relevantes vao primeiro e o envio e limitado', async () => {
    const { MAX_SKILLS_PER_REQUEST } = await import('../../src/domain/agentSkills.js');
    const mk = (name, description) => ({ name, description, content: 'x', enabled: true });
    const list = [mk('api-testing', 'Use para testar APIs REST'), mk('fluxos-ecos', 'Rotas e fluxos do sistema ECOS contrato'), mk('logs-ecos', 'Leitura de logs')];
    const out = selectEnabledSkills(list, 'Cadastro de contrato no ECOS');
    assert.equal(out[0].name, 'fluxos-ecos');
    const many = Array.from({ length: 25 }, (_, i) => mk(`skill-${i}`, 'descricao qualquer'));
    assert.equal(selectEnabledSkills(many).length, MAX_SKILLS_PER_REQUEST);
});

test('selectEnabledSkills: conteudo da skill (rotas, telas) tambem conta na relevancia', () => {
    const a = { name: 'skill-a', description: 'Guia geral', content: 'Abra a rota /contratos e a tela Alocacoes', enabled: true };
    const b = { name: 'skill-b', description: 'Guia geral', content: 'Nada a ver', enabled: true };
    assert.equal(selectEnabledSkills([b, a], 'Executar em Alocacoes dos contratos')[0].name, 'skill-a');
});

test('selectEnabledSkills: respeita o orcamento por passo e corta a skill que nao cabe inteira', () => {
    const big = (name, n) => ({ name, description: 'Guia do sistema', content: 'x'.repeat(n), enabled: true });
    const out = selectEnabledSkills([big('skill-um', 50000), big('skill-dois', 50000), big('skill-tres', 500)], 'sistema', { budget: 60000 });
    assert.equal(out[0].content.length, 50000);
    assert.ok(out[1].content.endsWith('[... skill cortada por tamanho ...]'));
    assert.ok(out[1].content.length <= 10000);
    assert.equal(out.length, 2); // a terceira ja nao tem orcamento minimo
    assert.equal(selectEnabledSkills([big('skill-um', 50000), big('skill-dois', 50000)]).length, 2); // sem orcamento: como antes
});
