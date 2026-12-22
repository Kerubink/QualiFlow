// Contador de uso das IAs (puro, sem I/O). Os numeros sao ESTIMATIVAS: o backend nao devolve o uso real,
// entao os tokens vem do tamanho do texto (~4 caracteres por token) mais um custo fixo do prompt do backend.
export const PROVIDERS = ['copilot', 'gemini', 'groq'];
export const KINDS = ['generate', 'adapt', 'chat', 'failure', 'estimates', 'coverage', 'deploy', 'other'];
export const MAX_EVENTS = 5000;
export const WARN_AT = 0.8;

// Tokens que o backend acrescenta (templates de prompt, regras, skills) por requisicao a IA. Estimativa conservadora.
export const PROMPT_OVERHEAD = { generate: 3500, adapt: 3000, chat: 400, failure: 900, estimates: 900, coverage: 1500, deploy: 1200, other: 500 };

const SKIP_KEYS = new Set(['aiSettings', 'token', 'progressId']);
const IMAGE_CHARS = 4000; // imagem em data URL conta como ~1000 tokens, nao como o base64 inteiro

// Soma o tamanho de todos os textos do payload, ignorando chaves/tokens e trocando imagens por um valor fixo.
export function payloadChars(value, depth = 0) {
    if (depth > 12 || value == null) return 0;
    if (typeof value === 'string') return value.startsWith('data:') ? IMAGE_CHARS : value.length;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value).length;
    if (Array.isArray(value)) return value.reduce((sum, item) => sum + payloadChars(item, depth + 1), 0);
    if (typeof value === 'object') {
        return Object.entries(value).reduce((sum, [key, item]) => (SKIP_KEYS.has(key) ? sum : sum + key.length + payloadChars(item, depth + 1)), 0);
    }
    return 0;
}

export const estimateTokens = (chars) => Math.max(0, Math.ceil(Number(chars || 0) / 4));

const clampInt = (v, max = 1e9) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));

export function makeEvent({ id, ts, provider, model, kind, inputChars = 0, outputChars = 0, requests = 1, failed = false, source = 'hub', measured = null }) {
    const safeKind = KINDS.includes(kind) ? kind : 'other';
    if (measured) {
        // Valores reais medidos pelo backend (tokens do proprio provedor): sem estimativa nem custo fixo de prompt.
        return {
            id: String(id || `${ts || Date.now()}-${Math.random().toString(36).slice(2, 8)}`).slice(0, 64),
            ts: clampInt(ts || Date.now(), 4e12),
            provider: PROVIDERS.includes(provider) ? provider : 'copilot',
            model: String(model || '').slice(0, 60),
            kind: safeKind,
            requests: clampInt(measured.requests, 500),
            inTok: clampInt(measured.inputTokens),
            outTok: clampInt(measured.outputTokens),
            nanoAiu: clampNum(measured.nanoAiu),
            measured: true,
            failed: Boolean(failed),
            source: source === 'extension' ? 'extension' : 'hub'
        };
    }
    return {
        id: String(id || `${ts || Date.now()}-${Math.random().toString(36).slice(2, 8)}`).slice(0, 64),
        ts: clampInt(ts || Date.now(), 4e12),
        provider: PROVIDERS.includes(provider) ? provider : 'copilot',
        model: String(model || '').slice(0, 60),
        kind: safeKind,
        requests: clampInt(requests, 500),
        inTok: estimateTokens(inputChars) + clampInt(requests, 500) * PROMPT_OVERHEAD[safeKind],
        outTok: estimateTokens(outputChars),
        measured: false,
        failed: Boolean(failed),
        source: source === 'extension' ? 'extension' : 'hub'
    };
}

const clampNum = (v, max = 1e18) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(max, n) : 0; };

// Uso REAL devolvido pelo backend (`usage`): um evento por modelo usado na chamada.
export function eventsFromMeasured(usage, { kind, ts = Date.now(), source = 'hub', failed = false } = {}) {
    if (!usage?.measured || !Array.isArray(usage.models) || !usage.models.length) return [];
    return usage.models.slice(0, 20).map((row, i) => makeEvent({ ts, provider: row.provider, model: row.model, kind, source, failed, measured: row, id: `${ts}-${i}-${Math.random().toString(36).slice(2, 8)}` }));
}

