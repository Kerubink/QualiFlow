import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { iterationSelect, loadIterations, needsBoard } from '../lib/context.js';
import { copy, exportText, pageHead } from '../lib/ui.js';
import { buildSprintReport, reportPolishPrompt } from '../../shared/report.js';
import { buildRtm } from '../../shared/rtm.js';
import { hoursSince } from '../../shared/timer.js';
import { bucketOf } from '../../shared/workflowStates.js';
import { loadRtm } from './rtm.js';

export async function renderReport(main, ctx, alive) {
    main.append(pageHead('Relatório de sprint', 'Resumo de qualidade pronto para a review, o PO e o time.'));
    const blocked = needsBoard(ctx.settings, ctx);
    if (blocked) return main.append(blocked);
    const iterations = await loadIterations();
    if (!alive()) return;
    let path = ctx.settings.iterationPath || iterations[0]?.path || '';
    const out = h('textarea', { class: 'input', rows: 22, 'aria-label': 'Relatório' });
    const polish = h('button', { class: 'btn' }, '✦ Resumo executivo com IA');
    const gen = h('button', { class: 'btn primary' }, 'Gerar relatório');
    const pdf = h('button', { class: 'btn' }, 'Exportar PDF');
    const md = h('button', { class: 'btn' }, 'Exportar Markdown');
    const cp = h('button', { class: 'btn' }, 'Copiar');
    const name = () => `relatorio-${String(path).split('\\').pop().replace(/\W+/g, '-').toLowerCase()}`;

    gen.onclick = async () => {
        gen.disabled = true; gen.textContent = 'Gerando…';
        try {
            const [deploy, rows, support, log] = await Promise.all([api.board('deployValidation', { iterationPath: path }), loadRtm().catch(() => []), api.board('supportCards').catch(() => []), api.read('timeLog')]);
            const sprintRows = rows.filter((r) => r.iterationPath === path);
            out.value = buildSprintReport({ sprintPath: path, deploy, rtmRows: sprintRows.length ? sprintRows : buildRtm([]), support: { open: support.filter((c) => bucketOf(c.state) !== 'done').length }, hoursTested: log ? hoursSince(log, Date.now() - 14 * 86400000) : null });
        } catch (error) { toast(error.message, 'error'); }
        gen.disabled = false; gen.textContent = 'Gerar relatório';
    };
    polish.onclick = async () => {
        if (!out.value.trim()) return toast('Gere o relatório primeiro.', 'error');
        polish.disabled = true;
        try { out.value = await api.chat({ instructions: 'Você escreve resumos de QA para times ágeis.', messages: [{ role: 'user', content: reportPolishPrompt(out.value) }] }); } catch (error) { toast(error.message, 'error'); }
        polish.disabled = false;
    };
    md.onclick = () => exportText(`${name()}.md`, out.value, 'md');
    cp.onclick = () => copy(out.value, 'Relatório copiado.');
    pdf.onclick = async () => {
        if (!out.value.trim()) return toast('Gere o relatório primeiro.', 'error');
        try { const r = await api.exportPdf({ defaultName: `${name()}.pdf`, markdown: out.value }); if (r.saved) toast(`PDF salvo em ${r.path}`, 'ok'); } catch (error) { toast(error.message, 'error'); }
    };
    main.append(h('div', { class: 'row', style: 'margin-bottom:12px' }, h('div', { style: 'min-width:280px' }, iterationSelect(iterations, path, (v) => { path = v; })), gen, polish, cp, md, pdf), out);
}
