/* Imagens do card e prints do QA para a geracao: quais URLs buscar e quanto reduzir. Puro: sem DOM, fetch ou chrome.* */

export const MAX_IMAGES = 6;
export const MAX_SIDE = 1600;
export const MAX_DATA_URL_CHARS = 1_400_000;

const decodeAttr = (s) => String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** URLs de <img src="..."> do HTML do card (sem duplicadas, sem data: URIs), na ordem em que aparecem. */
export function extractImageUrls(...htmlParts) {
    const seen = new Set();
    const urls = [];
    for (const html of htmlParts) {
        for (const match of String(html || '').matchAll(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
            const url = decodeAttr(match[1] ?? match[2] ?? '').trim();
            if (!url || url.startsWith('data:') || seen.has(url)) continue;
            seen.add(url);
            urls.push(url);
        }
    }
    return urls;
}

/** So busca imagens http(s) da propria origem da pagina ou de hosts do Azure DevOps/Jira (onde o cookie do QA vale). */
export function isFetchableImageUrl(url, pageHref) {
    try {
        const target = new URL(url, pageHref);
        if (!['http:', 'https:'].includes(target.protocol)) return false;
        if (target.origin === new URL(pageHref).origin) return true;
        return /(^|\.)(dev\.azure\.com|visualstudio\.com|atlassian\.net)$/i.test(target.hostname);
    } catch {
        return false;
    }
}

/** URL absoluta a partir de um src relativo. */
export function resolveImageUrl(url, pageHref) {
    try { return new URL(url, pageHref).href; } catch { return null; }
}

/** Tamanho final mantendo a proporcao, com o maior lado limitado a `max` (nunca amplia). */
export function fitWithin(width, height, max = MAX_SIDE) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const scale = Math.min(1, max / Math.max(w, h));
    return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Item no formato do backend: { name, source: 'upload'|'card', dataUrl }. */
export function buildImagePayload(items = []) {
    return items
        .filter((i) => i && typeof i.dataUrl === 'string' && i.dataUrl.length <= MAX_DATA_URL_CHARS && /^data:image\/(png|jpeg);base64,/.test(i.dataUrl))
        .slice(0, MAX_IMAGES)
        .map((i) => ({ name: String(i.name || 'imagem').slice(0, 120), source: i.source === 'card' ? 'card' : 'upload', dataUrl: i.dataUrl }));
}
