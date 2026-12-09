/*
 * IA simulada do playground: respostas deterministas no mesmo formato do backend (cobertura, geracao/adaptacao de
 * cenarios, rascunho de bug/fix). Nao chama nenhum provedor; serve para exercitar a UI e o fluxo, nao a qualidade da IA.
 */
const plain = (html) => String(html || '').replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').split('\n').map((l) => l.trim()).filter(Boolean);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let aiDelay = 600;
export function setAiDelay(ms) { aiDelay = Math.max(0, Number(ms) || 0); }

export const failures = { draft: false, generate: false };

const norm = (s) => String(s || '').toLowerCase();

function criteriaOf(cardData) {
    const lines = plain(cardData?.acceptance_criteria);
    return lines.filter((l) => !/^cen[aá]rio\s*\d+/i.test(l)).slice(0, 8);
}

export async function fetchModels() {
    return ['modelo-simulado-1', 'modelo-simulado-2'];
}

export async function evaluateCoverage(cardData) {
    await wait(aiDelay);
    const criteria = criteriaOf(cardData);
    const tests = (cardData?.existing_tests || []).map((t) => norm(t.title));
    const covered = criteria.filter((c) => tests.some((t) => c.toLowerCase().split(/\W+/).filter((w) => w.length > 4).some((w) => t.includes(w))));
    const missing = criteria.filter((c) => !covered.includes(c));
    return [
        `Cobertura estimada (IA simulada): ${covered.length}/${criteria.length} critérios com algum caso de teste.`,
        covered.length ? `\nCobertos:\n${covered.map((c) => `- ${c}`).join('\n')}` : '',
        missing.length ? `\nSem cobertura aparente:\n${missing.map((c) => `- ${c}`).join('\n')}` : '\nTodos os critérios têm ao menos um caso relacionado.'
    ].join('\n');
}

function scenarioFor(criterion, i, prefix = 'FUNC') {
    const short = criterion.length > 70 ? `${criterion.slice(0, 67)}...` : criterion;
    return {
        title: `${prefix} - ${short}`,
        bdd_description: `DADO que o usuário está na tela\nQUANDO executa a ação do critério\nENTAO ${criterion}`,
        steps: [
            { action: 'DADO que o usuário está na tela do fluxo', expected: 'A tela é exibida sem erros', needs_evidence: false },
            { action: 'QUANDO executa a ação descrita no critério', expected: 'O sistema processa a ação', needs_evidence: false },
            { action: 'ENTAO verifica o resultado', expected: criterion, needs_evidence: i % 2 === 0 }
        ],
        parameters: {}
    };
}

function buildResult(criteria, scenarios, insights) {
    return {
        total_criterios: criteria.length,
        total_tests: scenarios.length,
        coverage_analysis: {
            rtm_matrix: criteria.map((c, i) => ({ criteria: c, covered_by_scenarios: [scenarios[i]?.title].filter(Boolean), status: scenarios[i] ? 'TOTAL' : 'NENHUMA' })),
            insights,
            coverage_score: criteria.length ? `${Math.round((Math.min(scenarios.length, criteria.length) / criteria.length) * 100)}%` : '0%'
        },
        test_cases: scenarios
    };
}

async function steppedProgress(onProgress, messages) {
    for (const message of messages) {
        onProgress({ stage: 'progress', message });
        await wait(Math.min(aiDelay, 700));
    }
}

export async function generateScenarios({ cardData, onProgress = () => {} }) {
    if (failures.generate) throw new Error('Falha simulada na geração de cenários.');
    const criteria = criteriaOf(cardData);
    await steppedProgress(onProgress, ['Decompondo critérios de aceite...', `Gerando casos para ${criteria.length} critério(s)...`, 'Montando a matriz de rastreabilidade...']);
    const scenarios = criteria.map((c, i) => scenarioFor(c, i));
    return buildResult(criteria, scenarios, 'Cobertura gerada pela IA simulada do playground: um caso por critério.');
}

