// Ponte local Hub <-> extensao: servidor HTTP so em 127.0.0.1, com pareamento e token (protocolo v1, ver docs/BRIDGE.md).
// Nunca expoe segredos: so configuracoes nao secretas, itens da caixa de entrada e comandos de "abrir URL".
import { app, BrowserWindow, Notification, shell } from 'electron';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
    CLIENT_ONLINE_MS, DEFAULT_PORT, MAX_BODY_BYTES, PROTOCOL, acceptSyncSettings, addInbox, bearerOf, commandsAfter, consumePairing, createPairing,
    hashToken, isAllowedHost, isAllowedOrigin, isOpenableUrl, newToken, normalizeInboxItem, pickSyncSettings, pushCommand, tokenMatches
} from '../shared/bridge.js';
import { getSettings, readCollection, updateSettings, writeCollection } from './store.js';
import { addEvents } from './usage.js';
import { resetNotifier } from './notifier.js';
import { sanitizeIncoming } from '../shared/usage.js';

const LONG_POLL_MS = 20000;
let server = null;
let port = DEFAULT_PORT;
let startError = '';
let pairing = null;
let queue = [];
let waiters = [];
const online = new Map(); // clientId -> lastSeen

const clientsFile = () => path.join(app.getPath('userData'), 'bridge-clients.json');
const loadClients = () => { try { return JSON.parse(fs.readFileSync(clientsFile(), 'utf8')); } catch { return []; } };
const saveClients = (list) => fs.writeFileSync(clientsFile(), JSON.stringify(list, null, 2), { mode: 0o600 });

function broadcast(channel, payload) {
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send(channel, payload);
}

function send(res, status, body, origin) {
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (origin) Object.assign(headers, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' });
    res.writeHead(status, headers);
    res.end(JSON.stringify(body));
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0; let tooBig = false; const chunks = [];
        // Acima do limite: descarta o resto (sem derrubar o socket) e responde 413.
        req.on('data', (c) => { size += c.length; if (tooBig) return; if (size > MAX_BODY_BYTES) { tooBig = true; chunks.length = 0; reject(Object.assign(new Error('Corpo grande demais.'), { status: 413 })); } else chunks.push(c); });
        req.on('end', () => { if (tooBig) return; try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(Object.assign(new Error('JSON inválido.'), { status: 400 })); } });
        req.on('error', reject);
    });
}

function authenticate(req) {
    const token = bearerOf(req.headers.authorization);
    if (!token) return null;
    const clients = loadClients();
    const found = clients.find((c) => tokenMatches(token, [c.hash]));
    if (found) online.set(found.id, Date.now());
    return found || null;
}

function flushWaiters() {
    const pending = waiters; waiters = [];
    for (const w of pending) { clearTimeout(w.timer); w.run(); }
}

