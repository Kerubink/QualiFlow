// Casos de uso da ponte com o QualiFlow Hub. Dependencias injetadas (portas): getSettings/saveSettings, hub (cliente), openTab, storage.
import {
    HUB_DEFAULT_URL, actionableCommands, buildCardPayload, buildFailuresPayload, fromHubSettings, normalizeHubUrl, parsePairCode, toHubSettings
} from '../domain/hubBridge.js';

const CURSOR_KEY = 'hubCommandCursor';

export async function getHubStatus(deps) {
    const settings = await deps.getSettings();
    const url = normalizeHubUrl(settings.hubUrl);
    const paired = Boolean(settings.hubToken);
    try {
        const status = await deps.hub.hubStatus(settings);
        // `paired` vindo do Hub e a verdade: o usuario pode ter desfeito o pareamento la.
        return { reachable: true, paired: paired && Boolean(status.paired), version: status.version, url };
    } catch (error) {
        return { reachable: false, paired, url, error: error.message };
    }
}

export async function pairWithHub({ code, url }, deps) {
    const clean = parsePairCode(code);
    if (!clean) throw new Error('O código tem 8 dígitos.');
    const settings = { ...(await deps.getSettings()), hubUrl: normalizeHubUrl(url), hubToken: '' };
    const { token } = await deps.hub.hubPair(settings, clean, 'Extensão QualiFlow (navegador)');
    await deps.saveSettings({ hubUrl: settings.hubUrl, hubToken: token });
    // Pareou: o Hub ja nasce com as configuracoes (e chaves/login) desta extensao. Se falhar, o pareamento vale mesmo assim.
    let synced = [];
    try {
        synced = (await pushSettingsToHub(deps)).applied;
    } catch {
        // o usuario pode usar "Enviar ao Hub" depois
    }
    return { url: settings.hubUrl, synced };
}

export async function unpairFromHub(deps) {
    const settings = await deps.getSettings();
    if (settings.hubToken) await deps.hub.hubUnpair(settings).catch(() => {}); // se o Hub estiver fechado, so esquece o token
    await deps.saveSettings({ hubToken: '' });
    await deps.storage.set({ [CURSOR_KEY]: 0 });
}

async function requirePaired(deps) {
    const settings = await deps.getSettings();
    if (!settings.hubToken) throw new Error('Pareie a extensão com o Hub em Configurações > QualiFlow Hub.');
    return settings;
}

export async function sendCardToHub({ card, provider }, deps) {
    const settings = await requirePaired(deps);
    await deps.hub.hubSendInbox(settings, buildCardPayload(card, provider));
}

export async function sendFailuresToHub({ workItem, failures }, deps) {
    const settings = await requirePaired(deps);
    await deps.hub.hubSendInbox(settings, buildFailuresPayload(workItem, failures));
}

export async function pushSettingsToHub(deps) {
    const settings = await requirePaired(deps);
    const payload = toHubSettings(settings);
    const result = await deps.hub.hubPushSettings(settings, payload);
    return { applied: result.applied || [] };
}

export async function pullSettingsFromHub(deps) {
    const settings = await requirePaired(deps);
    const { settings: hubSettings } = await deps.hub.hubGetSettings(settings);
    const mapped = fromHubSettings(hubSettings);
    if (Object.keys(mapped).length) await deps.saveSettings(mapped);
    return { applied: Object.keys(mapped) };
}

// Um ciclo de long-poll: abre as URLs pedidas pelo Hub. Devolve quantos comandos executou.
export async function pollHubCommands(deps) {
    const settings = await deps.getSettings();
    if (!settings.hubToken) return 0;
    const stored = await deps.storage.get([CURSOR_KEY]);
    const { commands, last } = await deps.hub.hubGetCommands(settings, stored[CURSOR_KEY] || 0);
    if (typeof last === 'number') await deps.storage.set({ [CURSOR_KEY]: last });
    const actions = actionableCommands(commands);
    for (const command of actions) await deps.openTab(command.url);
    return actions.length;
}

// Laco do service worker: repete long-polls ate falhar ou atingir o limite (o alarme reinicia o laco).
// Envia ao Hub o uso estimado das IAs acumulado na extensao. Se falhar, devolve os eventos a fila.
export async function flushUsageToHub(deps) {
    const settings = await deps.getSettings();
    if (!settings.hubToken || !deps.usageLog) return { sent: 0 };
    const events = await deps.usageLog.take(100);
    if (!events.length) return { sent: 0 };
    try {
        await deps.hub.hubPostUsage(settings, events);
        return { sent: events.length };
    } catch (error) {
        await deps.usageLog.restore(events);
        throw error;
    }
}

export function createHubPoller(deps, { maxCycles = 8 } = {}) {
    let running = false;
    return {
        async run() {
            if (running) return;
            running = true;
            try {
                await flushUsageToHub(deps);
                for (let i = 0; i < maxCycles; i += 1) {
                    deps.keepServiceWorkerAlive?.();
                    await pollHubCommands(deps);
                }
            } catch (error) {
                // Hub fechado/despareado: tenta de novo no proximo alarme. 401 = pareamento revogado no Hub.
                if (error?.status === 401) await deps.saveSettings({ hubToken: '' });
            } finally {
                running = false;
            }
        }
    };
}

export { HUB_DEFAULT_URL };