export async function adaptScenarios({ targetCardData, copiedScenarios = [], onProgress = () => {} }) {
    if (failures.generate) throw new Error('Falha simulada na adaptação de cenários.');
    const criteria = criteriaOf(targetCardData);
    await steppedProgress(onProgress, ['Lendo os CTs copiados...', 'Ajustando os cenários ao card alvo...', 'Reconstruindo a RTM...']);
    const adapted = copiedScenarios.map((sc, i) => ({
        ...sc,
        title: String(sc.title || `CT ${i + 1}`).replace(/\s*\(adaptado\)$/, '') + ' (adaptado)',
        steps: Array.isArray(sc.steps) && sc.steps.length ? sc.steps : scenarioFor(criteria[i] || 'critério', i).steps,
        parameters: sc.parameters || {}
    }));
    return buildResult(criteria, adapted, 'Adaptação simulada: títulos marcados com "(adaptado)".');
}

/** Rascunho de bug/fix a partir de `failures` (formato enviado por domain/failureReport.js). */
export async function draftFailureReportAi({ kind, failures: entries = [] }) {
    await wait(aiDelay);
    if (failures.draft) throw new Error('Falha simulada ao gerar o rascunho com IA.');
    const multi = entries.length > 1;
    const first = entries[0] || {};
    const failedStep = (e) => e.steps?.find((s) => s.outcome === 'Failed');
    const tag = (e) => (multi ? `CT #${e.testCaseId}: ` : '');
    const found = entries.map((e) => `${tag(e)}${e.actual || 'o comportamento observado difere do esperado'}`).join('\n');
    const expected = entries.map((e) => `${tag(e)}${failedStep(e)?.expected || 'conforme os critérios de aceite'}`).join('\n');
    const repro = entries.flatMap((e) => {
        const idx = e.steps.findIndex((s) => s.outcome === 'Failed');
        return e.steps.slice(0, idx < 0 ? e.steps.length : idx + 1).map((s) => `${tag(e)}${s.action}`);
    });
    const consoleLines = entries.map((e) => e.console).filter(Boolean).join('\n');
    const clean = String(first.title || 'falha').replace(/^[A-Z]+ - /, '');
    return {
        title: multi ? `${entries.length} casos reprovados no PBI testado` : `Falha em: ${clean}`.slice(0, 100),
        severity: consoleLines ? 'high' : 'medium',
        foundBehavior: found,
        expectedBehavior: expected,
        technicalDetails: consoleLines ? `Erros observados durante o teste (IA simulada, tipo ${kind}):\n${consoleLines.split('\n').slice(0, 5).join('\n')}` : '',
        reproSteps: repro.length ? repro : ['Reproduzir o caso de teste reprovado']
    };
}

/** Assistente de QA simulado: respostas deterministas a partir do contexto (passo atual, console, notas). */
export async function assistantChatAi({ context = {}, messages = [] }) {
    await wait(aiDelay);
    const last = String(messages.at(-1)?.text || '');
    const tc = context.testCase;
    const step = tc?.steps?.find((s) => s.order === tc.currentStepOrder);
    const where = step ? `passo ${step.order} ("${step.action}")` : 'este caso de teste';
    if (/console|rede|erro/i.test(last) && context.console) {
        return `Encontrei erros capturados (IA simulada):\n- ${context.console.split('\n').slice(0, 3).join('\n- ')}\nVale conferir se acontecem justamente em ${where}.`;
    }
    if (/dados|valor/i.test(last)) {
        return `Sugestões de dados para ${where} (IA simulada):\n- válido: **dado típico**\n- limite: **vazio** e **tamanho máximo**\n- inválido: **caracteres especiais**`;
    }
    return `Sobre ${where} (IA simulada): confira se o resultado esperado ("${step?.expected || 'conforme os critérios'}") aparece na tela antes de marcar o passo.`;
}

/** Capacidades do provedor simulado (o real devolve visao/skills conforme o provedor e o modo do backend). */
export async function agentCapabilitiesAi() {
    return { provider: 'simulado', vision: false, nativeSkills: false, mode: 'playground' };
}

const quoted = (text) => (/"([^"]+)"/.exec(String(text || '')) || [])[1] || '';
const act = (thought, fields) => ({
    thought, action: null, target: null, text: null, value: null, key: null, direction: null, ms: null, url: null,
    question: null, verdict: null, evidence: null, risk: 'none', ...fields
});

