/* Entrypoint do runner - injetado pelo QualiFlow nas URLs-alvo configuradas (<all_urls>). */
import { getStorage, removeStorage } from '../shared/runtime.js';
import { injectDisabledRunnerFAB, injectMinimalRunnerFAB } from './fab.js';
import { startAutofill } from './autofill.js';
import { initPauseGuard } from './pauseGuard.js';
import { enableCssDebug } from './cssDebug.js';
import { S } from './state.js';
import { initRunStore } from './runStore.js';
import { initShortcuts } from './shortcuts.js';
import { initAlerts } from './alerts.js';
import { initPerfObservers } from './uiTools.js';
import { isPerfAutoStored, startPerfAutoLog } from './perfLog.js';
import { initDeployStore } from './deployStore.js';
import { applyPendingStart } from './deployView.js';
import { openRunnerWindow } from './runnerWindow.js';
import { initAgentResume } from './agentController.js';

const PENDING_MAX_AGE_MS = 15 * 60 * 1000;

/** O QA iniciou a validacao no Azure e escolheu este projeto: abre a janela de deploy com a lista ja preenchida. */
function openPendingDeploy(pending, project) {
    if (!pending || Date.now() - (pending.timestamp || 0) > PENDING_MAX_AGE_MS || !String(pending.url || '').startsWith(project.url)) return;
    removeStorage('deployPendingStart');
    applyPendingStart(pending);
    openRunnerWindow({ mode: 'deploy' });
}

function bootstrap() {
    // Azure DevOps usa o dashboard/FAB do content principal.
    if (window.location.hostname.includes('dev.azure.com') || window.location.hostname.includes('visualstudio.com')) return;

    getStorage(['runnerProjects', 'runnerEnabled', 'runnerAutofill', 'runnerCssDebug', 'runnerProbe', 'runnerAlerts', 'runnerPerfAuto', 'deployPendingStart'], (data) => {
        if (data.runnerEnabled === false) {
            injectDisabledRunnerFAB();
            return;
        }
        const projects = data.runnerProjects || [];
        const currentUrl = window.location.href;
        const matchedProject = projects.find(p => currentUrl.startsWith(p.url));
        if (matchedProject) {
            injectMinimalRunnerFAB();
            initAgentResume(); // retoma o agente se a acao anterior recarregou a pagina
            initPauseGuard();
            S.probeEnabled = data.runnerProbe !== false;
            S.alertsEnabled = data.runnerAlerts !== false;
            initRunStore();
            initDeployStore();
            openPendingDeploy(data.deployPendingStart, matchedProject);
            initShortcuts();
            initAlerts();
            initPerfObservers();
            if (isPerfAutoStored(data)) startPerfAutoLog();
            if (data.runnerAutofill !== false) startAutofill();
            if (data.runnerCssDebug === true) enableCssDebug();
        }
    });
}

bootstrap();
