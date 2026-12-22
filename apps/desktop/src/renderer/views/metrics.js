import { h, skeletons } from '../lib/dom.js';
import { api } from '../lib/api.js';
import { needsBoard } from '../lib/context.js';
import { empty, pageHead, tile } from '../lib/ui.js';
import { sprintMetrics, shortSprint } from '../../shared/metrics.js';
import { hoursSince, totalsByCard, formatDuration } from '../../shared/timer.js';
import { loadRtm } from './rtm.js';

function bars(title, rows, valueOf, cls) {
    const max = Math.max(1, ...rows.map(valueOf));
    return h('div', { class: 'card' }, h('h3', {}, title), h('div', { class: 'list', style: 'margin-top:12px' }, rows.map((r) => h('div', {},
        h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', { class: 'meta' }, shortSprint(r.sprint)), h('b', {}, String(valueOf(r)))),
        h('div', { class: 'bar' }, h('i', { class: cls, style: `width:${(valueOf(r) / max) * 100}%` }))))));
}

export async function renderMetrics(main, ctx, alive) {
    main.append(pageHead('Métricas', 'Cobertura, bugs e tempo de teste por sprint.'));
    const blocked = needsBoard(ctx.settings, ctx);
    if (blocked) return main.append(blocked);
    const body = h('div', {}, skeletons(3));
    main.append(body);
    let rows;
    try { rows = await loadRtm(); } catch (error) { return body.replaceChildren(empty(error.message)); }
    const log = (await api.read('timeLog')) || [];
    if (!alive()) return;
    const metrics = sprintMetrics(rows).slice(0, 8).reverse();
    if (!metrics.length) return body.replaceChildren(empty('Sem dados de sprint ainda.'));
    const last = metrics.at(-1);
    const week = hoursSince(log, Date.now() - 7 * 86400000);
    body.replaceChildren(
        h('div', { class: 'grid cols-3' }, tile('Cobertura (última sprint)', `${last.coveragePct}%`), tile('Bugs abertos', last.bugsOpen), tile('Horas de teste (7 dias)', `${week} h`)),
        h('div', { class: 'section-title' }, 'Evolução por sprint'),
        h('div', { class: 'grid cols-2' }, bars('Cobertura (%)', metrics, (m) => m.coveragePct, 'ok'), bars('Cards em risco', metrics, (m) => m.risk, 'bad'), bars('Bugs na sprint', metrics, (m) => m.bugs, 'warn'), bars('Proporção de bugs (%)', metrics, (m) => m.bugRatioPct, 'info')),
        h('div', { class: 'section-title' }, 'Tempo por card (cronômetro)'),
        totalsByCard(log).length ? h('div', { class: 'list' }, totalsByCard(log).slice(0, 8).map((t) => h('div', { class: 'item row', style: 'justify-content:space-between' }, h('span', {}, `#${t.cardId} ${t.title}`), h('span', { class: 'badge' }, `${formatDuration(t.ms)} · ${t.sessions} sessão(ões)`)))) : empty('Use o cronômetro para registrar o tempo de teste por card.'));
}
