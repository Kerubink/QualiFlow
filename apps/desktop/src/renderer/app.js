import { api } from './lib/api.js';
import { clear, h, toast } from './lib/dom.js';
import { installGlobalSearch } from './lib/search.js';
import { renderAssistant } from './views/assistant.js';
import { renderBugs } from './views/bugs.js';
import { renderChecklist } from './views/checklist.js';
import { renderGenerator } from './views/generator.js';
import { renderMetrics } from './views/metrics.js';
import { renderPlanning } from './views/planning.js';
import { renderReport } from './views/report.js';
import { renderRtm } from './views/rtm.js';
import { renderRunner } from './views/runner.js';
import { renderSupport } from './views/support.js';
import { renderTestData } from './views/testdata.js';
import { renderTimer } from './views/timer.js';
import { renderUsage } from './views/usage.js';
import { renderDaily } from './views/daily.js';
import { renderHome } from './views/home.js';
import { renderNotes } from './views/notes.js';
import { renderPrompts } from './views/prompts.js';
import { renderSettings } from './views/settings.js';
import { renderSprint } from './views/sprint.js';

const ROUTES = [
    { id: 'home', label: 'Início', icon: '◧', group: null, render: renderHome, badge: () => ctx.inbox },
    { id: 'sprint', label: 'Sprint', icon: '⚑', group: 'Minhas demandas', render: renderSprint },
    { id: 'daily', label: 'Daily', icon: '☀', group: 'Minhas demandas', render: renderDaily },
    { id: 'timer', label: 'Cronômetro', icon: '◔', group: 'Minhas demandas', render: renderTimer },
    { id: 'notes', label: 'Anotações', icon: '✎', group: 'Minhas demandas', render: renderNotes },
    { id: 'rtm', label: 'Matriz de cobertura', icon: '▦', group: 'Qualidade', render: renderRtm },
    { id: 'generator', label: 'Gerador de CTs', icon: '✚', group: 'Qualidade', render: renderGenerator },
    { id: 'runner', label: 'Executar testes', icon: '▶', group: 'Qualidade', render: renderRunner },
    { id: 'bugs', label: 'Falhas e bugs', icon: '⚠', group: 'Qualidade', render: renderBugs },
    { id: 'checklist', label: 'Checklists DoR/DoD', icon: '☑', group: 'Qualidade', render: renderChecklist },
    { id: 'support', label: 'Sustentação', icon: '☎', group: 'Time', render: renderSupport },
    { id: 'planning', label: 'Planejamento', icon: '♠', group: 'Time', render: renderPlanning },
    { id: 'metrics', label: 'Métricas', icon: '▤', group: 'Time', render: renderMetrics },
    { id: 'report', label: 'Relatório de sprint', icon: '❖', group: 'Time', render: renderReport },
    { id: 'assistant', label: 'Assistente IA', icon: '✦', group: 'Ferramentas', render: renderAssistant },
    { id: 'prompts', label: 'Prompts prontos', icon: '❯', group: 'Ferramentas', render: renderPrompts },
    { id: 'testdata', label: 'Dados de teste', icon: '⛁', group: 'Ferramentas', render: renderTestData },
    { id: 'usage', label: 'Uso das IAs', icon: '◐', group: 'Conta', render: renderUsage },
    { id: 'settings', label: 'Configurações', icon: '⚙', group: 'Conta', render: renderSettings }
];

const ctx = {
    settings: null,
    route: 'home',
    filters: {}, // estado dos filtros por tela (mantido ao navegar)
    async refreshSettings() {
        ctx.settings = await api.getSettings();
        renderSidebar();
        return ctx.settings;
    },
    go(id, params = {}) {
        ctx.route = id;
        ctx.params = params;
        show();
    },
    params: {},
    inbox: 0,
    async refreshInbox() {
        ctx.inbox = ((await api.read('inbox').catch(() => [])) || []).length;
        renderSidebar();
    },
    routes: ROUTES.map(({ id, label, group }) => ({ id, label, group }))
};

