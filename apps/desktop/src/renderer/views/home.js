import { api } from '../lib/api.js';
import { h, skeletons } from '../lib/dom.js';
import { flatten, loadIterations, needsBoard } from '../lib/context.js';
import { greetingFor, firstName, longDate } from '../../shared/greeting.js';
import { BUCKET_LABELS, countByBucket, percent } from '../../shared/workflowStates.js';

function stat(label, value, cls = '') {
    return h('div', { class: `stat ${cls}` }, h('span', {}, label), h('b', {}, String(value)));
}

function stackedBar(parts) {
    const total = parts.reduce((s, p) => s + p.value, 0);
    return h('div', { class: 'bar', role: 'img', 'aria-label': parts.map((p) => `${p.label}: ${p.value}`).join(', ') },
        parts.filter((p) => p.value > 0).map((p) => h('i', { class: p.cls, style: `width:${percent(p.value, total)}%` })));
}

export async function renderHome(main, ctx, alive) {
    const now = new Date();
    const name = firstName(ctx.settings.azureUser);
    const blocked = needsBoard(ctx.settings, ctx);

    const hero = h('section', { class: 'hero' },
        h('div', {}, h('div', { class: 'date' }, longDate(now)), h('h2', {}, `${greetingFor(now)}${name ? `, ${name}` : ''} 👋`),
            h('div', { class: 'hero-stats', id: 'hero-stats' })),
        h('div', { id: 'hero-ring' }));
    main.append(hero);

    const body = h('div', {});
    main.append(body);

    if (blocked) {
        body.append(h('div', { class: 'section-title' }, 'Primeiros passos'), blocked);
        return;
    }
    const inboxBox = h('div', {});
    main.insertBefore(inboxBox, body);
    await drawInbox(inboxBox, ctx);
    body.append(skeletons(3));

    let iterations = [];
    try { iterations = await loadIterations(); } catch (error) { body.replaceChildren(h('div', { class: 'empty' }, error.message)); return; }
    const path = ctx.settings.iterationPath || iterations[0]?.path || '';
    const [deploy, support, estimation] = await Promise.all([
        path ? api.board('deployValidation', { iterationPath: path }).catch(() => null) : null,
        api.board('supportCards').catch(() => []),
        path ? api.board('sprintEstimation', { iterationPath: path }).catch(() => null) : null
    ]);
    if (!alive()) return;

    const nodes = flatten(deploy?.items);
    const buckets = countByBucket(nodes);
    const summary = deploy?.summary || { total: 0, liberados: 0, problemas: 0, pendentes: 0 };
    const pct = percent(summary.liberados, summary.total);

    document.getElementById('hero-stats').replaceChildren(
        stat('A fazer', buckets.todo), stat('Em andamento', buckets.doing), stat('Em correção', buckets.fixing), stat('Bloqueado', buckets.blocked));
    document.getElementById('hero-ring').replaceChildren(
        h('div', { class: 'ring', style: `--p:${pct}`, role: 'img', 'aria-label': `${pct}% dos cards liberados` }, h('div', {}, h('div', {}, h('b', {}, `${pct}%`), h('small', {}, 'liberados')))));

    const supportBuckets = countByBucket(support);
    const unest = estimation?.unestimated?.length ?? 0;
    const sprintName = iterations.find((i) => i.path === path)?.name || 'Sprint';

    body.replaceChildren(
        h('div', { class: 'section-title' }, 'Minhas demandas'),
        h('div', { class: 'grid cols-3' },
            h('button', { class: 'card clickable', onclick: () => ctx.go('sprint') },
                h('h3', {}, `Liberação · ${sprintName}`), h('p', { class: 'sub' }, 'Validação de deploy dos cards da sprint.'),
                stackedBar([{ label: 'Liberados', value: summary.liberados, cls: 'ok' }, { label: 'Pendentes', value: summary.pendentes, cls: 'warn' }, { label: 'Com problema', value: summary.problemas, cls: 'bad' }]),
                h('div', { class: 'legend' }, [`${summary.liberados} liberados`, `${summary.pendentes} pendentes`, `${summary.problemas} com problema`].map((t) => h('span', {}, t)))),
            h('button', { class: 'card clickable', onclick: () => ctx.go('sprint', { tab: 'estimate' }) },
                h('h3', {}, 'Estimativa'), h('p', { class: 'sub' }, 'Cards sem story points na sprint.'),
                h('div', {}, h('span', { class: `badge ${unest ? 'warn' : 'ok'}` }, unest ? `${unest} a estimar` : 'Tudo estimado')),
                h('div', { class: 'legend' }, `${estimation?.total ?? 0} cards estimáveis`)),
            h('div', { class: 'card' },
                h('h3', {}, 'Esteira de sustentação'), h('p', { class: 'sub' }, `${support.length} cards de sustentação.`),
                stackedBar([{ label: 'A fazer', value: supportBuckets.todo, cls: 'mute' }, { label: 'Em correção', value: supportBuckets.fixing, cls: 'warn' }, { label: 'Em andamento', value: supportBuckets.doing, cls: 'info' }, { label: 'Concluídos', value: supportBuckets.done, cls: 'ok' }]),
                h('div', { class: 'legend' }, Object.entries(supportBuckets).map(([k, v]) => h('span', {}, `${BUCKET_LABELS[k]}: ${v}`))))),
        h('div', { class: 'section-title' }, 'Atalhos'),
        h('div', { class: 'grid cols-3' },
            h('button', { class: 'card clickable', onclick: () => ctx.go('daily') }, h('h3', {}, '☀ Montar a Daily'), h('p', { class: 'sub' }, 'Ontem, hoje e impedimentos em segundos.')),
            h('button', { class: 'card clickable', onclick: () => ctx.go('prompts') }, h('h3', {}, '❯ Prompts prontos'), h('p', { class: 'sub' }, 'Cenários, falhas, bloqueios e Shift Left.')),
            h('button', { class: 'card clickable', onclick: () => ctx.go('assistant') }, h('h3', {}, '✦ Assistente de QA'), h('p', { class: 'sub' }, 'Converse com a IA configurada.'))));
}

