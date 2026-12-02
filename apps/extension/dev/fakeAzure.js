/*
 * Substitui infrastructure/boards/azure.js no playground: mesmas funcoes e mesmos formatos de retorno, mas contra o
 * board simulado (fakeBoard.js). A camada de aplicacao do background roda de verdade por cima disto.
 */
import * as board from './fakeBoard.js';
import { boardConfig } from './boardConfig.js';

const wait = () => new Promise((r) => setTimeout(r, Number(boardConfig().latencyMs) || 0));
const call = async (fn) => { await wait(); return fn(); };

export const azureListOrganizations = () => call(() => [{ name: 'playground-org', url: board.ORG_URL }]);
export const azureListProjects = () => call(() => [{ name: board.PROJECT }]);
export const azureListTags = () => call(() => board.listTags());
export const azureGetWorkItem = (id) => call(() => board.getWorkItem(id));
export const azureCreateTestCase = (item, _settings, parentData) => call(() => board.createTestCase(item, parentData));
export const azureGetQaDashboard = () => call(() => board.getQaDashboard());
export const azureGetTestCaseAnalytics = () => call(() => board.getTestCaseAnalytics());
export const azureUpdateWorkItemsState = (ids, newState) => call(() => board.updateWorkItemsState(ids, newState));
export const azureGetTestRunnerCards = (_settings, query) => call(() => board.getRunnerCards(query));
export const azureGetSupportCards = () => call(() => board.getSupportCards());
export const azureGetTestCasesForWorkItem = (id) => call(() => board.getTestCasesForWorkItem(id));
export const azureGetTestPointsForTestCases = (ids, _settings, workItemId) => call(() => board.getTestPoints(ids, workItemId));
export const azureAddAdhocTestResults = (runId, ids) => call(() => board.addAdhocResults(runId, ids));
export const azureCreateTestRun = (title, planId, pointIds) => call(() => board.createTestRun(title, planId, pointIds));
export const azureGetRunResults = (runId) => call(() => board.getRunResults(runId));
export const azureCompleteTestRun = (runId, state) => call(() => board.completeTestRun(runId, state));
export const azureGetProjectIterations = () => call(() => board.getIterations());
export const azureGetDeployValidation = () => call(() => {
    throw new Error('A validação de deploy não é simulada no playground (depende do cálculo do backend).');
});

export const azureUpdateTestResult = (runId, resultId, outcome, comment, stepResults, _settings, durationMs) => call(() => {
    if (boardConfig().saveFails) throw new Error('Falha simulada ao salvar o resultado.');
    return board.updateTestResult(runId, resultId, outcome, comment, stepResults, durationMs);
});

export const azureCreateBugFromFailure = (title, comment, testCaseId, linkedWorkItemId, _settings, severity, attachments) => call(() => {
    if (boardConfig().bugFails) throw new Error('Falha simulada ao criar o bug.');
    return board.createBug(title, comment, testCaseId, linkedWorkItemId, severity, attachments);
});

export const azureCreateFixFromFailures = (fix) => call(() => {
    if (boardConfig().bugFails) throw new Error('Falha simulada ao criar o fix.');
    return board.createFix(fix);
});

export const azureAddAttachment = (runId, resultId, fileName, base64Content, comment) => call(() => {
    if (boardConfig().attachFails) throw new Error('Falha simulada no upload do anexo.');
    return board.addAttachment(runId, resultId, fileName, base64Content, comment);
});
