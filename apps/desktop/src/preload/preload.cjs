// Superficie minima exposta ao renderer (contextBridge). Cada funcao devolve { ok, data | error }.
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('qf', {
    settings: { get: () => call('settings:get'), update: (patch) => call('settings:update', patch) },
    auth: {
        login: (provider) => call('auth:login', provider),
        cancel: () => call('auth:cancel'),
        logout: (provider) => call('auth:logout', provider)
    },
    board: (action, extra) => call('board:call', action, extra),
    jira: (action, extra) => call('jira:call', action, extra),
    exportText: (payload) => call('export:text', payload),
    exportPdf: (payload) => call('export:pdf', payload),
    importFile: (payload) => call('import:open', payload),
    onProgress: (handler) => {
        const listener = (_event, data) => handler(data);
        ipcRenderer.on('ai:progress', listener);
        return () => ipcRenderer.removeListener('ai:progress', listener);
    },
    ai: { chat: (payload) => call('ai:chat', payload), estimates: (payload) => call('ai:estimates', payload), failure: (payload) => call('ai:failure', payload), generate: (payload) => call('ai:generate', payload) },
    data: { read: (name) => call('data:read', name), write: (name, value) => call('data:write', name, value) },
    usage: { summary: () => call('usage:summary'), clear: () => call('usage:clear') },
    bridge: { status: () => call('bridge:status'), pair: () => call('bridge:pair'), revoke: (id) => call('bridge:revoke', id) },
    on: (channel, handler) => {
        if (!['inbox:changed', 'bridge:changed', 'settings:changed', 'usage:changed'].includes(channel)) return () => {};
        const listener = (_event, payload) => handler(payload);
        ipcRenderer.on(channel, listener);
        return () => ipcRenderer.removeListener(channel, listener);
    },
    openExternal: (url) => call('shell:open', url)
});
