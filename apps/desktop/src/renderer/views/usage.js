import { h } from '../lib/dom.js';
import { toast } from '../lib/dom.js';
import { api } from '../lib/api.js';
import { badge, bar, empty, field, pageHead, tile } from '../lib/ui.js';
import { fmt, fmtMoney, fmtTokens } from '../../shared/usage.js';

const PROVIDER = { copilot: 'GitHub Copilot', gemini: 'Gemini', groq: 'Groq' };
const KIND = { generate: 'Geração de CTs', adapt: 'Adaptação de CTs', chat: 'Assistente/Texto', failure: 'Relato de falha', estimates: 'Estimativas', coverage: 'Cobertura', deploy: 'Validação de deploy', other: 'Outros' };
const SOURCE = { hub: 'Hub', extension: 'Extensão' };

function meter(title, used, limit, valueText, limitText, hint) {
    const pct = limit ? Math.round((used / limit) * 100) : 0;
    const cls = !limit ? 'info' : pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : 'ok';
    return h('div', { class: 'card' }, h('h3', {}, title),
        h('div', { class: 'row', style: 'justify-content:space-between;margin-top:8px' }, h('b', { style: 'font-size:var(--qf-text-xl)' }, valueText), h('span', { class: 'meta' }, limit ? `${pct}% de ${limitText}` : 'sem limite definido')),
        limit ? bar(pct, cls) : null,
        hint ? h('p', { class: 'meta', style: 'margin-top:8px' }, hint) : null);
}

function breakdown(title, entries, label) {
    const rows = Object.entries(entries).sort((a, b) => b[1].inTok + b[1].outTok - (a[1].inTok + a[1].outTok));
    return h('div', { class: 'card' }, h('h3', {}, title), rows.length
        ? h('div', { class: 'list', style: 'margin-top:8px' }, rows.map(([key, v]) => h('div', { class: 'row', style: 'justify-content:space-between' },
            h('span', {}, label(key)), h('span', { class: 'meta' }, `${fmt(v.requests)} req · ${fmtTokens(v.inTok + v.outTok)} tokens${v.cost ? ` · ${fmtMoney(v.cost)}` : ''}`))))
        : h('p', { class: 'meta' }, 'Sem uso neste mês.'));
}

function dailyChart(days) {
    const max = Math.max(1, ...days.map((d) => d.inTok + d.outTok));
    return h('div', { class: 'card' }, h('h3', {}, 'Últimos 14 dias (tokens estimados)'),
        h('div', { class: 'row', style: 'align-items:flex-end;gap:6px;height:110px;margin-top:12px' }, days.map((d) => h('div', { style: 'flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%', title: `${d.day}: ${fmtTokens(d.inTok + d.outTok)} tokens, ${fmt(d.requests)} req` },
            h('div', { style: `width:100%;min-height:2px;border-radius:3px;background:var(--qf-accent);height:${Math.max(2, ((d.inTok + d.outTok) / max) * 100)}%` }),
            h('small', { class: 'meta' }, d.day.slice(-2))))));
}

