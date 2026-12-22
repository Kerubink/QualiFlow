// Cache em memoria com validade curta para chamadas pesadas ao board (dashboard etc.).
const store = new Map();

export async function cached(key, ttlMs, loader, force = false) {
    const hit = store.get(key);
    if (!force && hit && Date.now() - hit.at < ttlMs) return hit.value;
    const value = await loader();
    store.set(key, { at: Date.now(), value });
    return value;
}

export function invalidate(prefix = '') {
    for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key);
}

// Le sem carregar: undefined se nao houver (ou se expirou).
export function peek(key, ttlMs) {
    const hit = store.get(key);
    return hit && Date.now() - hit.at < ttlMs ? hit.value : undefined;
}
