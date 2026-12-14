import { openRunnerWindow } from './runnerWindow.js';

function bindActivate(el, handler) {
    el.addEventListener('click', handler);
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handler(e);
        }
    });
}

export function injectDisabledRunnerFAB() {
    if (document.getElementById('qualiflow-fab-container')) return;

    const fabContainer = document.createElement('div');
    fabContainer.id = 'qualiflow-fab-container';
    fabContainer.className = 'qualiflow-root qualiflow-fab-runner-only';

    const mainFabIcon = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3 3v18h18M18 17V9M13 17V5M8 17v-3"></path></svg>`;
    const runIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 010 1.972l-11.54 6.347c-.75.412-1.667-.13-1.667-.986V5.653z"></path></svg>`;

    fabContainer.innerHTML = `
      <div id="qualiflow-fab-run" class="qualiflow-fab-sub is-disabled" role="button" tabindex="0" aria-disabled="true" aria-label="Executar Testes (indisponível no momento)" title="Executar Testes (indisponível no momento)">
        ${runIcon}
      </div>
      <div id="qualiflow-fab-main" role="button" tabindex="0" aria-label="QualiFlow Tools" title="QualiFlow Tools">
                    ${mainFabIcon}
      </div>
    `;
    document.body.appendChild(fabContainer);
    bindActivate(document.getElementById('qualiflow-fab-run'), () => {
        alert('Runner indisponível no momento.');
    });
}

// ─── FAB ────────────────────────────────────────────────────────────────

export function injectMinimalRunnerFAB() {
    if (document.getElementById('qualiflow-fab-container')) return;

    const fabContainer = document.createElement('div');
    fabContainer.id = 'qualiflow-fab-container';
    fabContainer.className = 'qualiflow-root qualiflow-fab-runner-only';

    const mainFabIcon = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3 3v18h18M18 17V9M13 17V5M8 17v-3"></path></svg>`;
    const runIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 010 1.972l-11.54 6.347c-.75.412-1.667-.13-1.667-.986V5.653z"></path></svg>`;
    const deployIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 00-2.91-.09z"></path><path d="M12 15l-3-3a22 22 0 012-3.95A12.88 12.88 0 0122 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 01-4 2z"></path><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"></path></svg>`;

    fabContainer.innerHTML = `
      <div id="qualiflow-fab-run" class="qualiflow-fab-sub" role="button" tabindex="0" aria-label="Executar Testes" title="Executar Testes">
        ${runIcon}
      </div>
      <div id="qualiflow-fab-deploy" class="qualiflow-fab-sub" role="button" tabindex="0" aria-label="Validação de deploy" title="Validação de deploy">
        ${deployIcon}
      </div>
      <div id="qualiflow-fab-main" role="button" tabindex="0" aria-label="QualiFlow Tools" title="QualiFlow Tools">
                    ${mainFabIcon}
      </div>
    `;
    document.body.appendChild(fabContainer);
    bindActivate(document.getElementById('qualiflow-fab-run'), () => openRunnerWindow({ mode: 'runner' }));
    bindActivate(document.getElementById('qualiflow-fab-deploy'), () => openRunnerWindow({ mode: 'deploy' }));
}
