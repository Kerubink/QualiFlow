// Cliente HTTP da ponte local do QualiFlow Hub (127.0.0.1). So conhece o domain; nunca envia segredos de IA/board.
import { normalizeHubUrl } from '../../domain/hubBridge.js';

const TIMEOUT_MS = 8000;

async function call(settings, method, route, { body, auth = true, timeout = TIMEOUT_MS } = {}) {
    const base = normalizeHubUrl(settings?.hubUrl);
    let response;
    try {
        response = await fetch(`${base}${route}`, {
            method,
            headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(auth && settings?.hubToken ? { Authorization: `Bearer ${settings.hubToken}` } : {}) },
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(timeout)
        });
    } catch {
        throw new Error('QualiFlow Hub não encontrado. Abra o aplicativo e confira a porta.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const err = new Error(data?.error || `Hub respondeu ${response.status}.`);
        err.status = response.status;
        throw err;
    }
    return data;
}

export const hubStatus = (settings) => call(settings, 'GET', '/v1/status');
export const hubPair = (settings, code, client) => call(settings, 'POST', '/v1/pair', { body: { code, client }, auth: false });
export const hubUnpair = (settings) => call(settings, 'DELETE', '/v1/pair');
export const hubSendInbox = (settings, payload) => call(settings, 'POST', '/v1/inbox', { body: payload });
export const hubGetSettings = (settings) => call(settings, 'GET', '/v1/settings');
export const hubPushSettings = (settings, hubSettings) => call(settings, 'POST', '/v1/settings', { body: { settings: hubSettings } });
// Long-poll: o Hub segura a resposta ate chegar um comando (ate ~20 s).
export const hubGetCommands = (settings, after) => call(settings, 'GET', `/v1/commands?after=${Number(after) || 0}&wait=1`, { timeout: 30000 });
export const hubPostUsage = (settings, events) => call(settings, 'POST', '/v1/usage', { body: { events } });
