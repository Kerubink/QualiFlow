// Exportar / importar CTs em JSON (formato em domain/testCaseExchange.js; guia em docs/TESTCASES_JSON.md).
import { state } from '../state.js';
import { buildExport, buildTemplate, exportFileName, mergeImported, MAX_IMPORT_CHARS, parseTestCases, templateFileName } from '../../../domain/testCaseExchange.js';
import { htmlToPlainText } from '../shared/htmlToText.js';
import { syncCopyFlowButtons } from './copyButtons.js';
import { renderScenarios } from './render.js';

const byId = (id) => document.getElementById(id);

function flash(message, isError = false) {
    const el = byId('qualiflow-exchange-feedback');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('qualiflow-u-success', !isError);
    el.classList.toggle('qualiflow-u-danger', isError);
    el.classList.remove('qualiflow-hidden');
    setTimeout(() => el.classList.add('qualiflow-hidden'), 3500);
}

function setStatus(lines, isError = false) {
    const el = byId('qualiflow-import-status');
    if (!el) return;
    el.replaceChildren(...lines.map((line) => {
        const row = document.createElement('div');
        row.textContent = line;
        if (isError) row.classList.add('qualiflow-u-danger');
        return row;
    }));
}

function currentExport() {
    return JSON.stringify(buildExport(state.currentWorkItemData, state.currentScenarios), null, 2);
}

function download(fileName, content) {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function onExport() {
    if (!state.currentScenarios?.length) return flash('Nada para exportar: gere ou importe CTs antes.', true);
    download(exportFileName(state.currentWorkItemData), currentExport());
    flash(`✔ ${state.currentScenarios.length} CT(s) exportado(s)`);
}

// Modelo com as regras de escrita e, se ha card aberto, o texto dele: serve para um chat sem skills nem contexto.
function templateData() {
    const card = state.currentWorkItemData;
    const forTemplate = card?.id
        ? { ...card, description: htmlToPlainText(card.description || ''), acceptance_criteria: htmlToPlainText(card.acceptance_criteria || '') }
        : null;
    return { card: forTemplate, json: JSON.stringify(buildTemplate(forTemplate), null, 2) };
}

function onTemplateDownload() {
    const { card, json } = templateData();
    download(templateFileName(card), json);
    setStatus([`✔ Modelo baixado${card ? ` com o contexto do card #${card.id}` : ''}. Envie-o a uma IA/colega, peça para preencher e importe de volta.`]);
}

async function onCopy() {
    if (!state.currentScenarios?.length) return flash('Nada para copiar: gere ou importe CTs antes.', true);
    try {
        await navigator.clipboard.writeText(currentExport());
        flash('✔ JSON copiado');
    } catch {
        flash('Nao foi possivel copiar; use Exportar JSON.', true);
    }
}

function applyImport() {
    const text = byId('qualiflow-import-text').value;
    const parsed = parseTestCases(text);
    if (!parsed.ok) return setStatus([...parsed.errors], true);
    if (!state.currentWorkItemData?.id) return setStatus(['Abra um card do board antes de importar.'], true);

    const mode = document.querySelector('input[name="qualiflow-import-mode"]:checked')?.value === 'append' && state.currentScenarios?.length ? 'append' : 'replace';
    const scenarios = mergeImported(state.currentScenarios, parsed.testCases, mode);
    const keepCoverage = mode === 'append' && state.currentCoverageData && !Array.isArray(state.currentCoverageData);
    const coverage = keepCoverage
        ? { ...state.currentCoverageData, test_cases: scenarios, total_tests: scenarios.length }
        : { total_tests: scenarios.length, test_cases: scenarios, coverage_analysis: { rtm_matrix: [], insights: '', coverage_score: '' } };

    state.currentCopyContext = null;
    syncCopyFlowButtons();
    byId('qualiflow-col-scenarios')?.classList.remove('qualiflow-hidden');
    renderScenarios(coverage, { showRtm: true });
    if (!keepCoverage) byId('qualiflow-col-rtm')?.classList.add('qualiflow-hidden'); // sem criterios mapeados, nao ha RTM a mostrar

    const lines = [`✔ ${parsed.testCases.length} CT(s) importado(s) (${mode === 'append' ? 'adicionados aos atuais' : 'substituindo os atuais'}). Edite e salve.`];
    const fromId = parsed.workItem?.id;
    if (fromId && String(fromId) !== String(state.currentWorkItemData.id)) lines.push(`Aviso: o arquivo foi exportado do card #${fromId}; importado no #${state.currentWorkItemData.id}.`);
    lines.push(...parsed.errors.map((error) => `Ignorado: ${error}`));
    lines.push(...parsed.warnings.slice(0, 6), ...(parsed.warnings.length > 6 ? [`…e mais ${parsed.warnings.length - 6} aviso(s).`] : []));
    setStatus(lines);
    byId('qualiflow-import-text').value = '';
}

async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_CHARS) return setStatus(['Arquivo grande demais para importar.'], true);
    byId('qualiflow-import-text').value = await file.text();
    setStatus([`Arquivo "${file.name}" carregado. Clique em Importar.`]);
}

export function setupTestCaseExchange() {
    const toggle = byId('btn-import-json');
    const panel = byId('qualiflow-import-panel');
    if (!toggle || !panel || toggle.dataset.bound) return;
    toggle.dataset.bound = '1';
    const setOpen = (open) => {
        panel.classList.toggle('qualiflow-hidden', !open);
        toggle.setAttribute('aria-expanded', String(open));
    };
    toggle.addEventListener('click', () => setOpen(panel.classList.contains('qualiflow-hidden')));
    byId('qualiflow-import-close')?.addEventListener('click', () => setOpen(false));
    byId('qualiflow-import-pick')?.addEventListener('click', () => byId('qualiflow-import-file')?.click());
    byId('qualiflow-import-file')?.addEventListener('change', onFile);
    byId('qualiflow-import-run')?.addEventListener('click', applyImport);
    byId('qualiflow-import-template')?.addEventListener('click', async () => {
        const { json } = templateData();
        try {
            await navigator.clipboard.writeText(json);
            setStatus(['✔ Modelo copiado. Cole num chat de IA (ou entregue a um colega) para preencher e importe de volta.']);
        } catch {
            byId('qualiflow-import-text').value = json;
            setStatus(['Modelo colocado na caixa de texto (nao consegui copiar).']);
        }
    });
    byId('qualiflow-import-template-download')?.addEventListener('click', onTemplateDownload);
    byId('btn-export-json')?.addEventListener('click', onExport);
    byId('btn-copy-json')?.addEventListener('click', onCopy);
}
