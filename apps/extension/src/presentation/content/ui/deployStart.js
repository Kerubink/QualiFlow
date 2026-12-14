/*
 * Inicio da validacao de deploy, no modal do Azure (como o "Run (Target)" do runner): o QA cola a lista de cards, escolhe o
 * ambiente e o projeto alvo entre os cadastrados em Configuracoes > Test Runner (URLs). Guarda o pedido em
 * `deployPendingStart` e abre a pagina alvo, onde a janela do runner assume e monta o plano.
 */
import { getStorage, setStorage } from '../shared/runtime.js';
import { escapeHtml } from '../dashboard/helpers.js';
import { ENVIRONMENTS, guessEnvironment, parseCardList } from '../../../domain/deployValidation.js';

const PAGE_ID = 'qualiflow-page-deploy';
const draft = { environment: 'auto', version: '', list: '', notes: '' };

export function renderDeployStart() {
    const page = document.getElementById(PAGE_ID);
    if (!page) return;
    page.innerHTML = `
        <div class="qualiflow-ui-runner-panel qualiflow-deploy-start">
            <div class="qualiflow-run-heading-rule">Validação de Deploy</div>
            <p class="qualiflow-run-lead">Cole os cards do deploy e escolha o ambiente alvo. A IA monta o plano e você valida card a card na página do sistema.</p>
            <label class="qualiflow-run-bug-field"><span>Cards do deploy (um por linha: número, link do card ou só o título)</span>
                <textarea id="qf-ds-list" class="qualiflow-textarea-edit" rows="8" placeholder="12345 - Filtro de pedidos&#10;12346&#10;https://dev.azure.com/org/proj/_workitems/edit/12347&#10;Ajuste visual no rodapé">${escapeHtml(draft.list)}</textarea></label>
            <div id="qf-ds-count" class="qualiflow-hub-muted" aria-live="polite"></div>
            <div class="qualiflow-deploy-row">
                <label class="qualiflow-run-bug-field"><span>Ambiente</span>
                    <select id="qf-ds-env" class="qualiflow-select-input">
                        <option value="auto">Detectar pelo endereço</option>
                        ${ENVIRONMENTS.map((e) => `<option value="${e.key}">${e.label}</option>`).join('')}
                    </select></label>
                <label class="qualiflow-run-bug-field"><span>Versão / release (opcional)</span>
                    <input id="qf-ds-version" class="qualiflow-input-edit" type="text" placeholder="ex.: 2.14.0" value="${escapeHtml(draft.version)}"></label>
            </div>
            <label class="qualiflow-run-bug-field"><span>Observações para a IA (opcional)</span>
                <textarea id="qf-ds-notes" class="qualiflow-textarea-edit" rows="2" placeholder="ex.: foco no checkout; usuário de teste: qa@exemplo.com">${escapeHtml(draft.notes)}</textarea></label>
            <div class="qualiflow-run-heading-rule">Selecionar alvo</div>
            <div id="qf-ds-error" class="qualiflow-error-box" role="alert" hidden></div>
            <div id="qf-ds-targets" class="qualiflow-run-target-list" aria-live="polite"><div class="qualiflow-loading">Carregando projetos...</div></div>
        </div>`;
    const $ = (id) => page.querySelector(`#${id}`);
    $('qf-ds-env').value = draft.environment;
    const sync = () => {
        draft.list = $('qf-ds-list').value;
        draft.environment = $('qf-ds-env').value;
        draft.version = $('qf-ds-version').value;
        draft.notes = $('qf-ds-notes').value;
        const { cards, truncated } = parseCardList(draft.list);
        const withId = cards.filter((c) => c.id).length;
        $('qf-ds-count').textContent = cards.length
            ? `${cards.length} card(s) detectado(s): ${withId} com número do board, ${cards.length - withId} só com texto.${truncated ? ' Só os 25 primeiros serão usados.' : ''}`
            : '';
    };
    page.oninput = sync; // a pagina persiste entre aberturas: atribuir evita acumular ouvintes
    page.onchange = sync;
    sync();

    getStorage(['runnerProjects'], (data) => {
        const targets = $('qf-ds-targets');
        const projects = data.runnerProjects || [];
        targets.innerHTML = '';
        if (!projects.length) {
            targets.innerHTML = '<div class="qualiflow-error-box" role="alert">Nenhum projeto alvo cadastrado. Vá em Configurações &gt; Test Runner (URLs).</div>';
            return;
        }
        projects.forEach((p) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'qualiflow-card qualiflow-card-raised qualiflow-card-interactive qualiflow-run-target-btn';
            btn.innerHTML = `<span class="qualiflow-run-target-name">${escapeHtml(p.name)}</span><span class="qualiflow-run-target-url">${escapeHtml(p.url)}</span>`;
            btn.addEventListener('click', () => {
                sync();
                const err = $('qf-ds-error');
                if (!parseCardList(draft.list).cards.length) {
                    err.textContent = 'Cole ao menos um card antes de escolher o alvo.';
                    err.hidden = false;
                    $('qf-ds-list').focus();
                    return;
                }
                err.hidden = true;
                const environment = draft.environment === 'auto' ? guessEnvironment(p.url) : draft.environment;
                setStorage({ deployPendingStart: { ...draft, environment, projectName: p.name, url: p.url, timestamp: Date.now() } }, () => {
                    window.open(p.url, '_blank');
                });
            });
            targets.appendChild(btn);
        });
    });
}
