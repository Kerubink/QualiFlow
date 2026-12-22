// Pontes IPC. O renderer so chama estes canais; segredos nunca voltam a ele.
import { BrowserWindow, ipcMain } from 'electron';
import { aiChat, aiFailureDraft, aiGenerate, aiSuggestEstimates, boardCall, jiraCall } from './backend.js';
import { openText, savePdf, saveText } from './exporter.js';
import { resetNotifier } from './notifier.js';
import { bridgeStatus, openUrl, revokeClient, startPairing } from './bridge.js';
import { clearUsage, usageSummary } from './usage.js';
import { cancelLogin, login, logout } from './auth.js';
import { getPublicSettings, readCollection, updateSettings, writeCollection } from './store.js';

function handle(channel, fn) {
    ipcMain.handle(channel, async (event, ...args) => {
        event.win = BrowserWindow.fromWebContents(event.sender);
        // Aceita so a janela do app (arquivo local), nunca conteudo remoto.
        if (!event.senderFrame?.url?.startsWith('file://')) throw new Error('Origem não autorizada.');
        try {
            return { ok: true, data: await fn.call(event, ...args) };
        } catch (error) {
            return { ok: false, error: error?.message || 'Erro inesperado.' };
        }
    });
}

export function registerIpc() {
    handle('settings:get', () => getPublicSettings());
    handle('settings:update', (patch) => {
        updateSettings(patch);
        resetNotifier();
        return getPublicSettings();
    });
    handle('auth:login', (provider) => login(provider));
    handle('auth:cancel', () => cancelLogin());
    handle('auth:logout', async (provider) => {
        await logout(provider);
        return getPublicSettings();
    });
    handle('board:call', (action, extra) => boardCall(action, extra));
    handle('jira:call', (action, extra) => jiraCall(action, extra));
    handle('ai:failure', (payload) => aiFailureDraft(payload));
    handle('ai:generate', function (payload) {
        const sender = this.sender;
        return aiGenerate(payload, (progress) => { if (!sender.isDestroyed()) sender.send('ai:progress', progress); });
    });
    handle('export:text', function (payload) { return saveText(this.win, payload); });
    handle('export:pdf', function (payload) { return savePdf(this.win, payload); });
    handle('import:open', function (payload) { return openText(this.win, payload); });
    handle('ai:chat', (payload) => aiChat(payload));
    handle('ai:estimates', (payload) => aiSuggestEstimates(payload));
    handle('data:read', (name) => readCollection(name));
    handle('data:write', (name, value) => writeCollection(name, value));
    handle('shell:open', (url) => openUrl(url));
    handle('usage:summary', () => usageSummary());
    handle('usage:clear', () => clearUsage());
    handle('bridge:status', () => bridgeStatus());
    handle('bridge:pair', () => startPairing());
    handle('bridge:revoke', (id) => revokeClient(String(id)));
}