async function handle(req, res) {
    const origin = req.headers.origin;
    if (!isAllowedHost(req.headers.host, port) || !isAllowedOrigin(origin)) return send(res, 403, { error: 'forbidden' });
    const cors = origin || null;
    if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Origin': origin || '', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '600', Vary: 'Origin' });
        return res.end();
    }
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    const route = `${req.method} ${url.pathname}`;
    const client = authenticate(req);

    try {
        if (route === 'GET /v1/status') return send(res, 200, { app: 'qualiflow-hub', protocol: PROTOCOL, version: app.getVersion(), paired: Boolean(client) }, cors);

        if (route === 'POST /v1/pair') {
            const body = await readBody(req);
            const result = consumePairing(pairing, body.code, Date.now());
            pairing = result.pairing;
            if (!result.ok) return send(res, result.reason === 'locked' ? 429 : 401, { error: result.reason === 'expired' ? 'Código expirado. Gere outro no Hub.' : result.reason === 'locked' ? 'Muitas tentativas. Aguarde 1 minuto.' : 'Código incorreto.' }, cors);
            const token = newToken();
            const entry = { id: hashToken(token).slice(0, 12), hash: hashToken(token), client: String(body.client || 'Extensão QualiFlow').slice(0, 60), pairedAt: Date.now() };
            saveClients([...loadClients(), entry]);
            broadcast('bridge:changed', {});
            return send(res, 200, { token, protocol: PROTOCOL }, cors);
        }

        if (!client) return send(res, 401, { error: 'Não pareado. Gere um código em Configurações > Extensão do navegador.' }, cors);

        if (route === 'DELETE /v1/pair') { saveClients(loadClients().filter((c) => c.id !== client.id)); online.delete(client.id); broadcast('bridge:changed', {}); return send(res, 200, { ok: true }, cors); }

        if (route === 'POST /v1/inbox') {
            const item = normalizeInboxItem(await readBody(req), Date.now());
            writeCollection('inbox', addInbox(readCollection('inbox'), item));
            broadcast('inbox:changed', {});
            if (Notification.isSupported()) new Notification({ title: 'QualiFlow Hub', body: item.type === 'card' ? `Card #${item.card.id} recebido da extensão` : `${item.failures.length} falha(s) recebida(s) da extensão` }).show();
            return send(res, 200, { ok: true, id: item.id }, cors);
        }

        if (route === 'GET /v1/settings') return send(res, 200, { settings: pickSyncSettings(getSettings()) }, cors);
        if (route === 'POST /v1/settings') { const accepted = acceptSyncSettings((await readBody(req)).settings); updateSettings(accepted); resetNotifier(); broadcast('settings:changed', { applied: Object.keys(accepted) }); return send(res, 200, { applied: Object.keys(accepted) }, cors); }

        if (route === 'POST /v1/usage') { const events = sanitizeIncoming((await readBody(req)).events); addEvents(events); return send(res, 200, { accepted: events.length }, cors); }

        if (route === 'GET /v1/commands') {
            const after = Number(url.searchParams.get('after')) || 0;
            const answer = () => send(res, 200, commandsAfter(queue, after, Date.now()), cors);
            const ready = commandsAfter(queue, after, Date.now());
            if (ready.commands.length || url.searchParams.get('wait') !== '1') return answer();
            const waiter = { run: answer, timer: setTimeout(() => { waiters = waiters.filter((w) => w !== waiter); answer(); }, LONG_POLL_MS) };
            waiters.push(waiter);
            req.on('close', () => { clearTimeout(waiter.timer); waiters = waiters.filter((w) => w !== waiter); });
            return undefined;
        }
        return send(res, 404, { error: 'not_found' }, cors);
    } catch (error) {
        return send(res, error.status || 400, { error: error.message || 'Requisição inválida.' }, cors);
    }
}

export function startBridge() {
    if (server) return;
    port = Number(getSettings().bridgePort) || DEFAULT_PORT;
    server = http.createServer((req, res) => { handle(req, res).catch(() => { try { send(res, 500, { error: 'internal' }); } catch { /* resposta ja encerrada */ } }); });
    server.on('error', (error) => { startError = error.code === 'EADDRINUSE' ? `Porta ${port} em uso por outro programa.` : error.message; server = null; broadcast('bridge:changed', {}); });
    server.listen(port, '127.0.0.1', () => { startError = ''; broadcast('bridge:changed', {}); });
}

export function bridgeStatus() {
    const now = Date.now();
    return {
        running: Boolean(server?.listening), port, error: startError,
        pairing: pairing && now < pairing.expiresAt ? { code: pairing.code, expiresAt: pairing.expiresAt } : null,
        clients: loadClients().map((c) => ({ id: c.id, client: c.client, pairedAt: c.pairedAt, online: now - (online.get(c.id) || 0) < CLIENT_ONLINE_MS }))
    };
}

export function startPairing() {
    pairing = createPairing(Date.now());
    return bridgeStatus();
}

export function revokeClient(id) {
    saveClients(loadClients().filter((c) => c.id !== id));
    online.delete(id);
    return bridgeStatus();
}

// Abre a URL no navegador da extensao pareada (se estiver online); senao, no navegador padrao do sistema.
export async function openUrl(url) {
    const target = new URL(String(url));
    if (target.protocol !== 'https:') throw new Error('Só links https são abertos.');
    const anyOnline = bridgeStatus().clients.some((c) => c.online);
    if (anyOnline && isOpenableUrl(target.toString())) {
        queue = pushCommand(queue, { type: 'open-url', url: target.toString() }, Date.now());
        flushWaiters();
        return { via: 'extension' };
    }
    await shell.openExternal(target.toString());
    return { via: 'system' };
}

export function stopBridge() {
    server?.close();
    server = null;
}
