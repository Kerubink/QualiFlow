import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { invalidate } from '../lib/cache.js';
import { needsBoard } from '../lib/context.js';
import { empty, field, pageHead } from '../lib/ui.js';
import { SEVERITIES, buildBugComment, failureEntry, reportFromDraft, withBugPrefix } from '../../shared/bug.js';

export async function renderBugs(main, ctx) {
    main.append(pageHead('Falhas e bugs', 'A IA redige o bug a partir do caso reprovado; você revisa e cria no Azure.'));
    const blocked = needsBoard(ctx.settings, ctx);
    if (blocked) return main.append(blocked);

    const seeded = ctx.params?.failures || [];
    const workItem = ctx.params?.workItem || null;
    const cardId = h('input', { class: 'input', placeholder: 'ID do card relacionado', value: workItem?.id ?? '', 'aria-label': 'ID do card' });
    const tcId = h('input', { class: 'input', placeholder: 'ID do caso de teste (opcional)', value: seeded[0]?.id ?? '', 'aria-label': 'ID do caso de teste' });
    const tcTitle = h('input', { class: 'input', placeholder: 'Título do caso de teste / cenário', value: seeded[0]?.title ?? '', 'aria-label': 'Título do caso de teste' });
    const stepsIn = h('textarea', { class: 'input', rows: 4, placeholder: 'Passos executados (um por linha)' });
    stepsIn.value = (seeded[0]?.steps || []).map((s) => s.action).join('\n');
    const actual = h('textarea', { class: 'input', rows: 3, placeholder: 'O que aconteceu de fato' });
    actual.value = seeded[0]?.actual || '';
    const env = h('input', { class: 'input', placeholder: 'Ambiente (ex.: HML, Chrome 130, usuário X)' });
    const draftBtn = h('button', { class: 'btn primary' }, '✦ Redigir com IA');
    const out = h('div', {});

    const entries = () => {
        if (seeded.length > 1) return seeded.map((f) => failureEntry(f, { actual: f.actual, environment: env.value }));
        const steps = stepsIn.value.split('\n').map((s) => s.trim()).filter(Boolean).map((action) => ({ action, expected: '' }));
        return [failureEntry({ id: tcId.value.trim(), title: tcTitle.value.trim() || 'Falha observada', steps }, { stepIndex: Math.max(0, steps.length - 1), actual: actual.value, environment: env.value })];
    };

    draftBtn.onclick = async () => {
        if (!actual.value.trim() && !seeded.length) return toast('Descreva o que aconteceu.', 'error');
        draftBtn.disabled = true; draftBtn.textContent = 'Redigindo…';
        try {
            const report = reportFromDraft(await api.failureDraft({ kind: 'bug', workItem: { id: cardId.value.trim(), title: workItem?.title || '' }, failures: entries() }));
            showReport(report);
        } catch (error) { toast(error.message, 'error'); }
        draftBtn.disabled = false; draftBtn.textContent = '✦ Redigir com IA';
    };

    function showReport(r) {
        const title = h('input', { class: 'input', value: r.title });
        const sev = h('select', { class: 'input' }, SEVERITIES.map(([k, l]) => h('option', { value: k, selected: k === r.severity }, l)));
        const found = h('textarea', { class: 'input', rows: 3 }); found.value = r.found;
        const expected = h('textarea', { class: 'input', rows: 3 }); expected.value = r.expected;
        const tech = h('textarea', { class: 'input', rows: 3 }); tech.value = r.technical;
        const steps = h('textarea', { class: 'input', rows: 4 }); steps.value = r.steps.join('\n');
        const create = h('button', { class: 'btn primary' }, 'Criar bug no Azure');
        create.onclick = async () => {
            const finalTitle = withBugPrefix(title.value);
            if (!finalTitle) return toast('Informe um título.', 'error');
            create.disabled = true;
            try {
                const comment = buildBugComment({ found: found.value, expected: expected.value, technical: tech.value, steps: steps.value.split('\n').map((s) => s.trim()).filter(Boolean), failures: entries() });
                const res = await api.board('createBug', { title: finalTitle, comment, testCaseId: tcId.value.trim() || undefined, workItemId: cardId.value.trim() || undefined, severity: sev.value });
                invalidate('dashboard');
                toast(`Bug #${res.bugId} criado.`, 'ok');
                out.replaceChildren(h('div', { class: 'card' }, h('h3', {}, `Bug #${res.bugId} criado`), h('p', { class: 'sub' }, 'Ele já aparece vinculado ao card no Azure DevOps.')));
            } catch (error) { toast(error.message, 'error'); create.disabled = false; }
        };
        out.replaceChildren(h('div', { class: 'section-title' }, 'Rascunho (edite à vontade)'), field('Título', title), field('Severidade', sev), field('Passos para reproduzir', steps), field('Comportamento encontrado', found), field('Comportamento esperado', expected), field('Detalhes técnicos', tech), create);
    }

    main.append(seeded.length > 1
        ? h('div', { class: 'card' }, h('h3', {}, `${seeded.length} casos reprovados na execução`), h('p', { class: 'sub' }, seeded.map((f) => `#${f.id} ${f.title}`).join(' · ')), field('Ambiente', env), draftBtn)
        : h('div', { class: 'grid cols-2' }, h('div', {}, field('Card', cardId), field('Caso de teste', tcId), field('Título do caso', tcTitle), field('Passos executados', stepsIn)), h('div', {}, field('Resultado obtido', actual), field('Ambiente', env), draftBtn)), out);
    if (!seeded.length && !out.firstChild) out.append(empty('O rascunho aparece aqui depois de redigir.'));
}
