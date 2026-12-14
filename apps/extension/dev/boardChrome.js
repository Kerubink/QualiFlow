/*
 * chrome falso do "fluxo completo": o background REAL (handlers + camada de aplicacao em src/) roda dentro da pagina,
 * com o board (fakeAzure) e a IA (fakeAi) simulados no lugar da infraestrutura. Importe ANTES dos modulos do QualiFlow.
 */
import * as fakeAzure from './fakeAzure.js';
import * as fakeAi from './fakeAi.js';
import * as realAssistant from '../src/infrastructure/ai/assistant.js';
import * as realAgent from '../src/infrastructure/ai/agent.js';
import * as realAuthClient from '../src/infrastructure/backend/authClient.js';
import { boardConfig } from './boardConfig.js';
import { mockScreenshot } from './mockScreenshot.js';
import { installPageProbe } from '../src/infrastructure/browser/pageProbe.js';
import { createMessageRouter, mergeHandlers } from '../src/entrypoints/background/router.js';
import { createCardDataHandlers } from '../src/entrypoints/background/handlers/cardData.js';
import { createAzureReportHandlers } from '../src/entrypoints/background/handlers/azureReports.js';
import { createTestRunnerHandlers } from '../src/entrypoints/background/handlers/testRunner.js';
import { createAssistantHandlers } from '../src/entrypoints/background/handlers/assistant.js';
import { createAgentHandlers } from '../src/entrypoints/background/handlers/agent.js';
import { createAiHandlers } from '../src/entrypoints/background/handlers/ai.js';
import { createScenarioHandlers } from '../src/entrypoints/background/handlers/scenarios.js';
import { createAuthHandlers } from '../src/entrypoints/background/handlers/auth.js';
import { SETTINGS_KEYS } from '../src/infrastructure/persistence/settingsRepository.js';

const STORE_PREFIX = 'qf-dev:';
export const messageLog = [];
const subscribers = new Set();
export function subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); }
const notify = () => subscribers.forEach((fn) => fn());

// ---------------------------------------------------------------- storage (localStorage, compartilhado entre paginas)
function storageGet(keys, cb) {
    const all = Object.keys(localStorage).filter((k) => k.startsWith(STORE_PREFIX)).map((k) => k.slice(STORE_PREFIX.length));
    const list = keys == null ? all : Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
    const out = {};
    list.forEach((k) => {
        const raw = localStorage.getItem(STORE_PREFIX + k);
        if (raw !== null) out[k] = JSON.parse(raw);
    });
    setTimeout(() => cb && cb(out), 0);
}
function storageSet(payload, cb) {
    Object.entries(payload).forEach(([k, v]) => localStorage.setItem(STORE_PREFIX + k, JSON.stringify(v)));
    setTimeout(() => cb && cb(), 0);
}
function storageRemove(keys, cb) {
    [].concat(keys).forEach((k) => localStorage.removeItem(STORE_PREFIX + k));
    setTimeout(() => cb && cb(), 0);
}
export function resetExtensionStorage() {
    Object.keys(localStorage).filter((k) => k.startsWith(STORE_PREFIX)).forEach((k) => localStorage.removeItem(k));
}

// ------------------------------------------------------------------------------------------ background de verdade
const listeners = new Set();
const getSettings = () => new Promise((resolve) => storageGet(SETTINGS_KEYS, resolve));

// O backend real normaliza o plano (ids estaveis, cardRef); o playground faz o minimo equivalente.
const normalizeFakePlan = ({ cards = [] }) => (plan) => ({
    ...plan,
    checks: plan.checks.map((c, i) => ({
        id: `c${i + 1}`, cardRef: cards.some((x) => x.ref === String(c.card_id)) ? String(c.card_id) : 'geral', title: c.title,
        category: c.category, priority: c.priority, steps: c.steps, expected: c.expected
    }))
});

