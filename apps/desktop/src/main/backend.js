// Cliente do backend QualiFlow no processo principal (Node): mesma API e mesmos payloads da extensao.
// Nada de IA ou board e chamado direto daqui: tudo passa pelo backend.
import { getSettings } from './store.js';
import { generationRequests, payloadChars } from '../shared/usage.js';
import { recordUsage } from './usage.js';

const TIMEOUT_MS = 120000;

// Acoes de board permitidas ao renderer (action -> rota). Nada fora desta lista e encaminhado.
const BOARD_ROUTES = {
    organizations: '/api/board/azure/organizations',
    projects: '/api/board/azure/projects',
    iterations: '/api/board/azure/project-iterations',
    supportCards: '/api/board/azure/support-cards',
    dashboard: '/api/board/azure/dashboard',
    deployValidation: '/api/board/azure/deploy-validation',
    sprintEstimation: '/api/board/azure/sprint-estimation',
    workItem: '/api/board/azure/work-item',
    testRunnerCards: '/api/board/azure/test-runner-cards',
    testCaseAnalytics: '/api/board/azure/test-case-analytics',
    testCasesForWorkItem: '/api/board/azure/test-cases-for-work-item',
    testPoints: '/api/board/azure/test-points',
    createRun: '/api/board/azure/test-run',
    runResults: '/api/board/azure/run-results',
    testResult: '/api/board/azure/test-result',
    completeRun: '/api/board/azure/complete-run',
    createBug: '/api/board/azure/bug',
    createTestCase: '/api/board/azure/test-case',
    workItemsState: '/api/board/azure/work-items-state',
    workItemsAssignee: '/api/board/azure/work-items-assignee'
};

const JIRA_ROUTES = { issue: '/api/board/jira/issue', testCase: '/api/board/jira/test-case' };

export function normalizeBackendUrl(raw) {
    try {
        const url = new URL(String(raw || '').trim() || 'http://localhost:3000');
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error('protocolo');
        return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
    } catch {
        return 'http://localhost:3000';
    }
}

