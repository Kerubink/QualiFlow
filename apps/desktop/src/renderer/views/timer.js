import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { cardSelect, needsBoard, sprintCards } from '../lib/context.js';
import { empty, field, pageHead, tile } from '../lib/ui.js';
import { formatDuration, hoursSince, startTimer, stopTimer, totalsByCard } from '../../shared/timer.js';

export async function renderTimer(main, ctx, alive) {
    main.append(pageHead('Cronômetro de teste', 'Registre quanto tempo cada card consome. Alimenta métricas e capacidade.'));
    let log = (await api.read('timeLog')) || [];
    let active = await api.read('activeTimer');
    let cards = [];
    if (!needsBoard(ctx.settings, ctx)) cards = await sprintCards(ctx.settings).catch(() => []);
    if (!alive()) return;
    let chosen = null;
    const manual = h('input', { class: 'input', placeholder: 'ou descreva a atividade (ex.: regressão)', 'aria-label': 'Atividade' });
    const note = h('input', { class: 'input', placeholder: 'Observação ao parar (opcional)', 'aria-label': 'Observação' });
    const clock = h('div', { style: 'font-size:var(--qf-text-2xl);font-weight:var(--qf-weight-bold)', 'aria-live': 'off' });
    const box = h('div', { class: 'card', style: 'margin-bottom:16px' });
    const history = h('div', { class: 'list' });
    let tick = null;

    const draw = () => {
        clearInterval(tick);
        if (active) {
            const update = () => { clock.textContent = formatDuration(Date.now() - active.start); };
            update(); tick = setInterval(() => { if (!document.body.contains(clock)) return clearInterval(tick); update(); }, 1000);
            box.replaceChildren(h('h3', {}, `Em andamento: ${active.cardId ? `#${active.cardId} ` : ''}${active.title}`), clock, field('Observação', note),
                h('button', { class: 'btn primary', onclick: async () => { const entry = stopTimer(active, Date.now(), note.value); log = [entry, ...log].slice(0, 2000); active = null; await Promise.all([api.write('timeLog', log), api.write('activeTimer', null)]); toast(`Registrado: ${formatDuration(entry.ms)}`, 'ok'); draw(); } }, '■ Parar e registrar'));
        } else {
            box.replaceChildren(h('h3', {}, 'Nova sessão'), h('div', { class: 'row' }, h('div', { style: 'min-width:320px;flex:1' }, cardSelect(cards, (c) => { chosen = c; })), manual,
                h('button', { class: 'btn primary', onclick: async () => {
                    const base = chosen || (manual.value.trim() ? { id: '', title: manual.value.trim() } : null);
                    if (!base) return toast('Escolha um card ou descreva a atividade.', 'error');
                    active = startTimer(base, Date.now()); await api.write('activeTimer', active); draw();
                } }, '▶ Iniciar')));
        }
        const week = hoursSince(log, Date.now() - 7 * 86400000);
        history.replaceChildren(h('div', { class: 'grid cols-3', style: 'margin-bottom:12px' }, tile('Últimos 7 dias', `${week} h`), tile('Sessões', log.length), tile('Cards com tempo', totalsByCard(log).length)),
            ...(log.length ? log.slice(0, 15).map((e) => h('div', { class: 'item row', style: 'justify-content:space-between' }, h('div', {}, h('div', { class: 'title' }, `${e.cardId ? `#${e.cardId} ` : ''}${e.title}`), h('div', { class: 'meta' }, `${new Date(e.start).toLocaleString('pt-BR')}${e.note ? ` · ${e.note}` : ''}`)), h('span', { class: 'badge' }, formatDuration(e.ms)))) : [empty('Nenhuma sessão registrada.')]));
    };
    main.append(box, history);
    draw();
}
