// Regras puras da ponte local Hub <-> extensao (protocolo v1). Sem I/O: tudo recebe "agora" e estado.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const PROTOCOL = 1;
export const DEFAULT_PORT = 47615;
export const PAIR_TTL_MS = 5 * 60 * 1000;
export const MAX_FAILED_PAIRS = 5;
export const LOCKOUT_MS = 60 * 1000;
export const COMMAND_TTL_MS = 10 * 60 * 1000;
export const MAX_COMMANDS = 50;
export const MAX_INBOX = 50;
export const MAX_BODY_BYTES = 256 * 1024;
export const CLIENT_ONLINE_MS = 90 * 1000;

// Configuracoes NAO secretas que podem ser sincronizadas. Chaves de IA e tokens de sessao nunca cruzam a ponte.
export const SYNC_KEYS = ['backendUrl', 'selectedAi', 'geminiModel', 'groqModel', 'copilotModel', 'azureOrg', 'azureProject', 'jiraDomain', 'jiraProjectKey'];

const BOARD_HOSTS = [/^dev\.azure\.com$/, /\.visualstudio\.com$/, /\.atlassian\.net$/];

// Anti DNS-rebinding: so aceita o proprio loopback como Host.
export function isAllowedHost(host, port) {
    return [`127.0.0.1:${port}`, `localhost:${port}`].includes(String(host ?? '').toLowerCase());
}

// Navegador: so a extensao (chrome-extension://). Sem Origin (curl, outros programas) passa e depende do token.
export function isAllowedOrigin(origin) {
    if (origin == null || origin === '') return true;
    return /^(chrome|moz)-extension:\/\/[a-z0-9-]+$/i.test(String(origin));
}

export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

export function tokenMatches(token, hashes) {
    const candidate = Buffer.from(hashToken(token), 'hex');
    return (hashes || []).some((h) => {
        const stored = Buffer.from(String(h), 'hex');
        return stored.length === candidate.length && timingSafeEqual(stored, candidate);
    });
}

export function bearerOf(header) {
    const m = /^Bearer\s+(\S{20,200})$/.exec(String(header ?? ''));
    return m ? m[1] : '';
}

// ---- Pareamento: codigo de 8 digitos, valido por 5 min, uso unico, com bloqueio por tentativas erradas.
export function createPairing(now, rand = () => randomBytes(4).readUInt32BE() % 100000000) {
    return { code: String(rand()).padStart(8, '0'), expiresAt: now + PAIR_TTL_MS, failures: 0, lockedUntil: 0 };
}

export function consumePairing(pairing, code, now) {
    if (!pairing) return { ok: false, reason: 'no_pairing', pairing };
    if (now < pairing.lockedUntil) return { ok: false, reason: 'locked', pairing };
    if (now > pairing.expiresAt) return { ok: false, reason: 'expired', pairing: null };
    const given = Buffer.from(String(code ?? '').replace(/\D/g, '').padStart(8, '0'));
    const real = Buffer.from(pairing.code);
    if (given.length === real.length && timingSafeEqual(given, real)) return { ok: true, pairing: null };
    const failures = pairing.failures + 1;
    return failures >= MAX_FAILED_PAIRS
        ? { ok: false, reason: 'locked', pairing: { ...pairing, failures: 0, lockedUntil: now + LOCKOUT_MS } }
        : { ok: false, reason: 'wrong_code', pairing: { ...pairing, failures } };
}

// ---- URLs que o Hub pode mandar a extensao abrir: so https em hosts de board.
export function isOpenableUrl(url) {
    try {
        const u = new URL(String(url));
        return u.protocol === 'https:' && BOARD_HOSTS.some((re) => re.test(u.hostname));
    } catch {
        return false;
    }
}

export function pushCommand(queue, command, now) {
    const last = queue.at(-1)?.id ?? 0;
    return [...queue.filter((c) => now - c.at < COMMAND_TTL_MS), { ...command, id: last + 1, at: now }].slice(-MAX_COMMANDS);
}

export function commandsAfter(queue, after, now) {
    const fresh = queue.filter((c) => now - c.at < COMMAND_TTL_MS && c.id > (Number(after) || 0));
    return { commands: fresh.map(({ at, ...c }) => c), last: queue.at(-1)?.id ?? Number(after) ?? 0 };
}

