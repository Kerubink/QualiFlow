// Desembrulha { ok, data | error } das chamadas IPC: lanca Error com a mensagem em portugues.
async function unwrap(promise) {
    const result = await promise;
    if (!result?.ok) throw new Error(result?.error || 'Falha inesperada.');
    return result.data;
}

export const api = {
    getSettings: () => unwrap(window.qf.settings.get()),
    updateSettings: (patch) => unwrap(window.qf.settings.update(patch)),
    login: (provider) => unwrap(window.qf.auth.login(provider)),
    cancelLogin: () => unwrap(window.qf.auth.cancel()),
    logout: (provider) => unwrap(window.qf.auth.logout(provider)),
    board: (action, extra) => unwrap(window.qf.board(action, extra)),
    jira: (action, extra) => unwrap(window.qf.jira(action, extra)),
    failureDraft: (payload) => unwrap(window.qf.ai.failure(payload)),
    generate: (payload, onProgress) => {
        const off = onProgress ? window.qf.onProgress(onProgress) : () => {};
        return unwrap(window.qf.ai.generate(payload)).finally(off);
    },
    exportText: (payload) => unwrap(window.qf.exportText(payload)),
    exportPdf: (payload) => unwrap(window.qf.exportPdf(payload)),
    importFile: (payload) => unwrap(window.qf.importFile(payload)),
    chat: (payload) => unwrap(window.qf.ai.chat(payload)),
    estimates: (payload) => unwrap(window.qf.ai.estimates(payload)),
    read: (name) => unwrap(window.qf.data.read(name)),
    write: (name, value) => unwrap(window.qf.data.write(name, value)),
    usageSummary: () => unwrap(window.qf.usage.summary()),
    usageClear: () => unwrap(window.qf.usage.clear()),
    bridgeStatus: () => unwrap(window.qf.bridge.status()),
    bridgePair: () => unwrap(window.qf.bridge.pair()),
    bridgeRevoke: (id) => unwrap(window.qf.bridge.revoke(id)),
    on: (channel, handler) => window.qf.on(channel, handler),
    open: (url) => unwrap(window.qf.openExternal(url))
};
