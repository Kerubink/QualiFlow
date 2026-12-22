// Service worker (MV3): so faz o wiring. Regras vivem em application/domain; adaptadores em infrastructure.
import { createPeriodicAlarm } from '../../infrastructure/browser/alarms.js';
import { createContainer } from './container.js';
import { createMessageRouter, mergeHandlers } from './router.js';
import { createAiHandlers } from './handlers/ai.js';
import { createAuthHandlers } from './handlers/auth.js';
import { createAzureReportHandlers } from './handlers/azureReports.js';
import { createSprintEstimationHandlers } from './handlers/sprintEstimation.js';
import { createCardDataHandlers } from './handlers/cardData.js';
import { createScenarioHandlers } from './handlers/scenarios.js';
import { createTestRunnerHandlers } from './handlers/testRunner.js';
import { createAssistantHandlers } from './handlers/assistant.js';
import { createDeployValidationHandlers } from './handlers/deployValidation.js';
import { createAgentHandlers } from './handlers/agent.js';
import { createHubHandlers } from './handlers/hub.js';

const SUPPORT_MONITOR_ALARM_NAME = 'qualiflow-support-status-monitor';
const SUPPORT_MONITOR_INTERVAL_MINUTES = 5;

const HUB_POLL_ALARM_NAME = 'qualiflow-hub-poll';
const HUB_POLL_INTERVAL_MINUTES = 0.5;

const { deps, supportMonitor, hubPoller } = createContainer();

function ensureSupportMonitorAlarm() {
    createPeriodicAlarm(SUPPORT_MONITOR_ALARM_NAME, SUPPORT_MONITOR_INTERVAL_MINUTES);
    createPeriodicAlarm(HUB_POLL_ALARM_NAME, HUB_POLL_INTERVAL_MINUTES);
}

chrome.runtime.onInstalled.addListener(() => {
    ensureSupportMonitorAlarm();
    void supportMonitor.run();
});

chrome.runtime.onStartup.addListener(() => {
    ensureSupportMonitorAlarm();
});

chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm?.name === HUB_POLL_ALARM_NAME) void hubPoller.run();
    if (alarm?.name === SUPPORT_MONITOR_ALARM_NAME) void supportMonitor.run();
});

ensureSupportMonitorAlarm();

const handlers = mergeHandlers(
    createCardDataHandlers(deps),
    createAzureReportHandlers(deps, supportMonitor),
    createSprintEstimationHandlers(deps),
    createTestRunnerHandlers(deps),
    createAssistantHandlers(deps),
    createDeployValidationHandlers(deps),
    createAgentHandlers(deps),
    createHubHandlers(deps),
    createAiHandlers(deps),
    createScenarioHandlers(deps),
    createAuthHandlers(deps)
);

chrome.runtime.onMessage.addListener(createMessageRouter(handlers));