// ---- Caixa de entrada (itens enviados pela extensao). Valida e limita tudo que vem de fora.
const clip = (v, n) => String(v ?? '').slice(0, n);

export function normalizeInboxItem(body, now, idSeed = Math.random()) {
    const id = `i${now.toString(36)}${Math.floor(idSeed * 1e6).toString(36)}`;
    if (body?.type === 'card') {
        const c = body.card || {};
        if (!c.id) throw new Error('Card sem id.');
        return { id, type: 'card', at: now, card: {
            id: clip(c.id, 40), title: clip(c.title, 300), type: clip(c.type, 60), url: isOpenableUrl(c.url) ? String(c.url) : '', provider: c.provider === 'jira' ? 'jira' : 'azure',
            description: clip(c.description, 12000), acceptance_criteria: clip(c.acceptance_criteria, 12000), tags: clip(c.tags, 300), areaPath: clip(c.areaPath, 300), iterationPath: clip(c.iterationPath, 300),
            projectKey: clip(c.projectKey, 40), existing_tests: Array.isArray(c.existing_tests) ? c.existing_tests.slice(0, 100).map((t) => ({ id: clip(t?.id, 40), title: clip(t?.title, 300) })) : []
        } };
    }
    if (body?.type === 'failures') {
        const list = Array.isArray(body.failures) ? body.failures.slice(0, 30) : [];
        if (!list.length) throw new Error('Nenhuma falha informada.');
        return { id, type: 'failures', at: now, workItem: { id: clip(body.workItem?.id, 40), title: clip(body.workItem?.title, 300) }, failures: list.map((f) => ({
            id: clip(f?.id ?? f?.testCaseId, 40), title: clip(f?.title, 300), actual: clip(f?.actual, 1500),
            steps: (Array.isArray(f?.steps) ? f.steps.slice(0, 40) : []).map((s, i) => ({ order: s?.order ?? i + 1, action: clip(s?.action, 1500), expected: clip(s?.expected, 1500) }))
        })) };
    }
    throw new Error('Tipo de item desconhecido.');
}

export function addInbox(inbox, item) {
    return [item, ...(inbox || [])].slice(0, MAX_INBOX);
}

export function pickSyncSettings(settings) {
    return Object.fromEntries(SYNC_KEYS.filter((k) => typeof settings?.[k] === 'string').map((k) => [k, settings[k].slice(0, 500)]));
}

// Segredos que a extensao pode ENVIAR ao Hub (o pareamento e o token do Hub autorizam). O Hub nunca os devolve:
// GET /v1/settings so leva SYNC_KEYS. Sao os mesmos que a extensao ja guarda (chaves de IA, PAT e sessoes de login).
export const SECRET_SYNC_KEYS = ['geminiKey', 'groqKey', 'azurePat', 'azureSessionToken', 'copilotSessionToken', 'jiraSessionToken'];
export const ACCEPT_FROM_EXTENSION = [...SYNC_KEYS, ...SECRET_SYNC_KEYS];

const SECRET_SHAPE = /^[\x21-\x7E]{8,4096}$/; // sem espaco nem caractere de controle
const isHttpUrl = (v) => /^https?:\/\/[^\s/]+(\/\S*)?$/i.test(v);

// Valores vazios sao ignorados (sincronizar nunca apaga o que o Hub ja tem).
export function acceptSyncSettings(body) {
    const out = {};
    for (const k of ACCEPT_FROM_EXTENSION) {
        if (typeof body?.[k] !== 'string') continue;
        const secret = SECRET_SYNC_KEYS.includes(k);
        const trimmed = body[k].trim();
        if (secret && trimmed && !SECRET_SHAPE.test(trimmed)) continue; // segredo grande demais ou com espaco: rejeita (cortar o deixaria errado)
        const v = secret ? trimmed : trimmed.slice(0, 500);
        if (!v) continue;
        if (k === 'selectedAi' && !['gemini', 'groq', 'copilot'].includes(v)) continue;
        if (k === 'backendUrl' && !isHttpUrl(v)) continue;
        out[k] = v;
    }
    return out;
}
