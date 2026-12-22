// Notificacoes do sistema: confere periodicamente sustentacao e liberacao da sprint e avisa so quando algo piora.
import { Notification } from 'electron';
import { boardCall } from './backend.js';
import { getSettings } from './store.js';

const INTERVAL_MS = 10 * 60 * 1000;
let timer = null;
let last = null;

const count = (list, re) => (list || []).filter((c) => re.test(String(c.state || ''))).length;

export function diffSnapshots(prev, next) {
    const msgs = [];
    if (!prev) return msgs;
    if (next.support > prev.support) msgs.push(`${next.support - prev.support} novo(s) card(s) de sustentação`);
    if (next.fixing > prev.fixing) msgs.push(`${next.fixing - prev.fixing} card(s) voltaram para correção`);
    if (next.problems > prev.problems) msgs.push(`${next.problems - prev.problems} card(s) com problema na liberação`);
    return msgs;
}

async function snapshot(settings) {
    const support = await boardCall('supportCards').catch(() => []);
    let problems = 0;
    if (settings.iterationPath) {
        const deploy = await boardCall('deployValidation', { iterationPath: settings.iterationPath }).catch(() => null);
        problems = deploy?.summary?.problemas ?? 0;
    }
    return { support: support.length, fixing: count(support, /corre[cç]|fix/i), problems };
}

async function tick() {
    const settings = getSettings();
    if (!settings.notifyEnabled || !(settings.azureSessionToken || settings.azurePat) || !settings.azureOrg || !settings.azureProject) return;
    try {
        const next = await snapshot(settings);
        const msgs = diffSnapshots(last, next);
        last = next;
        if (msgs.length && Notification.isSupported()) new Notification({ title: 'QualiFlow Hub', body: msgs.join(' · ') }).show();
    } catch {
        // falha de rede nao deve gerar ruido: tenta de novo no proximo ciclo.
    }
}

export function startNotifier() {
    if (timer) return;
    timer = setInterval(tick, INTERVAL_MS);
    setTimeout(tick, 15000);
}

export function resetNotifier() {
    last = null;
}
