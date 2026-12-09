import { normalizeSelectedAi } from '../domain/constants.js';
import { hasAzureConfig, isRunnerDisabled } from '../domain/settingsRules.js';
import { pickExecutorAssignee } from '../domain/board.js';

const MSG_RUNNER_DISABLED = 'Runner indisponível no momento.';
const MSG_INCOMPLETE_AZURE = 'Configuração incompleta do Azure.';

// Carrega as configuracoes garantindo que o runner esta habilitado (e, opcionalmente, o Azure configurado).
async function runnerSettings({ getSettings }, { requireAzure = false } = {}) {
    const settings = await getSettings();
    if (isRunnerDisabled(settings)) throw new Error(MSG_RUNNER_DISABLED);
    if (requireAzure && !hasAzureConfig(settings)) throw new Error(MSG_INCOMPLETE_AZURE);
    return settings;
}

export async function getRunnerCards({ query }, deps) {
    const settings = await runnerSettings(deps, { requireAzure: true });
    return deps.azure.azureGetTestRunnerCards(settings, query);
}

export async function getTestCasesForWorkItem({ workItemId }, deps) {
    const settings = await runnerSettings(deps, { requireAzure: true });
    return deps.azure.azureGetTestCasesForWorkItem(workItemId, settings);
}

// Criterios de aceite (e descricao) do card pai, para o QA consultar durante a execucao.
export async function getWorkItemCriteria({ workItemId }, deps) {
    const settings = await runnerSettings(deps, { requireAzure: true });
    const item = await deps.azure.azureGetWorkItem(workItemId, settings);
    return {
        id: item?.id ?? workItemId,
        title: item?.title || '',
        type: item?.type || '',
        url: item?.url || '',
        acceptanceCriteria: item?.acceptance_criteria || '',
        description: item?.description || ''
    };
}

export async function getTestPoints({ testCaseIds, workItemId }, deps) {
    const settings = await runnerSettings(deps);
    return deps.azure.azureGetTestPointsForTestCases(testCaseIds, settings, workItemId);
}

export async function createTestRun({ title, planId, pointIds }, deps) {
    const settings = await runnerSettings(deps);
    return deps.azure.azureCreateTestRun(title, planId, pointIds, settings);
}

export async function getRunResults({ runId }, deps) {
    const settings = await runnerSettings(deps);
    return deps.azure.azureGetRunResults(runId, settings);
}

export async function addAdhocResults({ runId, testCaseIds }, deps) {
    const settings = await runnerSettings(deps);
    return deps.azure.azureAddAdhocTestResults(runId, testCaseIds, settings);
}

export async function updateTestResult({ runId, resultId, outcome, comment, stepResults, durationMs }, deps) {
    const settings = await runnerSettings(deps);
    return deps.azure.azureUpdateTestResult(runId, resultId, outcome, comment, stepResults, settings, durationMs);
}

/**
 * Encerra o run e, se o QA tem e-mail nas configuracoes, passa a ele a responsabilidade dos CTs executados
 * (quem escreveu o CT nem sempre e quem executou). Falha na troca de responsavel nao desfaz o encerramento.
 */
export async function completeTestRun({ runId, state, executedTestCaseIds = [] }, deps) {
    const settings = await runnerSettings(deps);
    await deps.azure.azureCompleteTestRun(runId, state, settings);
    const assignee = pickExecutorAssignee(settings.qaEmail);
    const ids = [...new Set(executedTestCaseIds.map(Number).filter(Number.isInteger))];
    if (!assignee || !ids.length) return { assignee: null, reassigned: 0, reassignFailed: [] };
    try {
        const r = await deps.azure.azureUpdateWorkItemsAssignee(ids, assignee, settings);
        return { assignee, reassigned: r.updated ?? 0, reassignFailed: r.failed || [] };
    } catch (error) {
        return { assignee, reassigned: 0, reassignFailed: ids, reassignError: error.message };
    }
}

export async function createBugFromFailure({ title, comment, testCaseId, workItemId, severity, attachments }, deps) {
    const settings = await runnerSettings(deps);
    return deps.azure.azureCreateBugFromFailure(title, comment, testCaseId, workItemId, settings, severity, attachments);
}

export async function createFixFromFailures(fix, deps) {
    const settings = await runnerSettings(deps, { requireAzure: true });
    return deps.azure.azureCreateFixFromFailures(fix, settings);
}

// Rascunho de bug/fix por IA (provedor das configuracoes) com o contexto do PBI e dos CTs reprovados.
export async function draftFailureReport({ kind, workItemId, failures }, deps) {
    const settings = await runnerSettings(deps, { requireAzure: true });
    const selectedAi = normalizeSelectedAi(settings.selectedAi);
    let workItem = { id: workItemId };
    try {
        const item = await deps.azure.azureGetWorkItem(workItemId, settings);
        workItem = {
            id: item?.id ?? workItemId,
            title: item?.title || '',
            description: item?.description || '',
            acceptanceCriteria: item?.acceptance_criteria || ''
        };
    } catch {
        // sem o PBI o rascunho ainda e util: segue so com o id
    }
    return deps.ai.draftFailureReportAi({ selectedAi, kind, workItem, failures }, settings);
}

// Anexos de evidencia nao dependem da flag do runner (comportamento original).
export async function addAttachment({ runId, resultId, fileName, base64Content, comment }, { getSettings, azure }) {
    const settings = await getSettings();
    return azure.azureAddAttachment(runId, resultId, fileName, base64Content, comment || '', settings);
}