// IA: o mesmo objeto cobre Gemini/Groq/Copilot (a escolha em Configuracoes so muda o rotulo).
const ai = {
    fetchGeminiModels: fakeAi.fetchModels,
    fetchGroqModels: fakeAi.fetchModels,
    fetchCopilotModels: fakeAi.fetchModels,
    evaluateCoverageGemini: fakeAi.evaluateCoverage,
    evaluateCoverageGroq: fakeAi.evaluateCoverage,
    evaluateCoverageCopilot: fakeAi.evaluateCoverage,
    // Com "IA real" ligada o assistente fala com o backend local (Copilot); o resto da IA segue simulado.
    assistantChatAi: (payload, settings) => {
        if (boardConfig().realAi) return realAssistant.assistantChatAi(payload, settings);
        fakeAi.setAiDelay(boardConfig().aiDelayMs);
        return fakeAi.assistantChatAi(payload);
    },
    // Validacao de deploy: sempre simulada no playground.
    deployPlanAi: (payload) => { fakeAi.setAiDelay(boardConfig().aiDelayMs); return fakeAi.deployPlanAi(payload).then(normalizeFakePlan(payload)); },
    deployReportAi: (payload) => { fakeAi.setAiDelay(boardConfig().aiDelayMs); return fakeAi.deployReportAi(payload); },
    deployAssistantAi: (payload) => { fakeAi.setAiDelay(boardConfig().aiDelayMs); return fakeAi.deployAssistantAi(payload); },
    // Agente de execucao: simulado por padrao; com "IA real" ligada usa o backend local (Copilot/Gemini).
    agentStepAi: (payload, settings) => {
        if (boardConfig().realAi) return realAgent.agentStepAi(payload, settings);
        fakeAi.setAiDelay(boardConfig().aiDelayMs);
        return fakeAi.agentStepAi(payload);
    },
    runPlanAi: (payload, settings) => {
        if (boardConfig().realAi) return realAgent.runPlanAi(payload, settings);
        fakeAi.setAiDelay(boardConfig().aiDelayMs);
        return fakeAi.runPlanAi(payload);
    },
    agentCapabilitiesAi: (payload, settings) => (boardConfig().realAi ? realAgent.agentCapabilitiesAi(payload, settings) : fakeAi.agentCapabilitiesAi()),
    draftFailureReportAi: (payload) => {
        fakeAi.setAiDelay(boardConfig().aiDelayMs);
        fakeAi.failures.draft = !!boardConfig().draftFails;
        return fakeAi.draftFailureReportAi(payload);
    }
};
const withAiConfig = (fn) => (args) => {
    fakeAi.setAiDelay(boardConfig().aiDelayMs);
    fakeAi.failures.generate = !!boardConfig().generateFails;
    return fn(args);
};

const deps = {
    getSettings,
    saveSettings: (partial) => new Promise((resolve) => storageSet(partial, resolve)),
    azure: fakeAzure,
    jira: {},
    ai,
    scenarioGateway: {
        generateScenarios: withAiConfig(fakeAi.generateScenarios),
        adaptScenarios: withAiConfig(fakeAi.adaptScenarios)
    },
    authClient: realAuthClient,
    // Login OAuth real: tenta abrir a aba; a pagina do board tambem mostra o link (o navegador pode bloquear o popup).
    openTab: async (url) => {
        document.dispatchEvent(new CustomEvent('qf-dev:login-url', { detail: url }));
        window.open(url, '_blank');
        return {};
    },
    captureActiveTab: async () => ({ dataUrl: mockScreenshot() }),
    emulateViewport: async () => ({ ok: true }),
    injectPageProbe: async () => installPageProbe(),
    // Progresso da geracao: o content script escuta chrome.runtime.onMessage na propria pagina.
    sendMessageToTab: async (_tabId, message) => { listeners.forEach((fn) => fn(message, { tab: { id: 1 } }, () => {})); },
    keepServiceWorkerAlive: async () => {}
};
const supportMonitor = { run: async () => ({ notified: 0, simulated: true }) };

const router = createMessageRouter(mergeHandlers(
    createCardDataHandlers(deps),
    createAzureReportHandlers(deps, supportMonitor),
    createTestRunnerHandlers(deps),
    createAssistantHandlers(deps),
    createAgentHandlers(deps),
    createAiHandlers(deps),
    createScenarioHandlers(deps),
    createAuthHandlers(deps)
));

function summarize(value) {
    return JSON.parse(JSON.stringify(value ?? null, (k, v) => {
        if (k === 'base64Content' && typeof v === 'string') return `<base64 ${v.length} caracteres>`;
        if (typeof v === 'string' && v.startsWith('data:image')) return `<imagem ${v.length} caracteres>`;
        return v;
    }));
}

const runtime = {
    id: 'qualiflow-playground',
    lastError: undefined,
    getURL: (path) => `/${String(path).replace(/^\/+/, '')}`,
    openOptionsPage: () => {},
    onMessage: {
        addListener: (fn) => listeners.add(fn),
        removeListener: (fn) => listeners.delete(fn)
    },
    sendMessage(msg, cb) {
        const entry = { time: new Date(), action: msg.action, request: summarize(msg), response: null };
        messageLog.unshift(entry);
        if (messageLog.length > 150) messageLog.pop();
        notify();
        const reply = (response) => {
            entry.response = summarize(response);
            notify();
            if (cb) cb(response);
        };
        const handled = router(msg, { tab: { id: 1 } }, reply);
        if (!handled) reply({ error: `Action sem handler no playground: ${msg.action}` });
    }
};

window.chrome = {
    runtime,
    storage: { local: { get: storageGet, set: storageSet, remove: storageRemove } }
};