// Cota real do Copilot devolvida pelo SDK: so numeros/datas conhecidos.
export function sanitizeQuota(q, ts = Date.now()) {
    if (!q || typeof q !== 'object') return null;
    const out = { ts: clampInt(ts, 4e12), name: String(q.name || '').slice(0, 40) };
    for (const key of ['entitlement', 'used', 'remainingPercentage', 'overage']) if (Number.isFinite(Number(q[key]))) out[key] = Number(q[key]);
    if (typeof q.unlimited === 'boolean') out.unlimited = q.unlimited;
    if (typeof q.resetDate === 'string' && !Number.isNaN(Date.parse(q.resetDate))) out.resetDate = q.resetDate.slice(0, 40);
    return Object.keys(out).length > 2 ? out : null;
}

// Valida eventos vindos de fora (ponte): so campos conhecidos, numeros limitados, no maximo 100 por envio.
export function sanitizeIncoming(list, now = Date.now()) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const raw of list.slice(0, 100)) {
        if (!raw || typeof raw !== 'object') continue;
        const ts = Number(raw.ts);
        if (!Number.isFinite(ts) || ts < now - 400 * 864e5 || ts > now + 864e5) continue;
        out.push({
            id: `ext-${String(raw.id || '').slice(0, 56)}`,
            ts: Math.round(ts),
            provider: PROVIDERS.includes(raw.provider) ? raw.provider : 'copilot',
            model: String(raw.model || '').slice(0, 60),
            kind: KINDS.includes(raw.kind) ? raw.kind : 'other',
            requests: clampInt(raw.requests, 500),
            inTok: clampInt(raw.inTok),
            outTok: clampInt(raw.outTok),
            nanoAiu: clampNum(raw.nanoAiu),
            measured: raw.measured === true,
            quota: sanitizeQuota(raw.quota, ts),
            failed: Boolean(raw.failed),
            source: 'extension'
        });
    }
    return out;
}

// Junta sem duplicar (por id) e limita o historico.
export function mergeEvents(existing, incoming) {
    const seen = new Set((existing || []).map((e) => e.id));
    const merged = [...(existing || []), ...(incoming || []).filter((e) => !seen.has(e.id))];
    merged.sort((a, b) => a.ts - b.ts);
    return merged.slice(-MAX_EVENTS);
}

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : fallback);

// "modelo=1.5" por linha -> { modelo: 1.5 }
export function parseMultipliers(text) {
    const out = {};
    for (const line of String(text || '').split(/\r?\n/)) {
        const m = /^\s*([^=\s][^=]*?)\s*=\s*([0-9]+(?:[.,][0-9]+)?)\s*$/.exec(line);
        if (m) out[m[1].toLowerCase()] = Number(m[2].replace(',', '.'));
    }
    return out;
}

export function readRates(settings = {}) {
    return {
        copilotLimit: num(settings.usageCopilotLimit, 300),
        tokenLimit: num(settings.usageTokenLimit),
        budget: num(settings.usageBudget),
        copilotPrice: num(settings.usageCopilotPrice, 0.04),
        per1M: { gemini: [num(settings.usageGeminiIn), num(settings.usageGeminiOut)], groq: [num(settings.usageGroqIn), num(settings.usageGroqOut)] },
        multipliers: parseMultipliers(settings.usageMultipliers)
    };
}

export function premiumRequests(event, rates) {
    if (event.provider !== 'copilot') return 0;
    const m = rates.multipliers[String(event.model || '').toLowerCase()];
    return event.requests * (m ?? 1);
}

export function eventCost(event, rates) {
    if (event.provider === 'copilot') return premiumRequests(event, rates) * rates.copilotPrice;
    const [pin, pout] = rates.per1M[event.provider] || [0, 0];
    return (event.inTok * pin + event.outTok * pout) / 1e6;
}

const monthKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const dayKey = (ts) => { const d = new Date(ts); return `${monthKey(ts)}-${String(d.getDate()).padStart(2, '0')}`; };

