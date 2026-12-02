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
