import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { cardSelect, needsBoard, sprintCards } from '../lib/context.js';
import { badge, empty, link, pageHead } from '../lib/ui.js';

const OUTCOMES = [['Passed', 'Passou', 'ok'], ['Failed', 'Falhou', 'bad'], ['Blocked', 'Bloqueado', 'warn'], ['NotApplicable', 'Não se aplica', '']];

export async function renderRunner(main, ctx, alive) {
    main.append(pageHead('Executar testes', 'Execute os casos de teste de um card e registre os resultados no Azure DevOps.'));
    const blocked = needsBoard(ctx.settings, ctx);
    if (blocked) return main.append(blocked);

    const cards = await sprintCards(ctx.settings);
    if (!alive()) return;
    let card = null; let cases = []; let run = null; // run: { runId, resultByTc }
    const body = h('div', {});
    const record = h('input', { type: 'checkbox', checked: true });
    const startBtn = h('button', { class: 'btn primary', disabled: true }, 'Carregar casos de teste');
    const picker = cardSelect(cards, (c) => { card = c; startBtn.disabled = !c; });
    main.append(h('div', { class: 'row', style: 'margin-bottom:12px' }, h('div', { style: 'min-width:340px;flex:1' }, picker), startBtn,
        h('label', { class: 'row hint' }, record, 'Registrar resultados no Azure (cria um Test Run)')), body);

    startBtn.onclick = async () => {
        startBtn.disabled = true;
        try {
            cases = await api.board('testCasesForWorkItem', { workItemId: card.id });
            if (!cases.length) return body.replaceChildren(empty('Este card não tem casos de teste vinculados.'));
            run = null;
            if (record.checked) {
                const points = await api.board('testPoints', { testCaseIds: cases.map((c) => c.id), workItemId: card.id });
                if (!points?.length) throw new Error('Nenhum test point encontrado: adicione os CTs a um Test Plan para registrar no Azure.');
                const created = await api.board('createRun', { title: `QualiFlow Hub · #${card.id} ${card.title}`.slice(0, 120), planId: points[0].planId, pointIds: points.map((p) => p.pointId) });
                const results = await api.board('runResults', { runId: created.runId });
                run = { runId: created.runId, resultByTc: new Map((results || []).map((r) => [Number(r.testCase?.id), r.id])) };
            }
            execute();
        } catch (error) { toast(error.message, 'error'); body.replaceChildren(empty(error.message)); }
        startBtn.disabled = false;
    };

    function execute() {
        const outcomes = new Map(); const failures = []; let index = 0; let openedAt = Date.now();
        const frame = h('div', {});
        body.replaceChildren(frame);
        const finish = async () => {
            if (run) await api.board('completeRun', { runId: run.runId, state: 'Completed' }).catch((e) => toast(e.message, 'error'));
            const count = (o) => [...outcomes.values()].filter((v) => v === o).length;
            frame.replaceChildren(h('div', { class: 'card' }, h('h3', {}, 'Execução concluída'),
                h('div', { class: 'row' }, badge(`${count('Passed')} passaram`, 'ok'), badge(`${count('Failed')} falharam`, 'bad'), badge(`${count('Blocked')} bloqueados`, 'warn')),
                failures.length ? h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn primary', onclick: () => ctx.go('bugs', { failures, workItem: card }) }, `Reportar ${failures.length} falha(s) como bug`)) : null));
        };
        const draw = () => {
            if (index >= cases.length) return finish();
            const tc = cases[index]; openedAt = Date.now();
            const actual = h('textarea', { class: 'input', rows: 3, placeholder: 'Resultado obtido / observação (obrigatório ao falhar)', 'aria-label': 'Resultado obtido' });
            const mark = async (outcome) => {
                if (outcome === 'Failed' && !actual.value.trim()) return toast('Descreva o resultado obtido antes de marcar como falha.', 'error');
                const ms = Date.now() - openedAt;
                try {
                    if (run && run.resultByTc.get(Number(tc.id))) await api.board('testResult', { runId: run.runId, resultId: run.resultByTc.get(Number(tc.id)), outcome, comment: actual.value.trim(), durationMs: ms });
                } catch (error) { return toast(`Não foi possível gravar no Azure: ${error.message}`, 'error'); }
                outcomes.set(tc.id, outcome);
                if (outcome === 'Failed') failures.push({ ...tc, actual: actual.value.trim() });
                index += 1; draw();
            };
            frame.replaceChildren(
                h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:8px' }, h('span', { class: 'hint' }, `Caso ${index + 1} de ${cases.length}`), h('span', { class: 'hint' }, `Card: `, link(card.url, `#${card.id}`))),
                h('div', { class: 'card' }, h('h3', {}, `#${tc.id} ${tc.title}`),
                    h('ol', { class: 'list', style: 'padding-left:20px;margin:12px 0' }, (tc.steps || []).map((s) => h('li', {}, h('div', {}, s.action), s.expected ? h('div', { class: 'meta' }, `Esperado: ${s.expected}`) : null))),
                    actual, h('div', { class: 'row', style: 'margin-top:12px' }, OUTCOMES.map(([o, label, cls]) => h('button', { class: `btn ${o === 'Passed' ? 'primary' : ''}`, onclick: () => mark(o) }, label)))));
        };
        draw();
    }
}