export async function renderUsage(main, ctx, alive) {
    main.append(pageHead('Uso das IAs', 'Controle o consumo para não estourar os limites. Usa os valores reais do backend; o que não vier medido é estimado.'));
    const [summary, settings] = await Promise.all([api.usageSummary(), api.getSettings()]);
    if (!alive()) return;
    const { month, today, rates, projection } = summary;

    const body = h('div', {});
    main.append(body);

    for (const alert of summary.alerts) {
        body.append(h('div', { class: 'card', role: 'alert', style: `margin-bottom:12px;border-color:var(--qf-${alert.level === 'danger' ? 'danger' : 'warning'})` }, badge(alert.level === 'danger' ? 'Limite atingido' : 'Perto do limite', alert.level === 'danger' ? 'bad' : 'warn'), ' ', alert.text));
    }

    const { quota } = summary;
    const realQuota = quota && !quota.unlimited && quota.entitlement > 0;
    const reset = quota?.resetDate ? new Date(quota.resetDate).toLocaleDateString('pt-BR') : null;
    const share = month.requests ? Math.round((month.measuredRequests / month.requests) * 100) : 0;
    const projText = projection ? `No ritmo atual: ~${fmt(projection.premium)} req. premium e ~${fmtTokens(projection.tokens)} tokens até o fim do mês.` : 'A projeção aparece depois de alguns dias de uso.';
    body.append(h('div', { class: 'grid cols-3' },
        realQuota
            ? meter('Copilot — cota real do plano', quota.used, quota.entitlement, fmt(quota.used), fmt(quota.entitlement), `Informado pelo Copilot: ${fmt(quota.remainingPercentage ?? ((1 - quota.used / quota.entitlement) * 100))}% restante${reset ? ` · renova em ${reset}` : ''}. ${projection ? projText : ''}`)
            : meter('Copilot — requisições premium (estimado)', month.premium, rates.copilotLimit, fmt(month.premium), fmt(rates.copilotLimit), `${projText} A cota real aparece depois da primeira chamada ao Copilot medida pelo backend.`),
        meter('Tokens estimados (mês)', month.inTok + month.outTok, rates.tokenLimit, fmtTokens(month.inTok + month.outTok), fmtTokens(rates.tokenLimit), `Entrada ${fmtTokens(month.inTok)} · saída ${fmtTokens(month.outTok)}`),
        meter('Custo estimado (mês)', month.cost, rates.budget, fmtMoney(month.cost), fmtMoney(rates.budget), projection ? `Projeção do mês: ${fmtMoney(projection.cost)}` : null)));
    body.append(h('div', { class: 'grid cols-3', style: 'margin-top:12px' }, tile('Hoje — requisições', fmt(today.requests)), tile('Hoje — tokens', fmtTokens(today.inTok + today.outTok)), tile('Mês — requisições', fmt(month.requests)), tile('Medido pelo backend', month.requests ? `${share}%` : '—'), month.nanoAiu ? tile('Custo medido pelo Copilot', `${fmt(month.nanoAiu / 1e9)} AIU`) : null));

    if (!month.requests && !summary.days.some((d) => d.requests)) body.append(h('div', { style: 'margin-top:12px' }, empty('Nenhum uso registrado ainda. Gere CTs, use o Assistente ou pareie a extensão para ver os números aqui.')));
    body.append(h('div', { class: 'section-title' }, 'Detalhes'), dailyChart(summary.days),
        h('div', { class: 'grid cols-2', style: 'margin-top:12px' },
            breakdown('Por provedor (mês)', summary.byProvider, (k) => PROVIDER[k] || k),
            breakdown('Por modelo (mês)', summary.byModel, (k) => { const [p, m] = k.split(':'); return `${PROVIDER[p] || p} · ${m}`; }),
            breakdown('Por tipo de uso (mês)', summary.byKind, (k) => KIND[k] || k),
            breakdown('Por origem (mês)', summary.bySource, (k) => SOURCE[k] || k)));

    // Limites e precos (tudo editavel; 0 = sem limite)
    const input = (key, hint, step = 'any') => h('input', { class: 'input', type: 'number', min: '0', step, value: String(settings[key] ?? 0), 'aria-label': hint });
    const f = {
        usageCopilotLimit: input('usageCopilotLimit'), usageTokenLimit: input('usageTokenLimit'), usageBudget: input('usageBudget'), usageCopilotPrice: input('usageCopilotPrice'),
        usageGeminiIn: input('usageGeminiIn'), usageGeminiOut: input('usageGeminiOut'), usageGroqIn: input('usageGroqIn'), usageGroqOut: input('usageGroqOut')
    };
    const multipliers = h('textarea', { class: 'input', rows: '4', placeholder: 'claude-sonnet-4.5=1\ngpt-4.1=0', spellcheck: 'false' });
    multipliers.value = settings.usageMultipliers || '';
    body.append(h('div', { class: 'section-title' }, 'Limites e preços'),
        h('div', { class: 'card' }, h('p', { class: 'sub' }, 'Tokens e cota do Copilot são REAIS quando o backend informa o uso (Gemini, Groq e Copilot pelo SDK). Quando não informa, o Hub estima pelo tamanho do texto (~4 caracteres por token) mais um valor fixo de prompt. O limite abaixo vale só enquanto não houver a cota real do Copilot. Use 0 para não ter limite.'),
            h('div', { class: 'grid cols-2' },
                h('div', {}, field('Limite mensal de requisições premium (Copilot)', f.usageCopilotLimit, 'Veja o valor do plano da sua empresa.'), field('Limite mensal de tokens (todas as IAs)', f.usageTokenLimit), field('Orçamento mensal (US$)', f.usageBudget), field('Preço por requisição premium (US$)', f.usageCopilotPrice, 'Usado para estimar o custo do Copilot.')),
                h('div', {}, field('Gemini: US$ por 1M de tokens (entrada)', f.usageGeminiIn), field('Gemini: US$ por 1M de tokens (saída)', f.usageGeminiOut), field('Groq: US$ por 1M de tokens (entrada)', f.usageGroqIn), field('Groq: US$ por 1M de tokens (saída)', f.usageGroqOut))),
            field('Multiplicador premium por modelo do Copilot (um por linha: modelo=valor)', multipliers, 'Modelos não listados contam 1 por requisição.'),
            h('div', { class: 'row' },
                h('button', { class: 'btn primary', onclick: async () => {
                    const patch = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, Math.max(0, Number(el.value) || 0)]));
                    patch.usageMultipliers = multipliers.value;
                    try { await api.updateSettings(patch); await ctx.refreshSettings(); toast('Limites salvos.', 'ok'); ctx.go('usage'); } catch (error) { toast(error.message, 'error'); }
                } }, 'Salvar'),
                h('button', { class: 'btn', onclick: async () => {
                    if (!window.confirm('Zerar todo o histórico de uso estimado?')) return;
                    try { await api.usageClear(); toast('Contagem zerada.', 'ok'); ctx.go('usage'); } catch (error) { toast(error.message, 'error'); }
                } }, 'Zerar contagem'))));
}