/**
 * Agente simulado: executa os CTs do sistema testado do playground com regras fixas (preencher, clicar, ler a mensagem
 * na pagina e dar o veredito). Serve para exercitar o ciclo (aprovacao, ajuda, veredito), nao a qualidade de um modelo.
 */
export async function agentStepAi({ context = {}, observation = {}, history = [] }) {
    await wait(aiDelay);
    const tc = context.testCase || {};
    const step = (tc.steps || []).find((s) => s.order === tc.currentStepOrder) || {};
    const action = norm(step.action);
    const expected = String(step.expected || '');
    const els = observation.elements || [];
    const byName = (re) => els.find((e) => re.test(norm(`${e.name} ${e.tag}`)));
    const did = (name, target) => history.some((h) => h.action?.action === name && (target === undefined || h.action.target === target));

    if (/simular indisponibilidade/.test(action)) {
        if (did('ask_human')) return act('O QA ligou o defeito; sigo para o veredito.', { action: 'verdict', verdict: 'passed', evidence: 'O QA simulou a indisponibilidade e o sistema continuou respondendo.' });
        return act('Não consigo simular indisponibilidade pela página.', { action: 'ask_human', question: 'Ligue o defeito "Serviço indisponível" no painel do sistema testado e clique em "Já fiz manualmente".' });
    }

    const wanted = [];
    if (/preench/.test(action)) wanted.push([/cpf/, '529.982.247-25'], [/e-mail/, 'maria@exemplo.com'], [/telefone/, '(11) 99999-0000']);
    else if (/digitar/.test(action) && /e-mail/.test(action)) wanted.push([/e-mail/, quoted(step.action) || 'abc']);
    else if (/corrigir/.test(action)) wanted.push([/e-mail/, 'maria@exemplo.com']);
    else if (/cnpj/.test(action)) wanted.push([/cnpj/, '11.222.333/0001-81']);
    else if (/cep/.test(action)) wanted.push([/cep/, '01001-000']);
    for (const [re, text] of wanted) {
        const el = byName(re);
        if (el && !did('type', el.id)) return act(`Preencher ${el.name}.`, { action: 'type', target: el.id, text });
    }

    const save = byName(/salvar/);
    const needsSubmit = /clicar|enviar|salvar/.test(action) || (/digitar/.test(action) && /e-mail/.test(action));
    if (needsSubmit && save && !did('click', save.id)) return act('Enviar o formulário.', { action: 'click', target: save.id });

    const haystack = norm(`${observation.text || ''} ${(observation.alerts || []).join(' ')}`);
    const alerts = (observation.alerts || []).join(' | ');
    const phrase = norm(quoted(expected));
    if (/desaparece/.test(norm(expected))) {
        return alerts ? act('A mensagem de erro continua.', { action: 'verdict', verdict: 'failed', evidence: `A página ainda mostra: ${alerts}` })
            : act('Nenhuma mensagem de erro visível.', { action: 'verdict', verdict: 'passed', evidence: 'Os alertas da página estão vazios.' });
    }
    if (phrase && haystack.includes(phrase)) return act('A mensagem esperada apareceu.', { action: 'verdict', verdict: 'passed', evidence: `A página mostra "${quoted(expected)}".` });
    if (/formulario/.test(norm(expected)) && els.filter((e) => e.role === 'textbox').length >= 4) return act('Os campos do formulário estão na página.', { action: 'verdict', verdict: 'passed', evidence: `${els.filter((e) => e.role === 'textbox').length} campos de texto visíveis.` });
    if (/erro \d+|exception|nullpointer/.test(haystack)) return act('A página mostra um erro técnico.', { action: 'verdict', verdict: 'failed', evidence: alerts || 'A página exibe um erro técnico.' });
    if (/concluido|salvo|sucesso/.test(norm(expected)) && /cliente salvo/.test(haystack)) return act('O envio foi concluído.', { action: 'verdict', verdict: 'passed', evidence: 'A página mostra "Cliente salvo".' });
    return act('O resultado esperado não apareceu.', { action: 'verdict', verdict: 'failed', evidence: `Esperado: ${expected}. A página mostra: ${(observation.text || '').slice(0, 160) || '(nada relevante)'}${alerts ? ` Alertas: ${alerts}` : ''}` });
}
