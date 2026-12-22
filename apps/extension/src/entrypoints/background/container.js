// Composition root do service worker: liga as portas da camada de aplicacao aos adaptadores
// reais de infrastructure. E o unico lugar do background que conhece implementacoes concretas.
import * as azure from '../../infrastructure/boards/azure.js';
import * as jira from '../../infrastructure/boards/jira.js';
import * as gemini from '../../infrastructure/ai/gemini.js';
import * as groq from '../../infrastructure/ai/groq.js';
import * as copilot from '../../infrastructure/ai/copilot.js';
import * as failureDraft from '../../infrastructure/ai/failureDraft.js';
import * as estimateSuggest from '../../infrastructure/ai/estimateSuggest.js';
import * as assistant from '../../infrastructure/ai/assistant.js';
import * as deployAi from '../../infrastructure/ai/deployValidation.js';
import * as agent from '../../infrastructure/ai/agent.js';
import * as scenarioGateway from '../../infrastructure/ai/scenarioGateway.js';
import * as authClient from '../../infrastructure/backend/authClient.js';
import * as hub from '../../infrastructure/hub/hubClient.js';
import { sendSupportStatusWebhook } from '../../infrastructure/backend/supportWebhook.js';
import { keepServiceWorkerAlive, sendMessageToTab } from '../../infrastructure/browser/runtimeMessaging.js';
import { getLocalStorage, setLocalStorage } from '../../infrastructure/browser/storage.js';
import { captureActiveTab, openTab } from '../../infrastructure/browser/tabs.js';
import { emulateViewport } from '../../infrastructure/browser/emulation.js';
import { injectPageProbe } from '../../infrastructure/browser/pageProbe.js';
import { getSettings, saveSettings } from '../../infrastructure/persistence/settingsRepository.js';
import { createSupportMonitor } from '../../application/supportMonitor.js';
import { takePendingUsage, restoreUsage } from '../../infrastructure/usage/usageLog.js';
import { createHubPoller } from '../../application/hubBridge.js';

export function createContainer() {
    const ai = { ...gemini, ...groq, ...copilot, ...failureDraft, ...estimateSuggest, ...assistant, ...deployAi, ...agent };

    const deps = {
        getSettings,
        saveSettings,
        azure,
        jira,
        ai,
        scenarioGateway,
        authClient,
        hub,
        usageLog: { take: takePendingUsage, restore: restoreUsage },
        storage: { get: getLocalStorage, set: setLocalStorage },
        openTab,
        captureActiveTab,
        emulateViewport,
        injectPageProbe,
        sendMessageToTab,
        keepServiceWorkerAlive
    };

    const supportMonitor = createSupportMonitor({
        getSettings,
        storage: { get: getLocalStorage, set: setLocalStorage },
        azure,
        sendWebhook: sendSupportStatusWebhook
    });

    const hubPoller = createHubPoller(deps);

    return { deps, supportMonitor, hubPoller };
}