const blank = () => ({ requests: 0, premium: 0, inTok: 0, outTok: 0, cost: 0, nanoAiu: 0, measuredRequests: 0 });
function add(acc, event, rates) {
    acc.requests += event.requests;
    acc.premium += premiumRequests(event, rates);
    acc.inTok += event.inTok;
    acc.outTok += event.outTok;
    acc.cost += eventCost(event, rates);
    acc.nanoAiu += event.nanoAiu || 0;
    if (event.measured) acc.measuredRequests += event.requests;
}

export function summarize(events, settings, now = Date.now(), quota = null) {
    const rates = readRates(settings);
    const thisMonth = monthKey(now);
    const today = dayKey(now);
    const out = { month: blank(), today: blank(), byProvider: {}, byModel: {}, byKind: {}, bySource: {}, days: [], rates, projection: null, alerts: [], quota: quota || null };
    const perDay = new Map();
    for (const e of events || []) {
        const dk = dayKey(e.ts);
        const cell = perDay.get(dk) || blank();
        add(cell, e, rates);
        perDay.set(dk, cell);
        if (monthKey(e.ts) !== thisMonth) continue;
        add(out.month, e, rates);
        if (dk === today) add(out.today, e, rates);
        for (const [bucket, key] of [['byProvider', e.provider], ['byModel', `${e.provider}:${e.model || 'padrão'}`], ['byKind', e.kind], ['bySource', e.source]]) {
            out[bucket][key] ||= blank();
            add(out[bucket][key], e, rates);
        }
    }
    for (let i = 13; i >= 0; i -= 1) {
        const key = dayKey(now - i * 864e5);
        out.days.push({ day: key, ...(perDay.get(key) || blank()) });
    }
    // Projecao linear do mes pelo ritmo ate hoje.
    const d = new Date(now);
    const elapsed = d.getDate() - 1 + (d.getHours() + d.getMinutes() / 60) / 24;
    const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    if (elapsed >= 1 && out.month.requests > 0) {
        const f = daysInMonth / elapsed;
        out.projection = { premium: out.month.premium * f, tokens: (out.month.inTok + out.month.outTok) * f, cost: out.month.cost * f };
    }
    out.alerts = buildAlerts(out, rates, quota);
    return out;
}

function level(used, limit) {
    if (!limit) return null;
    const ratio = used / limit;
    return ratio >= 1 ? 'danger' : ratio >= WARN_AT ? 'warn' : null;
}

export function buildAlerts(summary, rates, quota = null) {
    const items = [];
    const push = (id, lvl, text) => { if (lvl) items.push({ id, level: lvl, text }); };
    const m = summary.month;
    if (quota && !quota.unlimited && quota.entitlement > 0 && Number.isFinite(quota.used)) {
        // Cota real da conta, informada pelo proprio Copilot: tem prioridade sobre a estimativa e sobre o limite digitado.
        push('copilot', level(quota.used, quota.entitlement), `Copilot (cota real): ${fmt(quota.used)} de ${fmt(quota.entitlement)} requisições premium usadas.`);
    } else {
        push('copilot', level(m.premium, rates.copilotLimit), `Copilot: ${fmt(m.premium)} de ${fmt(rates.copilotLimit)} requisições premium estimadas no mês.`);
    }
    push('tokens', level(m.inTok + m.outTok, rates.tokenLimit), `Tokens estimados no mês: ${fmt(m.inTok + m.outTok)} de ${fmt(rates.tokenLimit)}.`);
    push('budget', level(m.cost, rates.budget), `Custo estimado no mês: US$ ${m.cost.toFixed(2)} de US$ ${rates.budget.toFixed(2)}.`);
    return items;
}

export const fmt = (n) => (Math.round(Number(n || 0) * 10) / 10).toLocaleString('pt-BR');
export const fmtTokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} mil` : String(Math.round(n)));
export const fmtMoney = (n) => `US$ ${Number(n || 0).toFixed(2)}`;

// Contagem de requisicoes a IA numa geracao: decomposicao + N lotes (+1 se o backend avisou a quantidade de lotes).
export function generationRequests(totalBatches) {
    return 1 + Math.max(1, Number(totalBatches) || 1);
}
