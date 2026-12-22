// Troca de casos de teste por arquivo JSON (exportar / importar), no estilo de uma collection do Postman:
// um QA (ou uma IA) escreve o JSON, importa no gerador e edita ali antes de salvar. Puro: sem DOM nem chrome.*.
import { ensureScenarioParamsDefault } from './scenario.js';

export const EXCHANGE_FORMAT = 'qualiflow.testcases';
export const EXCHANGE_VERSION = 1;
export const MAX_IMPORT_CASES = 200;
export const MAX_IMPORT_CHARS = 2_000_000;

const KEYWORD_RE = /^\s*(dado|e|quando|entao|então|mas)\b/i;

function text(value) {
	return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function toStringList(value) {
	const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;]/) : [];
	return [...new Set(list.map(text).filter(Boolean))];
}

// Aceita passo como objeto {action, expected, needs_evidence}, texto "acao || esperado" ou apenas "acao".
export function normalizeStep(raw) {
	if (typeof raw === 'string') {
		const [action, expected] = raw.split('||');
		const evidence = /\[EV\]/i.test(action || '');
		return { action: text((action || '').replace(/\[EV\]/gi, '')), expected: text(expected), needs_evidence: evidence };
	}
	const step = raw && typeof raw === 'object' ? raw : {};
	return {
		action: text(step.action ?? step.step ?? step.acao ?? step.passo),
		expected: text(step.expected ?? step.expected_result ?? step.esperado ?? step.resultado),
		needs_evidence: step.needs_evidence === true || step.needsEvidence === true || step.evidencia === true
	};
}

function bddFromSteps(steps) {
	return steps.map((step) => step.action).filter(Boolean).join('\n');
}

// Normaliza um caso importado. Devolve { testCase, warnings } ou { error } se nao ha o minimo (titulo ou passos).
export function normalizeImportedCase(raw, index) {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: `Item ${index + 1}: nao e um objeto.` };
	const label = `CT ${index + 1}`;
	const warnings = [];

	const rawSteps = Array.isArray(raw.steps) ? raw.steps : Array.isArray(raw.passos) ? raw.passos : [];
	const steps = rawSteps.map(normalizeStep).filter((step) => step.action || step.expected);
	const title = text(raw.title ?? raw.titulo ?? raw.name ?? raw.nome);
	if (!title && !steps.length) return { error: `${label}: sem titulo e sem passos.` };
	if (!title) warnings.push(`${label}: sem titulo (usado "${label} sem titulo").`);
	if (!steps.length) warnings.push(`${label}: sem passos.`);
	else if (!steps.some((step) => /^\s*quando\b/i.test(step.action)) && steps.some((step) => KEYWORD_RE.test(step.action))) {
		warnings.push(`${label}: nenhum passo comeca com QUANDO.`);
	}

	const id = text(raw.id ?? raw.codigo) || `CT${String(index + 1).padStart(2, '0')}`;
	const testCase = {
		id,
		title: title || `${label} sem titulo`,
		bdd_description: text(raw.bdd_description ?? raw.bdd) || bddFromSteps(steps),
		steps,
		parameters: {},
		acceptance_refs: toStringList(raw.acceptance_refs ?? raw.criterios)
	};

	const parameters = raw.parameters ?? raw.parametros;
	if (parameters && typeof parameters === 'object' && !Array.isArray(parameters)) {
		for (const [name, value] of Object.entries(parameters)) {
			const key = text(name);
			if (key) testCase.parameters[key.startsWith('@') ? key : `@${key}`] = text(value);
		}
	}
	const tags = toStringList(raw.tags);
	if (tags.length) testCase.tags = tags;
	if (text(raw.assignedTo)) testCase.assignedTo = text(raw.assignedTo);
	const original = Number(raw.id_original);
	if (Number.isInteger(original) && original > 0) testCase.id_original = original;

	ensureScenarioParamsDefault(testCase);
	return { testCase, warnings };
}

