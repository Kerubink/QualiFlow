/* Dialogo "Criar bug" da validacao de deploy: abre a partir de um item reprovado, vincula ao card e anexa as evidencias. */
import { escapeHtml } from '../dashboard/helpers.js';
import { sendRuntimeMessage } from '../shared/runtime.js';
import { RuntimeActions } from '../../../contracts/runtimeActions.js';
import { D, updateSession } from './deployStore.js';
import { environmentInfo } from './envInfo.js';
import { consoleText } from './deployChat.js';
import { showToast } from './toast.js';
import { SEVERITIES, normalizeSeverity } from '../../../domain/bugReport.js';
import { buildEnvironmentText } from '../../../domain/runInsights.js';
import { addBugToCheck, buildBugHtml, environmentLabel, setCheckStatus } from '../../../domain/deployValidation.js';

const DIALOG_ID = 'qualiflow-deploy-bug';
const MAX_IMAGES = 8;

export function openDeployBugDialog(checkId) {
    const s = D.session;
    const check = s?.checks.find((c) => c.id === checkId);
    if (!check || document.getElementById(DIALOG_ID)) return;
    const images = check.evidences.filter((e) => e.dataUrl && /^data:image\//.test(e.dataUrl)).slice(0, MAX_IMAGES);
    const consoleLog = consoleText();
    const linkable = s.cards.filter((c) => c.id);
    const defaultCard = linkable.find((c) => c.ref === check.cardRef)?.id || (linkable.length === 1 ? linkable[0].id : '');
    const sev = normalizeSeverity(check.priority) || 'medium';

    const overlay = document.createElement('div');
    overlay.id = DIALOG_ID;
    overlay.className = 'qualiflow-root qualiflow-dialog-overlay qualiflow-run-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'qf-dv-bug-title');
    overlay.innerHTML = `
      <div class="qualiflow-dialog qualiflow-dialog-sm qualiflow-dialog-surface">
        <div class="qualiflow-dialog-head">
          <span id="qf-dv-bug-title" class="qualiflow-dialog-title">Criar bug &middot; ${escapeHtml(environmentLabel(s.environment))}</span>
          <button type="button" id="qf-dv-close" class="qualiflow-close" aria-label="Fechar">&times;</button>
        </div>
        <div class="qualiflow-run-bug-form">
          <label class="qualiflow-run-bug-field"><span>Título</span>
            <input id="qf-dv-name" class="qualiflow-input-edit" type="text" value="${escapeHtml(`[BUG] [${environmentLabel(s.environment)}] ${check.title}`.slice(0, 200))}"></label>
          <label class="qualiflow-run-bug-field"><span>Severidade</span>
            <select id="qf-dv-sev" class="qualiflow-select-input">${SEVERITIES.map((v) => `<option value="${v.key}"${v.key === sev ? ' selected' : ''}>${v.label}</option>`).join('')}</select></label>
          <label class="qualiflow-run-bug-field"><span>Vincular ao card</span>
            <select id="qf-dv-card" class="qualiflow-select-input"><option value="">Sem vínculo</option>${linkable.map((c) => `<option value="${escapeHtml(c.id)}"${c.id === defaultCard ? ' selected' : ''}>#${escapeHtml(c.id)} ${escapeHtml(c.title.slice(0, 60))}</option>`).join('')}</select></label>
          <label class="qualiflow-run-bug-field"><span>Comportamento encontrado</span>
            <textarea id="qf-dv-got" class="qualiflow-textarea-edit" rows="3" placeholder="Descreva o que aconteceu">${escapeHtml(check.notes)}</textarea></label>
          <label class="qualiflow-run-bug-field"><span>Comportamento esperado</span>
            <textarea id="qf-dv-exp" class="qualiflow-textarea-edit" rows="2">${escapeHtml(check.expected)}</textarea></label>
          <label class="qualiflow-run-bug-field"><span>Como reproduzir (um passo por linha)</span>
            <textarea id="qf-dv-steps" class="qualiflow-textarea-edit" rows="3">${escapeHtml(check.steps.join('\n'))}</textarea></label>
          <fieldset class="qualiflow-run-bug-include"><legend>Incluir</legend>
            <label><input type="checkbox" id="qf-dv-env" checked> Ambiente (URL, navegador, sistema, janela)</label>
            <label><input type="checkbox" id="qf-dv-console" ${consoleLog ? 'checked' : 'disabled'}> Erros de console e rede capturados</label>
            <label><input type="checkbox" id="qf-dv-img" ${images.length ? 'checked' : 'disabled'}> Anexar evidências (${images.length})</label>
          </fieldset>
          <div id="qf-dv-msg" class="qualiflow-run-ev-msg" role="status" aria-live="polite"></div>
          <div class="qualiflow-run-bug-actions">
            <button type="button" id="qf-dv-cancel" class="qualiflow-btn-inline qualiflow-btn-sm qualiflow-run-tool-btn">Cancelar</button>
            <button type="button" id="qf-dv-submit" class="qualiflow-btn-inline qualiflow-btn-danger">Criar bug</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const $ = (sel) => overlay.querySelector(sel);
    const close = () => overlay.remove();
    const setMsg = (t, bad = false) => { $('#qf-dv-msg').textContent = t; $('#qf-dv-msg').classList.toggle('is-error', bad); };
    $('#qf-dv-close').addEventListener('click', close);
    $('#qf-dv-cancel').addEventListener('click', close);
    overlay.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    $('#qf-dv-name').focus();

    $('#qf-dv-submit').addEventListener('click', () => {
        const title = $('#qf-dv-name').value.trim();
        const found = $('#qf-dv-got').value.trim();
        if (!title) { setMsg('Informe o título do bug.', true); return; }
        if (!found) { setMsg('Descreva o comportamento encontrado.', true); return; }
        const steps = $('#qf-dv-steps').value.split('\n').map((x) => x.trim()).filter(Boolean);
        const envText = $('#qf-dv-env').checked ? buildEnvironmentText(environmentInfo()) : '';
        const comment = buildBugHtml(D.session, check, { found, expected: $('#qf-dv-exp').value.trim(), steps, environment: [envText, $('#qf-dv-console').checked ? `Console:\n${consoleLog}` : ''].filter(Boolean).join('\n\n') });
        const attachments = $('#qf-dv-img').checked
            ? images.map((e) => ({ fileName: e.name, base64Content: e.dataUrl.slice(e.dataUrl.indexOf(',') + 1) }))
            : [];
        $('#qf-dv-submit').disabled = true;
        $('#qf-dv-submit').textContent = 'Criando...';
        setMsg('');
        sendRuntimeMessage({
            action: RuntimeActions.CREATE_BUG, title, comment, testCaseId: null, workItemId: $('#qf-dv-card').value || null,
            severity: $('#qf-dv-sev').value, attachments
        }, (reply) => {
            if (!reply?.bugId) {
                $('#qf-dv-submit').disabled = false;
                $('#qf-dv-submit').textContent = 'Criar bug';
                setMsg(`Erro ao criar o bug: ${reply?.error || 'sem resposta'}`, true);
                return;
            }
            let next = addBugToCheck(D.session, checkId, { id: reply.bugId, title });
            if (check.status !== 'failed') next = setCheckStatus(next, checkId, 'failed');
            updateSession(next);
            document.dispatchEvent(new CustomEvent('qualiflow:deploy-rerender'));
            close();
            showToast(`Bug #${reply.bugId} criado.`, { kind: 'success' });
            if (reply.attachmentErrors?.length) showToast(`${reply.attachmentErrors.length} anexo(s) não foram enviados.`, { kind: 'warn' });
        });
    });
}