// Resumo do uso no rodape: muda de cor perto do limite (80%) e no limite (100%).
function usageLine() {
    const u = ctx.usage;
    if (!u) return null;
    const real = u.quota && !u.quota.unlimited && u.quota.entitlement > 0;
    const limit = real ? u.quota.entitlement : u.rates.copilotLimit;
    const used = real ? u.quota.used : u.month.premium;
    const ratio = limit ? used / limit : 0;
    const cls = ratio >= 1 ? 'bad' : ratio >= 0.8 ? 'warn' : 'on';
    const text = limit ? `Copilot: ${Math.round(used)}/${limit}${real ? '' : ' (est.)'}` : `Uso no mês: ${u.month.requests} req.`;
    return h('button', { class: 'conn', style: 'background:none;border:0;color:inherit;cursor:pointer;padding:0;text-align:left', title: 'Ver o uso das IAs (estimativa)', onclick: () => ctx.go('usage') }, h('span', { class: `dot ${cls}` }), text);
}

function renderSidebar() {
    const side = clear(document.getElementById('sidebar'));
    side.append(h('div', { class: 'brand' }, h('div', { class: 'brand-mark' }, 'Q'), h('div', {}, h('b', {}, 'QualiFlow Hub'), h('small', {}, 'Mesa de trabalho de QA'))));

    let lastGroup;
    for (const route of ROUTES) {
        if (route.group && route.group !== lastGroup) side.append(h('div', { class: 'nav-group' }, route.group));
        lastGroup = route.group;
        side.append(
            h('button', { class: 'nav-item', 'aria-current': ctx.route === route.id ? 'page' : false, onclick: () => ctx.go(route.id) },
                h('span', { class: 'ico', 'aria-hidden': 'true' }, route.icon), route.label, route.badge?.() ? h('span', { class: 'badge info', style: 'margin-left:auto', title: 'Itens recebidos da extensão' }, String(route.badge())) : null)
        );
    }

    const s = ctx.settings || {};
    side.append(h('button', { class: 'nav-item', style: 'margin-top:8px', onclick: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })) }, h('span', { class: 'ico', 'aria-hidden': 'true' }, '⌕'), 'Buscar (Ctrl+K)'));
    side.append(
        h('div', { class: 'sidebar-foot' },
            h('div', { class: 'conn' }, h('span', { class: `dot ${s.has_azureAuth ? 'on' : ''}` }), s.has_azureAuth ? `Azure: ${s.has_azurePat ? 'PAT' : (s.azureUser || 'conectado')}` : 'Azure DevOps desconectado'),
            h('div', { class: 'conn' }, h('span', { class: `dot ${s.selectedAi ? 'on' : ''}` }), `IA: ${s.selectedAi || '—'}`),
            usageLine())
    );
}

let renderToken = 0;
async function show() {
    const token = ++renderToken;
    renderSidebar();
    const main = clear(document.getElementById('main'));
    const route = ROUTES.find((r) => r.id === ctx.route) || ROUTES[0];
    try {
        await route.render(main, ctx, () => token === renderToken);
    } catch (error) {
        if (token !== renderToken) return;
        clear(main).append(h('div', { class: 'empty' }, `Não foi possível carregar esta tela: ${error.message}`));
        toast(error.message, 'error');
    }
}

installGlobalSearch(ctx);
api.on('inbox:changed', async () => { await ctx.refreshInbox(); if (ctx.route === 'home') show(); });
async function refreshUsage() {
    try { ctx.usage = await api.usageSummary(); } catch { ctx.usage = null; }
    renderSidebar();
    if (ctx.route === 'usage') show();
}
api.on('usage:changed', refreshUsage);
api.on('settings:changed', async (info) => {
    await ctx.refreshSettings();
    if (info?.applied) {
        toast(info.applied.length ? `Configurações recebidas da extensão${info.applied.some((k) => /Key|Pat|Token/.test(k)) ? ' (inclui chaves e login)' : ''}${info.applied.includes('backendUrl') ? '; backend: ' + (ctx.settings?.backendUrl || '') : ''}.` : 'A extensão enviou configurações, mas não havia nada novo para aplicar.', 'ok');
        if (['settings', 'home'].includes(ctx.route)) show();
    }
});

(async function boot() {
    try {
        await ctx.refreshSettings();
        await ctx.refreshInbox();
        ctx.usage = await api.usageSummary();
    } catch (error) {
        toast(error.message, 'error');
    }
    show();
})();
