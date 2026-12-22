import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { invalidate } from '../lib/cache.js';
import { needsBoard } from '../lib/context.js';
import { badge, copy, empty, exportText, field, link, pageHead } from '../lib/ui.js';
import { importScenarios, scenariosToCsv, scenariosToMarkdown } from '../../shared/importer.js';

const OPTIONS = {
    objective: [['All Objectives', 'Todos os objetivos'], ['Happy Path', 'Caminho feliz'], ['Negative Scenarios', 'Negativos'], ['Edge Cases', 'Casos de borda'], ['Complex Business Rules', 'Regras de negócio']],
    type: ['Functional', 'UI/UX', 'Security', 'API', 'Performance/Load', 'Accessibility', 'Regression'].map((v) => [v, v]),
    granularity: [['Short and Direct', 'Curtos e diretos'], ['Detailed and Granular', 'Detalhados'], ['Business Language', 'Linguagem de negócio'], ['Evidence Focused', 'Foco em evidências']],
    dataLevel: [['Simple Data', 'Dados simples'], ['Varied and Real Data', 'Dados variados'], ['Negative Data Input', 'Dados negativos'], ['Robust Parameterization', 'Parametrização robusta']]
};
const LABELS = { objective: 'Objetivo', type: 'Tipo de teste', granularity: 'Granularidade', dataLevel: 'Massa de dados' };

