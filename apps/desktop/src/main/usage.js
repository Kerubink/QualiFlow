// Registro do uso das IAs (estimativas) e alertas de limite. Os eventos ficam em usage.json (sem segredos).
import { BrowserWindow, Notification } from 'electron';
import { getSettings, readCollection, writeCollection } from './store.js';
import { eventsFromMeasured, makeEvent, mergeEvents, sanitizeQuota, summarize } from '../shared/usage.js';

const load = () => {
    const data = readCollection('usage');
    return { events: Array.isArray(data?.events) ? data.events : [], alerted: data?.alerted || {}, quota: data?.quota || null };
};

function broadcast() {
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('usage:changed', {});
}

// Avisa uma vez por mes e por nivel quando um limite chega a 80% e a 100%.
function notifyThresholds(data) {
    const summary = summarize(data.events, getSettings(), Date.now(), data.quota);
    const month = new Date().toISOString().slice(0, 7);
    for (const alert of summary.alerts) {
        const key = `${month}:${alert.id}:${alert.level}`;
        if (data.alerted[key]) continue;
        data.alerted[key] = true;
        if (Notification.isSupported()) new Notification({ title: alert.level === 'danger' ? 'Limite de IA atingido' : 'Uso de IA perto do limite', body: alert.text }).show();
    }
    for (const key of Object.keys(data.alerted)) if (!key.startsWith(month)) delete data.alerted[key];
}

export function addEvents(events) {
    if (!events?.length) return;
    const data = load();
    data.events = mergeEvents(data.events, events);
    // Cota real do Copilot: guarda a mais recente (vem dentro dos eventos medidos).
    for (const event of events) {
        const quota = sanitizeQuota(event.quota, event.ts);
        if (quota && (!data.quota || quota.ts >= data.quota.ts)) data.quota = quota;
    }
    notifyThresholds(data);
    writeCollection('usage', data);
    broadcast();
}

// Registra uma chamada de IA feita pelo Hub (provedor e modelo vem das configuracoes em uso).
export function recordUsage({ kind, inputChars, outputChars, requests = 1, failed = false, measured = null }) {
    try {
        // Uso REAL devolvido pelo backend (`usage`): tem prioridade sobre a estimativa pelo tamanho do texto.
        const real = eventsFromMeasured(measured, { kind, source: 'hub', failed });
        if (real.length) {
            if (measured.copilotQuota) real[0].quota = measured.copilotQuota;
            addEvents(real);
            return;
        }
        const settings = getSettings();
        const provider = settings.selectedAi;
        const model = settings[`${provider}Model`] || '';
        addEvents([makeEvent({ provider, model, kind, inputChars, outputChars, requests, failed, source: 'hub' })]);
    } catch {
        // contar nunca pode quebrar a chamada de IA
    }
}

export const usageSummary = () => { const data = load(); return summarize(data.events, getSettings(), Date.now(), data.quota); };

export function clearUsage() {
    writeCollection('usage', { events: [], alerted: {}, quota: null });
    broadcast();
    return usageSummary();
}
