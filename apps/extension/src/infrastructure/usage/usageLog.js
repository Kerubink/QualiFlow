// Fila local de eventos de uso das IAs, enviada ao QualiFlow Hub quando a extensao esta pareada.
// So guarda numeros estimados (nunca texto, chaves ou tokens).
import { getLocalStorage, setLocalStorage } from '../browser/storage.js';
import { buildMeasuredEvents, buildUsageEvent } from '../../domain/aiUsage.js';

const KEY = 'aiUsagePending';
const MAX_PENDING = 300;
let chain = Promise.resolve(); // serializa leituras/escritas para nao perder eventos concorrentes

const enqueue = (task) => {
    const run = chain.then(task, task);
    chain = run.catch(() => {});
    return run;
};

export function recordAiUsage(info) {
    try {
        // Uso real devolvido pelo backend tem prioridade; sem ele, estima pelo tamanho do texto.
        const measured = buildMeasuredEvents(info);
        const events = measured.length ? measured : [buildUsageEvent(info)].filter(Boolean);
        if (!events.length) return;
        enqueue(async () => {
            const data = await getLocalStorage([KEY]);
            const list = Array.isArray(data[KEY]) ? data[KEY] : [];
            await setLocalStorage({ [KEY]: [...list, ...events].slice(-MAX_PENDING) });
        }).catch(() => {});
    } catch {
        // contar nunca pode quebrar a chamada de IA
    }
}

// Tira ate `limit` eventos da fila para enviar; `restoreUsage` devolve se o envio falhar.
export function takePendingUsage(limit = 100) {
    return enqueue(async () => {
        const data = await getLocalStorage([KEY]);
        const list = Array.isArray(data[KEY]) ? data[KEY] : [];
        await setLocalStorage({ [KEY]: list.slice(limit) });
        return list.slice(0, limit);
    });
}

export function restoreUsage(events) {
    return enqueue(async () => {
        const data = await getLocalStorage([KEY]);
        const list = Array.isArray(data[KEY]) ? data[KEY] : [];
        await setLocalStorage({ [KEY]: [...events, ...list].slice(-MAX_PENDING) });
    });
}
