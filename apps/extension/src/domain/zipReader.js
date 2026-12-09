/* Leitor de ZIP (so a estrutura): lista as entradas e devolve os bytes (comprimidos) de cada uma. Modulo PURO.
 * A descompressao (deflate) e feita por quem chama, com as APIs do navegador. Sem ZIP64 e sem criptografia. */

export const MAX_ZIP_ENTRIES = 300;
const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

/** UTF-8 sem TextDecoder (o dominio nao usa globais de navegador); bytes invalidos viram latin1. */
function utf8(bytes) {
    const latin1 = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
    try {
        return decodeURIComponent(Array.from(bytes, (b) => `%${b.toString(16).padStart(2, '0')}`).join(''));
    } catch {
        return latin1;
    }
}

/** Caminho seguro e normalizado, ou null (absoluto, com `..`, vazio). */
export function safeZipPath(name) {
    const path = String(name ?? '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (!path || path.startsWith('/') || /^[A-Za-z]:/.test(path)) return null;
    if (path.split('/').some((part) => part === '..')) return null;
    return path;
}

/** Entradas de arquivo do ZIP: [{ path, method (0 = guardado, 8 = deflate), uncompressedSize, data: Uint8Array }]. Lanca Error em portugues. */
export function readZipEntries(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.byteLength - 22; i >= Math.max(0, bytes.byteLength - 22 - 65535); i--) {
        if (view.getUint32(i, true) === EOCD_SIG) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('O arquivo não parece ser um ZIP válido.');
    const total = view.getUint16(eocd + 10, true);
    let offset = view.getUint32(eocd + 16, true);
    if (total === 0xffff || offset === 0xffffffff) throw new Error('ZIP64 não é suportado.');
    if (total > MAX_ZIP_ENTRIES) throw new Error(`O ZIP tem arquivos demais (máximo ${MAX_ZIP_ENTRIES}).`);

    const entries = [];
    for (let n = 0; n < total; n++) {
        if (offset + 46 > bytes.byteLength || view.getUint32(offset, true) !== CENTRAL_SIG) throw new Error('ZIP corrompido (diretório central).');
        const flags = view.getUint16(offset + 8, true);
        const method = view.getUint16(offset + 10, true);
        const compressedSize = view.getUint32(offset + 20, true);
        const uncompressedSize = view.getUint32(offset + 24, true);
        const nameLen = view.getUint16(offset + 28, true);
        const extraLen = view.getUint16(offset + 30, true);
        const commentLen = view.getUint16(offset + 32, true);
        const localOffset = view.getUint32(offset + 42, true);
        const rawName = utf8(bytes.subarray(offset + 46, offset + 46 + nameLen));
        offset += 46 + nameLen + extraLen + commentLen;

        if (rawName.endsWith('/')) continue; // pasta
        const path = safeZipPath(rawName);
        if (!path) continue;
        if (flags & 1) throw new Error(`O arquivo "${path}" está protegido por senha.`);
        if (localOffset + 30 > bytes.byteLength || view.getUint32(localOffset, true) !== LOCAL_SIG) throw new Error('ZIP corrompido (cabeçalho local).');
        const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
        if (start + compressedSize > bytes.byteLength) throw new Error('ZIP corrompido (dados truncados).');
        entries.push({ path, method, uncompressedSize, data: bytes.subarray(start, start + compressedSize) });
    }
    return entries;
}
