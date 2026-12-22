// Estimativa de uso das IAs (pura). O backend nao devolve o uso real: tokens = ~4 caracteres por token do texto
// enviado/recebido + um custo fixo do prompt do backend por requisicao. O Hub soma e mostra os limites.
const KIND_BY_PATH = [
    ['/api/scenarios/generate', 'generate'],
    ['/api/scenarios/adapt', 'adapt'],
    ['/api/coverage/evaluate', 'coverage'],
    ['/api/copilot/evaluate', 'coverage'],
    ['/api/assistant/chat', 'chat'],
    ['/api/agent/step', 'chat'],
    ['/api/run/plan', 'chat'],
    ['/api/failures/draft', 'failure'],
    ['/api/estimates/suggest', 'estimates'],
    ['/api/deploy/', 'deploy']
];

// Tokens do prompt do backend por requisicao (mesmos valores do Hub).
const PROMPT_OVERHEAD = { generate: 3500, adapt: 3000, chat: 400, failure: 900, estimates: 900, coverage: 1500, deploy: 1200, other: 500 };
const PROVIDERS = ['copilot', 'gemini', 'groq'];
const SKIP_KEYS = new Set(['aiSettings', 'token', 'progressId']);
const IMAGE_CHARS = 4000;

export function aiKindForPath(path) {
    const clean = String(path || '').split('?')[0];
    const hit = KIND_BY_PATH.find(([prefix]) => clean.startsWith(prefix));
    return hit ? hit[1] : null;
}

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

// Geracao: 1 decomposicao + 1 requisicao por lote; adaptacao: 1 (+RTM no backend nao usa IA).
export function requestsFor(kind, totalBatches = 0) {
    if (kind === 'generate') return 1 + Math.max(1, Number(totalBatches) || 1);
    return 1;
}

// Eventos de uso REAIS: o backend devolve `usage` (tokens do proprio provedor, AIU e cota do Copilot) por modelo usado.
export function buildMeasuredEvents({ path, usage, failed = false, now = Date.now() }) {
    const kind = aiKindForPath(path);
    if (!kind || !usage?.measured || !Array.isArray(usage.models) || !usage.models.length) return [];
    return usage.models.slice(0, 20).map((row, index) => {
        const provider = PROVIDERS.includes(row.provider) ? row.provider : 'copilot';
        const event = {
            id: `${now}-${index}-${Math.random().toString(36).slice(2, 10)}`,
            ts: now,
            provider,
            model: String(row.model || '').slice(0, 60),
            kind,
            requests: Math.max(0, Math.round(Number(row.requests) || 0)),
            inTok: Math.max(0, Math.round(Number(row.inputTokens) || 0)),
            outTok: Math.max(0, Math.round(Number(row.outputTokens) || 0)),
            nanoAiu: Math.max(0, Number(row.nanoAiu) || 0),
            measured: true,
            failed: Boolean(failed)
        };
        if (index === 0 && provider === 'copilot' && usage.copilotQuota && typeof usage.copilotQuota === 'object') event.quota = usage.copilotQuota;
        return event;
    });
}

// Evento de uso a partir de uma chamada ao backend. Devolve null quando o caminho nao e uma chamada de IA.
export function buildUsageEvent({ path, payload, result, failed = false, totalBatches = 0, now = Date.now() }) {
    const kind = aiKindForPath(path);
    if (!kind) return null;
    const provider = PROVIDERS.includes(payload?.selectedAi) ? payload.selectedAi : 'copilot';
    const requests = requestsFor(kind, totalBatches);
    return {
        id: `${now}-${Math.random().toString(36).slice(2, 10)}`,
        ts: now,
        provider,
        model: String(payload?.aiSettings?.[`${provider}Model`] || '').slice(0, 60),
        kind,
        requests,
        inTok: Math.ceil(payloadChars(payload) / 4) + requests * PROMPT_OVERHEAD[kind],
        outTok: failed ? 0 : Math.ceil(payloadChars(result) / 4),
        measured: false,
        failed: Boolean(failed)
    };
}