async function request(method, route, { body, token, headers: extraHeaders } = {}) {
    const settings = getSettings();
    const response = await fetch(`${normalizeBackendUrl(settings.backendUrl)}${route}`, {
        method,
        headers: {
            ...(body ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(extraHeaders || {})
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const text = await response.text();
    let parsed;
    try {
        parsed = text ? JSON.parse(text) : {};
    } catch {
        throw new Error(`Backend respondeu ${response.status} sem JSON válido. Confira a URL do backend nas Configurações.`);
    }
    if (!response.ok || parsed?.success === false) {
        throw new Error(parsed?.error?.message || `Erro no backend (${response.status}).`);
    }
    return parsed;
}

export function publicRequest(method, route, body) {
    return request(method, route, { body });
}

export async function boardCall(action, extra = {}) {
    const route = BOARD_ROUTES[action];
    if (!route) throw new Error('Ação de board não permitida.');
    const settings = getSettings();
    const discovery = ['organizations', 'projects'].includes(action);
    // Mesmo comportamento da extensao: o PAT tem prioridade sobre o login OAuth e segue so ao backend (X-Azure-Pat).
    // A descoberta de organizacoes/projetos so funciona com OAuth.
    const usePat = Boolean(settings.azurePat) && !(discovery && settings.azureSessionToken);
    if (!usePat && !settings.azureSessionToken) throw new Error('Faça login no Azure DevOps ou informe um PAT nas Configurações.');
    if (usePat && discovery) throw new Error('Com PAT, informe a URL da organização e o projeto manualmente.');
    const needsProject = !discovery;
    if (needsProject && (!settings.azureOrg || !settings.azureProject)) {
        throw new Error('Escolha a organização e o projeto do Azure DevOps nas Configurações.');
    }
    const body = { orgUrl: settings.azureOrg, project: settings.azureProject, ...extra };
    const auth = usePat ? { headers: { 'X-Azure-Pat': settings.azurePat } } : { token: settings.azureSessionToken };
    const result = await request('POST', route, { body, ...auth });
    // Algumas rotas devolvem campos soltos (runId, bugId) em vez de `data`.
    return result.data !== undefined ? result.data : result;
}

export async function jiraCall(action, extra = {}) {
    const route = JIRA_ROUTES[action];
    if (!route) throw new Error('Ação do Jira não permitida.');
    const settings = getSettings();
    if (!settings.jiraSessionToken) throw new Error('Faça login no Jira nas Configurações.');
    const body = { projectKey: settings.jiraProjectKey, testIssueType: settings.jiraTestIssueType || 'Task', ...extra };
    const result = await request('POST', route, { body, token: settings.jiraSessionToken });
    return result.data;
}

function aiPayload(settings) {
    return {
        geminiKey: settings.geminiKey,
        geminiModel: settings.geminiModel,
        groqKey: settings.groqKey,
        groqModel: settings.groqModel,
        copilotModel: settings.copilotModel
    };
}

function aiToken(settings) {
    if (settings.selectedAi !== 'copilot') return undefined;
    if (!settings.copilotSessionToken) throw new Error('Faça login no GitHub Copilot nas Configurações.');
    return settings.copilotSessionToken;
}

// Mede a chamada de IA (tamanho enviado/recebido) e registra no contador de uso, mesmo quando falha.
async function tracked(kind, input, run, { requests = 1 } = {}) {
    let output = null;
    let failed = false;
    try {
        output = await run();
        return output;
    } catch (error) {
        failed = true;
        throw error;
    } finally {
        recordUsage({ kind, inputChars: payloadChars(input), outputChars: failed ? 0 : payloadChars(output), requests, failed, measured: output?.usage || null });
    }
}

// Chat livre: reaproveita /api/assistant/chat (o texto do QA vai em `messages`, instrucoes em `context.notes`).
export async function aiChat({ instructions, messages }) {
    const settings = getSettings();
    const result = await tracked('chat', { instructions, messages }, () => request('POST', '/api/assistant/chat', {
        token: aiToken(settings),
        body: {
            selectedAi: settings.selectedAi,
            context: { notes: String(instructions || '') },
            // o backend le `text` (nao `content`)
            messages: (messages || []).map((m) => ({ role: m.role, text: String(m.text ?? m.content ?? '') })),
            aiSettings: aiPayload(settings)
        }
    }));
    return result.reply;
}

export async function aiSuggestEstimates({ cards, reference }) {
    const settings = getSettings();
    const result = await tracked('estimates', { cards, reference }, () => request('POST', '/api/estimates/suggest', {
        token: aiToken(settings),
        body: { selectedAi: settings.selectedAi, cards, reference, aiSettings: aiPayload(settings) }
    }));
    return result.estimates;
}

export async function aiFailureDraft({ kind, workItem, failures }) {
    const settings = getSettings();
    const result = await tracked('failure', { kind, workItem, failures }, () => request('POST', '/api/failures/draft', {
        token: aiToken(settings),
        body: { selectedAi: settings.selectedAi, kind, workItem, failures, aiSettings: aiPayload(settings) }
    }));
    return result.report;
}

// Geracao de cenarios: NDJSON em streaming. Eventos `progress` sao repassados; devolve o `result.data` final.
export async function aiGenerate(input, onProgress = () => {}) {
    let totalBatches = 0;
    let output = null;
    let measured = null;
    let failed = false;
    try {
        output = await generateStream(input, (event) => { if (event?.totalBatches) totalBatches = event.totalBatches; onProgress(event); }, (usage) => { measured = usage; });
        return output;
    } catch (error) {
        failed = true;
        throw error;
    } finally {
        recordUsage({ kind: 'generate', inputChars: payloadChars(input), outputChars: failed ? 0 : payloadChars(output), requests: generationRequests(totalBatches), failed, measured });
    }
}

async function generateStream({ cardData, userFocus, technicalDetail, generationSettings }, onProgress, onUsage = () => {}) {
    const settings = getSettings();
    const response = await fetch(`${normalizeBackendUrl(settings.backendUrl)}/api/scenarios/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(aiToken(settings) ? { Authorization: `Bearer ${aiToken(settings)}` } : {}) },
        body: JSON.stringify({
            selectedAi: settings.selectedAi, cardData, userFocus, technicalDetail, generationSettings,
            aiSettings: aiPayload(settings), progressId: crypto.randomUUID().replace(/-/g, '')
        }),
        signal: AbortSignal.timeout(10 * 60 * 1000)
    });
    if (!response.ok || !response.body) {
        const err = await response.json().catch(() => null);
        throw new Error(err?.error?.message || `Erro no backend (${response.status}).`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let result = null;
    let failure = null;
    const handle = (line) => {
        if (!line.trim()) return;
        const event = JSON.parse(line);
        if (event.type === 'progress') onProgress(event);
        else if (event.type === 'result') { result = event.data; if (event.usage) onUsage(event.usage); }
        else if (event.type === 'error') failure = event.error;
    };
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf('\n')) >= 0) {
            handle(buffer.slice(0, nl));
            buffer = buffer.slice(nl + 1);
        }
    }
    handle(buffer);
    if (failure) throw new Error(failure.message || 'Erro ao gerar cenários no backend.');
    if (!result) throw new Error('O backend não retornou resultado.');
    return result;
}

// ---- OAuth: o backend controla state/callback; o app abre o navegador do sistema e faz polling.
export async function startLogin(provider, jiraDomain) {
    if (provider === 'github') {
        const body = await request('POST', '/auth/session/start');
        return { requestId: body.requestId, pollPath: body.pollPath, loginPath: body.loginPath || '/auth/github/login' };
    }
    const body = await request('POST', '/auth/board/session/start', { body: { provider, jiraDomain: jiraDomain || getSettings().jiraDomain } });
    return { requestId: body.requestId, pollPath: body.pollPath, loginPath: body.loginPath };
}

export function absoluteBackendUrl(route) {
    return new URL(route, `${normalizeBackendUrl(getSettings().backendUrl)}/`).toString();
}

export async function pollLogin(pollPath) {
    const response = await fetch(absoluteBackendUrl(pollPath), { signal: AbortSignal.timeout(15000) });
    const body = await response.json().catch(() => ({}));
    return { status: body?.status || (response.ok ? 'pending' : 'error'), body };
}

export async function logoutSession(token) {
    if (!token) return;
    await request('POST', '/auth/board/logout', { token }).catch(() => {});
}