export async function renderGenerator(main, ctx, alive) {
    main.append(pageHead('Gerador de casos de teste', 'Carregue um card, gere cenários BDD com IA, revise e salve no board.'));
    const s = ctx.settings;
    const sources = [s.has_azureAuth && 'azure', s.has_jiraSessionToken && 'jira'].filter(Boolean);
    if (!sources.length) return main.append(needsBoard(s, ctx) || empty('Conecte um board nas configurações.'));

    let card = ctx.params?.card || null; let scenarios = []; let source = card?.provider === 'jira' && sources.includes('jira') ? 'jira' : sources[0];
    const srcSel = h('select', { class: 'input', style: 'max-width:160px', 'aria-label': 'Origem' }, sources.map((v) => h('option', { value: v }, v === 'azure' ? 'Azure DevOps' : 'Jira')));
    const idInput = h('input', { class: 'input', placeholder: 'ID do card (ex.: 1234) ou chave (ex.: PROJ-12)', 'aria-label': 'ID do card', style: 'max-width:340px' });
    const loadBtn = h('button', { class: 'btn primary' }, 'Carregar card');
    const cardBox = h('div', {});
    const focus = h('textarea', { class: 'input', rows: 3, placeholder: 'Foco do QA (opcional): ex.: priorizar permissões e limites.' });
    const tech = h('textarea', { class: 'input', rows: 3, placeholder: 'Detalhe técnico (opcional)' });
    const selects = Object.fromEntries(Object.entries(OPTIONS).map(([k, opts]) => [k, h('select', { class: 'input', 'aria-label': LABELS[k] }, opts.map(([v, l]) => h('option', { value: v }, l)))]));
    const genBtn = h('button', { class: 'btn primary', disabled: true }, '✦ Gerar cenários');
    const progress = h('div', { class: 'hint', 'aria-live': 'polite' });
    const results = h('div', { class: 'list' });
    const bar = h('div', { class: 'row', style: 'margin:12px 0' });

    srcSel.value = source;
    srcSel.onchange = () => { source = srcSel.value; };
    const showCard = () => {
        cardBox.replaceChildren(h('div', { class: 'card' }, h('h3', {}, card.url ? link(card.url, `#${card.id}`) : `#${card.id}`, ` ${card.title}`), h('p', { class: 'sub' }, `${card.type} · ${(card.existing_tests || []).length} CTs existentes`),
            h('div', { class: 'pre', style: 'max-height:160px;overflow:auto' }, card.acceptance_criteria ? stripHtml(card.acceptance_criteria) : '(sem critérios de aceite — a IA usará a descrição)')));
        genBtn.disabled = false;
    };
    loadBtn.onclick = async () => {
        const id = idInput.value.trim();
        if (!id) return toast('Informe o ID do card.', 'error');
        loadBtn.disabled = true;
        try {
            card = source === 'jira' ? await api.jira('issue', { issueKey: id }) : await api.board('workItem', { workItemId: id });
            showCard();
        } catch (error) { toast(error.message, 'error'); }
        loadBtn.disabled = false;
    };

    const draw = () => {
        bar.replaceChildren(
            h('span', { class: 'badge info' }, `${scenarios.filter((x) => x._on !== false).length}/${scenarios.length} selecionados`),
            h('button', { class: 'btn', onclick: importFile }, 'Importar CSV/JSON'),
            h('button', { class: 'btn', disabled: !scenarios.length, onclick: () => exportText('cenarios.csv', scenariosToCsv(scenarios), 'csv') }, 'Exportar CSV'),
            h('button', { class: 'btn', disabled: !scenarios.length, onclick: () => copy(scenariosToMarkdown(scenarios), 'Markdown copiado.') }, 'Copiar Markdown'),
            h('button', { class: 'btn primary', disabled: !scenarios.length || !card, onclick: save }, `Salvar no ${source === 'jira' ? 'Jira' : 'Azure'}`));
        results.replaceChildren(...(scenarios.length ? scenarios.map((sc) => h('div', { class: 'item' },
            h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: sc._on !== false, onchange: (e) => { sc._on = e.target.checked; draw(); } }), h('input', { class: 'input', value: sc.title, 'aria-label': 'Título', oninput: (e) => { sc.title = e.target.value; } })),
            sc.bdd_description ? h('div', { class: 'pre', style: 'margin-top:8px;font-size:var(--qf-text-sm)' }, sc.bdd_description) : null,
            h('ol', { class: 'meta', style: 'margin:8px 0 0;padding-left:20px' }, (sc.steps || []).map((st) => h('li', {}, `${st.action} → ${st.expected}`)))))
            : [empty('Nenhum cenário ainda. Gere com IA ou importe um arquivo.')]));
    };

    async function importFile() {
        try {
            const file = await api.importFile({ extensions: ['csv', 'json'] });
            if (!file) return;
            scenarios = [...scenarios, ...importScenarios(file.name, file.text)];
            toast(`${scenarios.length} cenário(s) na lista.`, 'ok');
            draw();
        } catch (error) { toast(error.message, 'error'); }
    }

    async function save() {
        const chosen = scenarios.filter((x) => x._on !== false);
        if (!chosen.length) return toast('Selecione ao menos um cenário.', 'error');
        let ok = 0; const failed = [];
        for (const sc of chosen) {
            const item = { title: sc.title, bdd_description: sc.bdd_description || '', steps: sc.steps || [], parameters: sc.parameters || {} };
            try {
                if (source === 'jira') await api.jira('testCase', { scenario: item, parentIssueKey: card.id });
                else await api.board('createTestCase', { item, parentData: card });
                ok += 1;
            } catch (error) { failed.push(`${sc.title}: ${error.message}`); }
        }
        invalidate('dashboard');
        toast(`${ok} salvo(s)${failed.length ? `, ${failed.length} falhou(aram): ${failed[0]}` : ''}.`, failed.length ? 'error' : 'ok');
    }

    genBtn.onclick = async () => {
        genBtn.disabled = true; progress.textContent = 'Iniciando…';
        try {
            const result = await api.generate({
                cardData: card, userFocus: focus.value, technicalDetail: tech.value,
                generationSettings: { ...Object.fromEntries(Object.entries(selects).map(([k, el]) => [k, el.value])), reuseExisting: true }
            }, (ev) => { progress.textContent = ev.message || ev.stage || 'Gerando…'; });
            if (!alive()) return;
            scenarios = (result.test_cases || result.testCases || []).map((x) => ({ ...x, _on: true }));
            progress.textContent = `${scenarios.length} cenário(s) gerado(s). Revise antes de salvar.`;
            draw();
        } catch (error) { progress.textContent = ''; toast(error.message, 'error'); }
        genBtn.disabled = false;
    };

    main.append(h('div', { class: 'row', style: 'margin-bottom:12px' }, srcSel, idInput, loadBtn), cardBox,
        h('div', { class: 'section-title' }, 'Parâmetros'),
        h('div', { class: 'grid cols-2' }, h('div', {}, field('Foco do QA', focus), field('Detalhe técnico', tech)),
            h('div', {}, Object.entries(selects).map(([k, el]) => field(LABELS[k], el)))),
        h('div', { class: 'row' }, genBtn, progress), h('div', { class: 'section-title' }, 'Cenários'), bar, results);
    if (card) showCard();
    draw();
}

function stripHtml(html) {
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}
