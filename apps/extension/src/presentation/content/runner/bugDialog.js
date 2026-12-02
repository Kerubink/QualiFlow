/* Dialogo "Criar bug / fix": tipo (Bug ou Fix filho do PBI), rascunho por IA, campos editaveis e o que anexar.
 * Abre para um passo reprovado (openBugDialog) ou para todos os CTs reprovados da execucao (openConsolidatedFailureDialog). */
import { sendRuntimeMessage, getStorage, setStorage } from '../shared/runtime.js';
import { RuntimeActions } from '../../../contracts/runtimeActions.js';
import { escapeHtml } from '../dashboard/helpers.js';
import { S } from './state.js';
import { getEvidenceListFor } from './evidenceIndicators.js';
import { environmentInfo } from './envInfo.js';
import { probeSince } from './probeClient.js';
import { recordBug, recordFix } from './runLog.js';
import { showToast } from './toast.js';
import { buildEnvironmentText } from '../../../domain/runInsights.js';
import { formatProbeEvents } from '../../../domain/probeEvents.js';
import { SEVERITIES, buildBugReproHtml, buildBugTitle, normalizeSeverity } from '../../../domain/bugReport.js';
import {
    FAILURE_KINDS, buildConsolidatedBugHtml, buildDefaultFields, buildFailureEntry, buildTechnicalDetails,
    firstFailedStepIndex, normalizeKind, parseReproSteps, reproStepsToText, withKindPrefix
} from '../../../domain/failureReport.js';
import { failedIds } from '../../../domain/runSelection.js';
import { formatBytes } from '../../../domain/uiChecks.js';

const MAX_IMAGES = 8;
const DIALOG_ID = 'qualiflow-bug-dialog';
const timeLabel = (t) => new Date(t).toLocaleTimeString('pt-BR');

function imageEvidences(tc, stepIdx) {
    return getEvidenceListFor(tc.id, stepIdx)
        .filter((e) => String(e.type || '').startsWith('image/') && typeof e.dataUrl === 'string' && e.dataUrl.startsWith('data:'));
}

/** Falhas da execucao: um item por CT reprovado, no primeiro passo reprovado (ou no ultimo se nenhum foi marcado). */
function collectFailures() {
    const st = S.runnerState;
    const failed = failedIds(st.testCases, st.finalOutcomes);
    return st.testCases.filter((tc) => failed.has(tc.id)).map((tc) => {
        const results = st.stepResults[tc.id] || [];
        let stepIdx = firstFailedStepIndex(results);
        if (stepIdx < 0) stepIdx = Math.max(0, tc.steps.length - 1);
        const res = results[stepIdx] || {};
        return { tc, stepIdx, res, results, probe: probeSince(res.windowStart || 0), images: imageEvidences(tc, stepIdx) };
    });
}

function buildDialog(items, consolidated) {
    const first = items[0];
    const probeEvents = items.flatMap((i) => i.probe);
    const images = items.flatMap((i) => i.images).slice(0, MAX_IMAGES);
    const imagesBytes = images.reduce((sum, e) => sum + Math.round(e.dataUrl.length * 0.75), 0);
    const environmentText = buildEnvironmentText(environmentInfo());
    const probeText = formatProbeEvents(probeEvents, timeLabel);

    const entries = items.map((i, n) => buildFailureEntry({
        tc: i.tc,
        stepIndex: i.stepIdx,
        stepResults: i.results,
        actual: i.res.comment,
        environment: n === 0 ? environmentText : '',
        consoleText: formatProbeEvents(i.probe, timeLabel)
    }));
    const defaults = buildDefaultFields(entries);
    return { first, probeEvents, images, imagesBytes, environmentText, probeText, entries, defaults, consolidated };
}