// Extrai o JSON de um texto colado (tolera cerca ```json e texto antes/depois, comum em respostas de IA).
export function extractJson(rawText) {
	let source = String(rawText ?? '').trim().replace(/^\uFEFF/, '');
	const fenced = source.match(/```(?:json)?\s*([\s\S]*?)```/i);
	if (fenced) source = fenced[1].trim();
	try {
		return JSON.parse(source);
	} catch {
		const first = source.search(/[[{]/);
		const last = Math.max(source.lastIndexOf('}'), source.lastIndexOf(']'));
		if (first >= 0 && last > first) {
			try {
				return JSON.parse(source.slice(first, last + 1));
			} catch {
				/* cai no erro abaixo */
			}
		}
	}
	return undefined;
}

// Interpreta o arquivo/texto. Formatos aceitos: envelope do QualiFlow, `{ test_cases }` (resposta do backend),
// `{ testCases }`, lista de casos ou um unico caso.
export function parseTestCases(rawText) {
	const empty = { ok: false, testCases: [], workItem: null, warnings: [], errors: [] };
	if (!String(rawText ?? '').trim()) return { ...empty, errors: ['Nada para importar: cole o JSON ou escolha um arquivo.'] };
	if (String(rawText).length > MAX_IMPORT_CHARS) return { ...empty, errors: ['Arquivo grande demais para importar.'] };

	const data = extractJson(rawText);
	if (data === undefined) return { ...empty, errors: ['Nao consegui ler como JSON. Confira virgulas, aspas e chaves.'] };

	let list;
	let workItem = null;
	if (Array.isArray(data)) list = data;
	else if (data && typeof data === 'object') {
		if (data.format && data.format !== EXCHANGE_FORMAT) return { ...empty, errors: [`Formato "${data.format}" nao e suportado (esperado "${EXCHANGE_FORMAT}").`] };
		if (Number(data.version) > EXCHANGE_VERSION) return { ...empty, errors: [`Versao ${data.version} do arquivo e mais nova que a suportada (${EXCHANGE_VERSION}). Atualize a extensao.`] };
		list = data.testCases ?? data.test_cases ?? data.cases ?? (data.steps || data.title ? [data] : undefined);
		if (data.workItem && typeof data.workItem === 'object') workItem = { id: data.workItem.id ?? null, title: text(data.workItem.title) };
	}
	if (!Array.isArray(list)) return { ...empty, errors: ['Nao encontrei a lista de casos ("testCases") no JSON.'] };
	if (!list.length) return { ...empty, errors: ['A lista de casos esta vazia.'] };
	if (list.length > MAX_IMPORT_CASES) return { ...empty, errors: [`Casos demais (${list.length}); o limite e ${MAX_IMPORT_CASES} por importacao.`] };

	const testCases = [];
	const warnings = [];
	const errors = [];
	list.forEach((item, index) => {
		const result = normalizeImportedCase(item, index);
		if (result.error) errors.push(result.error);
		else {
			testCases.push(result.testCase);
			warnings.push(...result.warnings);
		}
	});

	// IDs repetidos no arquivo viram CT02, CT02-2... para nao colidirem na lista do gerador.
	const seen = new Map();
	for (const testCase of testCases) {
		const count = (seen.get(testCase.id) || 0) + 1;
		seen.set(testCase.id, count);
		if (count > 1) {
			warnings.push(`ID ${testCase.id} repetido no arquivo: renomeado para ${testCase.id}-${count}.`);
			testCase.id = `${testCase.id}-${count}`;
		}
	}
	return { ok: testCases.length > 0, testCases, workItem, warnings, errors };
}

// Junta o importado aos casos atuais ("append"), sem repetir IDs; "replace" troca tudo.
export function mergeImported(current, imported, mode) {
	if (mode !== 'append') return imported.map((testCase) => ({ ...testCase }));
	const taken = new Set((current || []).map((testCase) => String(testCase.id)));
	const added = imported.map((testCase) => {
		let id = String(testCase.id);
		for (let n = 2; taken.has(id); n += 1) id = `${testCase.id}-${n}`;
		taken.add(id);
		return { ...testCase, id };
	});
	return [...(current || []), ...added];
}

export function buildExport(workItem, scenarios, now = new Date()) {
	return {
		format: EXCHANGE_FORMAT,
		version: EXCHANGE_VERSION,
		exportedAt: now.toISOString(),
		workItem: { id: workItem?.id ?? null, title: workItem?.title || '', type: workItem?.type || '', url: workItem?.url || '' },
		testCases: (scenarios || []).map((scenario) => ({
			id: scenario.id,
			title: scenario.title,
			bdd_description: scenario.bdd_description || '',
			steps: (scenario.steps || []).map((step) => ({ action: step.action || '', expected: step.expected || '', needs_evidence: Boolean(step.needs_evidence) })),
			parameters: scenario.parameters || {},
			acceptance_refs: scenario.acceptance_refs || [],
			...(Array.isArray(scenario.tags) && scenario.tags.length ? { tags: scenario.tags } : {}),
			...(scenario.assignedTo ? { assignedTo: scenario.assignedTo } : {}),
			...(scenario.id_original ? { id_original: scenario.id_original } : {})
		}))
	};
}

export function exportFileName(workItem, now = new Date()) {
	const day = now.toISOString().slice(0, 10);
	return `qualiflow-cts-${workItem?.id ? `card-${workItem.id}-` : ''}${day}.json`;
}

const TEMPLATE_CARD_LIMIT = 6000;

// Regras que o QualiFlow aplica ao gerar CTs, para quem preenche o modelo num chat sem skills nem contexto da extensao.
export const TEMPLATE_INSTRUCTIONS = [
	'Preencha este arquivo para a extensao QualiFlow. Responda SOMENTE com o JSON completo, no mesmo formato, sem texto fora dele.',
	'Troque os 2 CTs de exemplo em "testCases" pelos CTs do card. Se houver o bloco "card", ele traz o titulo e os criterios de aceite; nao invente requisitos que nao estejam nele.',
	'Escreva em portugues do Brasil, de forma objetiva. Um CT por comportamento: caminho feliz, validacoes, regras de negocio, permissoes, erros e regressao.',
	'"title": "PREFIXO - Contexto - Titulo", com UM prefixo e sem colchetes. Frontend: UI, FUNC, UX, ACC, INT. Backend: SCHEMA, FUNC, SEG, PERF, INT. Execucao: REG, SMOKE, VALID, E2E.',
	'"steps": de 6 a 10 passos por CT. O "action" de cada passo comeca com UMA palavra-chave: DADO, E, QUANDO ou ENTAO (sem acento). Nunca encadeie ("E ENTAO ...").',
	'Cada CT tem EXATAMENTE UM passo QUANDO (a acao principal). DADO prepara o contexto; ENTAO verifica o resultado; E continua o bloco anterior.',
	'"expected": o resultado observavel daquele passo. "needs_evidence": true so nos passos que merecem print/evidencia.',
	'"bdd_description": os mesmos passos em texto, uma palavra-chave por linha (pode omitir que a extensao monta sozinha).',
	'Dados variaveis viram @campo nos passos (ex.: @usuario) e entram em "parameters" com um valor de exemplo (ou "" se nao souber). Nao use dados reais ou sensiveis.',
	'"acceptance_refs": os criterios cobertos (ex.: ["CA1", "CA3"], na ordem dos criterios de aceite do card).',
	'Campos opcionais: "tags" (lista de textos). Nao inclua "id_original" (ele faz o "Salvar no Board" sobrescrever um CT existente) nem "assignedTo".',
	'Use "id" CT01, CT02, ... sem repetir. Itens invalidos sao ignorados na importacao, entao mantenha o JSON valido (aspas duplas, sem virgula sobrando).'
];

function clip(value) {
	const plain = String(value ?? '').trim();
	return plain.length > TEMPLATE_CARD_LIMIT ? `${plain.slice(0, TEMPLATE_CARD_LIMIT)}...` : plain;
}

const TEMPLATE_EXAMPLES = [
	{
		id: 'CT01',
		title: 'FUNC - Login - Acessar com credenciais validas',
		steps: [
			{ action: 'DADO que sou um usuario cadastrado e ativo', expected: 'O usuario existe e esta apto a entrar', needs_evidence: false },
			{ action: 'E acesso a tela de login', expected: 'A tela de login e exibida', needs_evidence: false },
			{ action: 'QUANDO informo @usuario e @senha validos e clico em Entrar', expected: 'O sistema autentica o usuario', needs_evidence: true },
			{ action: 'ENTAO sou direcionado para a pagina inicial', expected: 'A pagina inicial e carregada', needs_evidence: true },
			{ action: 'E meu nome aparece no cabecalho', expected: 'O nome do usuario logado e exibido', needs_evidence: false },
			{ action: 'E nenhuma mensagem de erro e exibida', expected: 'Nao ha alertas na tela', needs_evidence: false }
		],
		parameters: { '@usuario': 'qa@empresa.com', '@senha': '' },
		acceptance_refs: ['CA1']
	},
	{
		id: 'CT02',
		title: 'FUNC - Login - Rejeita senha invalida',
		steps: [
			{ action: 'DADO que sou um usuario cadastrado e ativo', expected: 'O usuario existe', needs_evidence: false },
			{ action: 'E acesso a tela de login', expected: 'A tela de login e exibida', needs_evidence: false },
			{ action: 'E informo @usuario valido', expected: 'O campo de usuario fica preenchido', needs_evidence: false },
			{ action: 'QUANDO informo @senha_errada e clico em Entrar', expected: 'O sistema recusa a tentativa', needs_evidence: true },
			{ action: 'ENTAO vejo a mensagem de credenciais invalidas', expected: 'A mensagem de erro e exibida', needs_evidence: true },
			{ action: 'E permaneco na tela de login', expected: 'Nenhuma sessao e criada', needs_evidence: false }
		],
		parameters: { '@usuario': 'qa@empresa.com', '@senha_errada': 'senha-incorreta' },
		acceptance_refs: ['CA2']
	}
];

// Modelo para baixar/copiar e entregar a uma IA ou colega preencher (traz as regras e, se houver card, o contexto dele).
export function buildTemplate(card = null) {
	const hasCard = card && (card.id || card.title);
	return {
		format: EXCHANGE_FORMAT,
		version: EXCHANGE_VERSION,
		instructions: TEMPLATE_INSTRUCTIONS,
		...(hasCard
			? {
					card: {
						id: card.id ?? null,
						title: text(card.title),
						type: text(card.type),
						description: clip(card.description),
						acceptance_criteria: clip(card.acceptance_criteria)
					}
				}
			: {}),
		testCases: TEMPLATE_EXAMPLES
	};
}

export const templateExport = () => buildTemplate();

export function templateFileName(card = null) {
	return `qualiflow-modelo-cts${card?.id ? `-card-${card.id}` : ''}.json`;
}
