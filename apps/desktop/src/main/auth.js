// Login OAuth via navegador do sistema + polling do backend. Salva tokens so no store (cifrado).
import { shell } from 'electron';
import { absoluteBackendUrl, logoutSession, pollLogin, startLogin } from './backend.js';
import { getSettings, updateSettings } from './store.js';

const POLL_MS = 2000;
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const PROVIDERS = {
    microsoft: { tokenKey: 'azureSessionToken', userKey: 'azureUser' },
    github: { tokenKey: 'copilotSessionToken', userKey: 'copilotUser' },
    atlassian: { tokenKey: 'jiraSessionToken', userKey: 'jiraUser' }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let activeLogin = 0;

function userLabel(user) {
    return String(user?.displayName || user?.name || user?.login || user?.email || user?.mail || 'Conectado');
}

export async function login(provider) {
    const config = PROVIDERS[provider];
    if (!config) throw new Error('Provedor inválido.');

    const ticket = ++activeLogin; // um novo login cancela o polling do anterior
    const started = await startLogin(provider);
    await shell.openExternal(absoluteBackendUrl(started.loginPath));

    const deadline = Date.now() + LOGIN_TIMEOUT_MS;
    while (Date.now() < deadline) {
        if (ticket !== activeLogin) throw new Error('Login cancelado.');
        await sleep(POLL_MS);
        const { status, body } = await pollLogin(started.pollPath);
        if (status === 'completed' && body.sessionToken) {
            updateSettings({ [config.tokenKey]: body.sessionToken, [config.userKey]: userLabel(body.user) });
            return { user: getSettings()[config.userKey] };
        }
        if (status === 'expired' || status === 'error') throw new Error(body?.error?.message || 'Login expirado. Tente novamente.');
    }
    throw new Error('Tempo esgotado aguardando o login no navegador.');
}

export function cancelLogin() {
    activeLogin += 1;
}

export async function logout(provider) {
    const config = PROVIDERS[provider];
    if (!config) throw new Error('Provedor inválido.');
    await logoutSession(getSettings()[config.tokenKey]);
    updateSettings({ [config.tokenKey]: '', [config.userKey]: '' });
}
