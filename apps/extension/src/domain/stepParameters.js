/* Parametros @campo dos passos de um Test Case: o Azure guarda os valores no Data Source local do CT e o texto dos
 * passos continua com o @nome. Aqui o runner (e o agente) trocam o @nome pelo valor. Puro: sem DOM nem chrome.* */

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Pares [nome, valor] com valor preenchido, do mais longo ao mais curto (@valor_hora antes de @valor). */
export function parameterEntries(params) {
    if (!params || typeof params !== 'object') return [];
    return Object.entries(params)
        .map(([name, value]) => [String(name).replace(/^@/, ''), String(value ?? '').trim()])
        .filter(([name, value]) => name && value)
        .sort((a, b) => b[0].length - a[0].length);
}

function replaceTokens(text, params, render) {
    let out = String(text ?? '');
    const entries = parameterEntries(params);
    if (!entries.length || !out.includes('@')) return out;
    const re = new RegExp(`(?<![\\w])@(${entries.map(([n]) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w])`, 'g');
    const values = new Map(entries);
    out = out.replace(re, (_m, name) => render(name, values.get(name)));
    return out;
}

/** Texto puro com os valores no lugar dos @parametros (usado no contexto do agente). */
export function applyParameters(text, params) {
    return replaceTokens(text, params, (_name, value) => value);
}

/** HTML ja escapado: o valor aparece destacado e o nome do parametro fica no tooltip. */
export function highlightParameters(escapedHtml, params) {
    return replaceTokens(escapedHtml, params, (name, value) => `<span class="qualiflow-run-param" title="@${escapeHtml(name)}">${escapeHtml(value)}</span>`);
}