function openFailureDialog(items, consolidated) {
    if (document.getElementById(DIALOG_ID) || !items.length) return;
    const st = S.runnerState;
    const d = buildDialog(items, consolidated);
    const { first, entries, defaults } = d;
    const heading = consolidated
        ? `Bug ou fix geral &middot; ${items.length} CT(s) reprovado(s)`
        : `Criar bug ou fix &middot; CT #${escapeHtml(first.tc.id)}, passo ${escapeHtml(first.tc.steps[first.stepIdx].order)}`;
    const defaultTitle = consolidated
        ? `PBI ${S.activeSession.workItemId}: ${items.length} caso(s) de teste reprovado(s)`
        : buildBugTitle(first.tc, first.tc.steps[first.stepIdx]);
    const gotDefault = consolidated ? defaults.found : (first.res.comment || '');

    const overlay = document.createElement('div');
    overlay.id = DIALOG_ID;
    overlay.className = 'qualiflow-root qualiflow-dialog-overlay qualiflow-run-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'qf-bug-title');
    overlay.innerHTML = `
      <div class="qualiflow-dialog qualiflow-dialog-sm qualiflow-dialog-surface">
        <div class="qualiflow-dialog-head">
          <span id="qf-bug-title" class="qualiflow-dialog-title">${heading}</span>
          <button type="button" id="qf-bug-close" class="qualiflow-close" aria-label="Fechar">&times;</button>
        </div>
        <div class="qualiflow-run-bug-form">
          <label class="qualiflow-run-bug-field"><span>Criar como</span>
            <select id="qf-bug-kind" class="qualiflow-select-input">${FAILURE_KINDS.map((k) => `<option value="${k.key}">${k.label}${k.key === 'fix' ? ' (filho do PBI)' : ''}</option>`).join('')}</select></label>
          <div class="qualiflow-run-bug-actions">
            <button type="button" id="qf-bug-ai" class="qualiflow-btn-inline qualiflow-btn-sm qualiflow-run-tool-btn">Preencher com IA</button>
          </div>
          <label class="qualiflow-run-bug-field"><span>Título</span>
            <input id="qf-bug-name" class="qualiflow-input-edit" type="text" value="${escapeHtml(defaultTitle)}"></label>
          <label class="qualiflow-run-bug-field" id="qf-bug-sev-row"><span>Severidade</span>
            <select id="qf-bug-sev" class="qualiflow-select-input">${SEVERITIES.map((s) => `<option value="${s.key}">${s.label}</option>`).join('')}</select></label>
          <label class="qualiflow-run-bug-field"><span>Comportamento encontrado (o que aconteceu)</span>
            <textarea id="qf-bug-got" class="qualiflow-textarea-edit" rows="3" placeholder="Descreva o que aconteceu">${escapeHtml(gotDefault)}</textarea></label>
          <div id="qf-bug-extra">
            <label class="qualiflow-run-bug-field"><span>Comportamento esperado</span>
              <textarea id="qf-bug-exp" class="qualiflow-textarea-edit" rows="2">${escapeHtml(defaults.expected)}</textarea></label>
            <label class="qualiflow-run-bug-field"><span>Como reproduzir (um passo por linha)</span>
              <textarea id="qf-bug-steps" class="qualiflow-textarea-edit" rows="4">${escapeHtml(reproStepsToText(defaults.reproSteps))}</textarea></label>
            <label class="qualiflow-run-bug-field"><span>Detalhes técnicos (opcional)</span>
              <textarea id="qf-bug-tech" class="qualiflow-textarea-edit" rows="2" placeholder="Endpoint, tela, erro observado..."></textarea></label>
          </div>
          <fieldset class="qualiflow-run-bug-include">
            <legend>Incluir</legend>
            <label><input type="checkbox" id="qf-bug-env" checked> Ambiente (URL, navegador, sistema, janela)</label>
            <label><input type="checkbox" id="qf-bug-probe" ${d.probeEvents.length ? 'checked' : 'disabled'}> Erros de console e rede durante o passo (${d.probeEvents.length})</label>
            <label><input type="checkbox" id="qf-bug-img" ${d.images.length ? 'checked' : 'disabled'}> Anexar imagens (${d.images.length}${d.images.length ? `, ${formatBytes(d.imagesBytes)}` : ''})</label>
          </fieldset>
          <div id="qf-bug-msg" class="qualiflow-run-ev-msg" role="status" aria-live="polite"></div>
          <div class="qualiflow-run-bug-actions">
            <button type="button" id="qf-bug-cancel" class="qualiflow-btn-inline qualiflow-btn-sm qualiflow-run-tool-btn">Cancelar</button>
            <button type="button" id="qf-bug-submit" class="qualiflow-btn-inline qualiflow-btn-danger">Criar bug</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const $ = (sel) => overlay.querySelector(sel);
    let busy = false;
    const setMsg = (text, isError = false) => {
        $('#qf-bug-msg').textContent = text;
        $('#qf-bug-msg').classList.toggle('is-error', isError);
    };
    const close = () => { document.removeEventListener('keydown', onKey, true); overlay.remove(); };
    const onKey = (e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    $('#qf-bug-close').onclick = () => { if (!busy) close(); };
    $('#qf-bug-cancel').onclick = () => { if (!busy) close(); };

    const kind = () => normalizeKind($('#qf-bug-kind').value);
    // Passos, esperado e detalhes tecnicos aparecem para o Fix e para o relatorio geral; a severidade so existe no Bug.
    const syncKind = () => {
        const k = kind();
        $('#qf-bug-extra').hidden = !(k === 'fix' || consolidated);
        $('#qf-bug-sev-row').hidden = k === 'fix';
        $('#qf-bug-submit').textContent = k === 'fix' ? 'Criar fix' : 'Criar bug';
        $('#qf-bug-name').value = withKindPrefix(k, $('#qf-bug-name').value) || $('#qf-bug-name').value;
    };
    // Preferencias vem do storage (assincrono): nunca sobrescrevem o que o QA ja escolheu.
    let severityTouched = false;
    let kindTouched = false;
    $('#qf-bug-sev').addEventListener('change', () => { severityTouched = true; });
    $('#qf-bug-kind').addEventListener('change', () => { kindTouched = true; setStorage({ runnerFailureKind: kind() }); syncKind(); });
    getStorage(['runnerBugSeverity', 'runnerFailureKind'], (s) => {
        if (!severityTouched) $('#qf-bug-sev').value = normalizeSeverity(s.runnerBugSeverity) || 'medium';
        if (!kindTouched) { $('#qf-bug-kind').value = normalizeKind(s.runnerFailureKind); syncKind(); }
    });
    syncKind();
    $('#qf-bug-name').focus();

    // --- Rascunho por IA (provedor das configuracoes) ---
    $('#qf-bug-ai').onclick = () => {
        if (busy) return;
        busy = true;
        $('#qf-bug-ai').disabled = true;
        $('#qf-bug-submit').disabled = true;
        setMsg('Gerando rascunho com IA...');
        sendRuntimeMessage({
            action: RuntimeActions.DRAFT_FAILURE_REPORT,
            kind: kind(),
            workItemId: S.activeSession.workItemId,
            failures: entries
        }, (reply) => {
            busy = false;
            $('#qf-bug-ai').disabled = false;
            $('#qf-bug-submit').disabled = false;
            const report = reply?.report;
            if (!report) { setMsg(`Erro ao gerar rascunho: ${reply?.error || 'sem resposta'}`, true); return; }
            $('#qf-bug-name').value = withKindPrefix(kind(), report.title) || $('#qf-bug-name').value;
            if (!severityTouched) $('#qf-bug-sev').value = normalizeSeverity(report.severity) || 'medium';
            $('#qf-bug-got').value = report.foundBehavior;
            $('#qf-bug-exp').value = report.expectedBehavior;
            $('#qf-bug-steps').value = reproStepsToText(report.reproSteps);
            $('#qf-bug-tech').value = report.technicalDetails;
            setMsg('Rascunho gerado por IA: revise antes de criar.');
        });
    };

    // --- Criacao ---
    $('#qf-bug-submit').onclick = () => {
        if (busy) return;
        const k = kind();
        const title = $('#qf-bug-name').value.trim();
        if (!title) { setMsg('Informe um título.', true); return; }
        const severity = $('#qf-bug-sev').value;
        const severityLabel = SEVERITIES.find((s) => s.key === severity)?.label;
        const got = $('#qf-bug-got').value;
        const environment = $('#qf-bug-env').checked ? d.environmentText : '';
        const probeText = $('#qf-bug-probe').checked ? d.probeText : '';
        const useImages = $('#qf-bug-img').checked;
        const attachments = useImages
            ? d.images.map((e) => ({ fileName: e.name, base64Content: e.dataUrl.slice(e.dataUrl.indexOf(',') + 1) }))
            : [];
        if (!consolidated) first.res.comment = got; // mantem o texto no passo

        const byKind = {
            fix: () => ({
                action: RuntimeActions.CREATE_FIX,
                title,
                workItemId: S.activeSession.workItemId,
                foundBehavior: got,
                expectedBehavior: $('#qf-bug-exp').value,
                technicalDetails: buildTechnicalDetails({ technical: $('#qf-bug-tech').value, failures: entries, environment, probeText }),
                reproSteps: parseReproSteps($('#qf-bug-steps').value),
                attachments
            }),
            bug: () => ({
                action: RuntimeActions.CREATE_BUG,
                title,
                comment: consolidated
                    ? buildConsolidatedBugHtml({
                        severityLabel, found: got, expected: $('#qf-bug-exp').value,
                        reproSteps: parseReproSteps($('#qf-bug-steps').value),
                        technical: buildTechnicalDetails({ technical: $('#qf-bug-tech').value, failures: entries, environment, probeText })
                    })
                    : buildBugReproHtml({
                        tc: first.tc, stepIndex: first.stepIdx, comment: got, steps: st.stepResults[first.tc.id], severityLabel,
                        environment: environment ? buildEnvironmentText(environmentInfo()) : '',
                        probeText: probeText ? formatProbeEvents(first.probe, timeLabel) : '',
                        evidenceNames: useImages ? d.images.map((e) => e.name) : []
                    }),
                testCaseId: consolidated ? null : first.tc.id,
                workItemId: S.activeSession.workItemId,
                severity,
                attachments
            })
        };

        busy = true;
        $('#qf-bug-submit').disabled = true;
        $('#qf-bug-ai').disabled = true;
        $('#qf-bug-submit').textContent = 'Criando...';
        setMsg('');
        setStorage({ runnerBugSeverity: severity, runnerFailureKind: k });

        sendRuntimeMessage(byKind[k](), (reply) => {
            busy = false;
            const createdId = k === 'fix' ? reply?.fixId : reply?.bugId;
            if (createdId) {
                const tcIds = items.map((i) => i.tc.id);
                if (k === 'fix') recordFix(createdId, tcIds); else recordBug(createdId, tcIds[0]);
                close();
                showToast(
                    k === 'fix' ? `Fix #${createdId} criado como filho do PBI.` : `Bug #${createdId} criado e vinculado ao PBI.`,
                    { kind: 'success' }
                );
                if (reply.attachmentErrors && reply.attachmentErrors.length) {
                    showToast(`${reply.attachmentErrors.length} anexo(s) não foram enviados.`, { kind: 'warn' });
                }
            } else {
                $('#qf-bug-submit').disabled = false;
                $('#qf-bug-ai').disabled = false;
                syncKind();
                setMsg(`Erro ao criar ${k === 'fix' ? 'fix' : 'bug'}: ${reply?.error || 'sem resposta'}`, true);
            }
        });
    };
}

export function openBugDialog({ tc, stepIdx }) {
    const st = S.runnerState;
    const results = st.stepResults[tc.id] || [];
    const res = results[stepIdx] || {};
    openFailureDialog([{
        tc, stepIdx, res, results, probe: probeSince(res.windowStart || 0), images: imageEvidences(tc, stepIdx)
    }], false);
}

/** Um unico bug ou fix condensando todos os CTs reprovados da execucao (usado antes de encerrar a sessao). */
export function openConsolidatedFailureDialog() {
    openFailureDialog(collectFailures(), true);
}
