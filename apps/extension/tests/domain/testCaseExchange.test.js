import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, exportFileName, extractJson, mergeImported, normalizeImportedCase, parseTestCases, templateExport } from '../../src/domain/testCaseExchange.js';

const CASE = { id: 'CT01', title: 'FUNC - Login - ok', steps: [{ action: 'DADO tela', expected: 'ok' }, { action: 'QUANDO envio @user', expected: 'logado', needs_evidence: true }], parameters: { '@user': 'a@b.c' }, acceptance_refs: ['CA1'] };

test('exporta e reimporta sem perder nada (ida e volta)', () => {
	const exported = buildExport({ id: 77, title: 'Card', type: 'PBI', url: 'u' }, [{ ...CASE, bdd_description: 'DADO tela', tags: ['Regressao'], id_original: 9 }], new Date('2026-12-18T10:00:00Z'));
	assert.equal(exported.format, 'qualiflow.testcases');
	assert.equal(exported.exportedAt, '2026-12-18T10:00:00.000Z');
	const back = parseTestCases(JSON.stringify(exported));
	assert.ok(back.ok);
	assert.deepEqual(back.workItem, { id: 77, title: 'Card' });
	assert.deepEqual(back.testCases[0].steps[1], { action: 'QUANDO envio @user', expected: 'logado', needs_evidence: true });
	assert.equal(back.testCases[0].id_original, 9);
	assert.deepEqual(back.testCases[0].tags, ['Regressao']);
	assert.deepEqual(back.testCases[0].parameters, { '@user': 'a@b.c' });
});

test('aceita lista pura, {test_cases}, {testCases} e um caso unico', () => {
	for (const input of [[CASE], { test_cases: [CASE] }, { testCases: [CASE] }, CASE]) {
		const result = parseTestCases(JSON.stringify(input));
		assert.ok(result.ok, JSON.stringify(input).slice(0, 30));
		assert.equal(result.testCases.length, 1);
	}
});

test('tolera cerca markdown e texto ao redor (resposta de IA colada)', () => {
	const pasted = 'Aqui esta:\n```json\n' + JSON.stringify({ testCases: [CASE] }) + '\n```\nQualquer ajuste me avise.';
	assert.equal(parseTestCases(pasted).testCases.length, 1);
	assert.equal(extractJson('lixo {"a":1} lixo').a, 1);
	assert.equal(extractJson('nada aqui'), undefined);
});

test('passos em texto "acao || esperado", apelidos em portugues e BDD derivado dos passos', () => {
	const { testCase } = normalizeImportedCase({ titulo: 'Pagar', passos: ['DADO carrinho cheio || ok', 'QUANDO pago [EV] || aprovado'] }, 0);
	assert.equal(testCase.title, 'Pagar');
	assert.deepEqual(testCase.steps[1], { action: 'QUANDO pago', expected: 'aprovado', needs_evidence: true });
	assert.equal(testCase.bdd_description, 'DADO carrinho cheio\nQUANDO pago');
});

test('parametros @campo sem valor ganham o padrao e nomes sem @ sao corrigidos', () => {
	const { testCase } = normalizeImportedCase({ title: 'x', steps: [{ action: 'QUANDO uso @cpf', expected: '' }], parameters: { nome: 'Ana' } }, 0);
	assert.equal(testCase.parameters['@nome'], 'Ana');
	assert.equal(testCase.parameters['@cpf'], '###');
});

test('erros claros: vazio, JSON invalido, formato/versao, sem lista, vazio e caso invalido', () => {
	assert.match(parseTestCases('  ').errors[0], /Nada para importar/);
	assert.match(parseTestCases('{oi').errors[0], /JSON/);
	assert.match(parseTestCases('{"format":"postman","testCases":[]}').errors[0], /nao e suportado/);
	assert.match(parseTestCases('{"format":"qualiflow.testcases","version":9,"testCases":[]}').errors[0], /mais nova/);
	assert.match(parseTestCases('{"foo":1}').errors[0], /lista de casos/);
	assert.match(parseTestCases('[]').errors[0], /vazia/);
	const mixed = parseTestCases(JSON.stringify([CASE, 5, {}]));
	assert.ok(mixed.ok && mixed.testCases.length === 1 && mixed.errors.length === 2);
});

test('avisa passo sem QUANDO, caso sem passos e ids repetidos sao renomeados', () => {
	const result = parseTestCases(JSON.stringify([
		{ id: 'A', title: 't', steps: [{ action: 'DADO x', expected: '' }, { action: 'ENTAO y', expected: '' }] },
		{ id: 'A', title: 'sem passos' }
	]));
	assert.deepEqual(result.testCases.map((t) => t.id), ['A', 'A-2']);
	assert.ok(result.warnings.some((w) => /QUANDO/.test(w)) && result.warnings.some((w) => /sem passos/.test(w)) && result.warnings.some((w) => /repetido/.test(w)));
});

test('limite de casos por importacao', () => {
	assert.match(parseTestCases(JSON.stringify(Array.from({ length: 201 }, () => CASE))).errors[0], /limite/);
});

test('mergeImported: substituir troca tudo; adicionar nao colide ids', () => {
	const current = [{ id: 'CT01', title: 'a' }];
	const imported = [{ id: 'CT01', title: 'b' }, { id: 'CT02', title: 'c' }];
	assert.deepEqual(mergeImported(current, imported, 'replace').map((t) => t.id), ['CT01', 'CT02']);
	assert.deepEqual(mergeImported(current, imported, 'append').map((t) => t.id), ['CT01', 'CT01-2', 'CT02']);
});

test('nome do arquivo e modelo de exemplo importavel', () => {
	assert.equal(exportFileName({ id: 55 }, new Date('2026-12-18T10:00:00Z')), 'qualiflow-cts-card-55-2026-12-18.json');
	assert.equal(exportFileName(null, new Date('2026-12-18T10:00:00Z')), 'qualiflow-cts-2026-12-18.json');
	const template = parseTestCases(JSON.stringify(templateExport()));
	assert.ok(template.ok && template.warnings.length === 0);
});

test('modelo traz regras e, com card, o contexto; continua importavel sem avisos', async () => {
	const { buildTemplate, templateFileName, TEMPLATE_INSTRUCTIONS } = await import('../../src/domain/testCaseExchange.js');
	const bare = buildTemplate();
	assert.equal(bare.card, undefined);
	assert.ok(bare.instructions.length === TEMPLATE_INSTRUCTIONS.length && bare.instructions.some((line) => line.includes('QUANDO')));
	assert.equal(templateFileName(), 'qualiflow-modelo-cts.json');

	const long = 'x'.repeat(9000);
	const withCard = buildTemplate({ id: 22612, title: 'NF - Competencia', description: long, acceptance_criteria: 'Deve ter o campo' });
	assert.equal(withCard.card.id, 22612);
	assert.ok(withCard.card.description.length < 6100);
	assert.equal(templateFileName({ id: 22612 }), 'qualiflow-modelo-cts-card-22612.json');

	const parsed = parseTestCases(JSON.stringify(withCard));
	assert.ok(parsed.ok && parsed.warnings.length === 0 && parsed.testCases.length === 2);
	for (const testCase of parsed.testCases) {
		assert.equal(testCase.steps.filter((step) => /^QUANDO/.test(step.action)).length, 1);
		assert.ok(testCase.steps.length >= 6 && testCase.steps.length <= 10);
	}
});