const age = (at) => { const m = Math.max(0, Math.round((Date.now() - at) / 60000)); return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.round(m / 60)} h`; };

export async function drawInbox(box, ctx) {
    const items = (await api.read('inbox')) || [];
    if (!items.length) return box.replaceChildren();
    const remove = async (id) => { await api.write('inbox', items.filter((i) => i.id !== id)); ctx.refreshInbox?.(); drawInbox(box, ctx); };
    box.replaceChildren(h('div', { class: 'section-title' }, `Recebido da extensão (${items.length})`), h('div', { class: 'list' }, items.slice(0, 6).map((i) => h('div', { class: 'item' },
        h('div', { class: 'top' }, h('div', {}, h('div', { class: 'title' }, i.type === 'card' ? `#${i.card.id} ${i.card.title}` : `${i.failures.length} falha(s) — #${i.workItem.id} ${i.workItem.title}`), h('div', { class: 'meta' }, `${i.type === 'card' ? 'Card' : 'Falhas do runner'} · ${age(i.at)}`)),
            h('div', { class: 'row' },
                i.type === 'card' ? [h('button', { class: 'btn sm primary', onclick: () => ctx.go('generator', { card: i.card }) }, 'Gerar CTs'), h('button', { class: 'btn sm', onclick: () => ctx.go('checklist', { card: i.card }) }, 'Checklist')] : h('button', { class: 'btn sm primary', onclick: () => ctx.go('bugs', { failures: i.failures, workItem: i.workItem }) }, 'Reportar bug'),
                h('button', { class: 'btn sm', 'aria-label': 'Dispensar', onclick: () => remove(i.id) }, '✕'))))))); 
}
