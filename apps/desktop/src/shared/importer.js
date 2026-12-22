// Importacao/exportacao de cenarios (CSV no estilo Zephyr/Azure e JSON). Modulo PURO.

export function parseCsv(text) {
    const rows = []; let row = []; let field = ''; let quoted = false;
    const src = String(text ?? '').replace(/^﻿/, '');
    const delim = (src.split('\n', 1)[0].match(/;/g) || []).length > (src.split('\n', 1)[0].match(/,/g) || []).length ? ';' : ',';
    for (let i = 0; i < src.length; i += 1) {
        const c = src[i];
        if (quoted) {
            if (c === '"' && src[i + 1] === '"') { field += '"'; i += 1; } else if (c === '"') quoted = false; else field += c;
        } else if (c === '"') quoted = true;
        else if (c === delim) { row.push(field); field = ''; }
        else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i += 1; row.push(field); field = ''; if (row.some((v) => v.trim())) rows.push(row); row = []; }
        else field += c;
    }
    row.push(field);
    if (row.some((v) => v.trim())) rows.push(row);
    return rows;
}

const HEADER_ALIASES = {
    title: ['title', 'titulo', 'título', 'name', 'nome', 'test case', 'caso de teste'],
    action: ['step', 'passo', 'action', 'acao', 'ação', 'test step'],
    expected: ['expected', 'expected result', 'resultado esperado', 'esperado']
};
const norm = (s) => String(s ?? '').trim().toLowerCase();
const indexOfAlias = (header, key) => header.findIndex((h) => HEADER_ALIASES[key].includes(norm(h)));

// Linhas com o mesmo titulo (ou titulo vazio = continuacao) viram passos do mesmo caso.
export function csvToScenarios(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) throw new Error('CSV vazio ou sem linhas de dados.');
    const [header, ...data] = rows;
    const t = indexOfAlias(header, 'title'); const a = indexOfAlias(header, 'action'); const e = indexOfAlias(header, 'expected');
    if (t < 0 || a < 0) throw new Error('O CSV precisa das colunas "Título" e "Passo".');
    const out = [];
    for (const r of data) {
        const title = String(r[t] ?? '').trim();
        if (title) out.push({ title, bdd_description: '', steps: [], parameters: {} });
        const current = out.at(-1);
        if (!current) continue;
        const action = String(r[a] ?? '').trim();
        if (action) current.steps.push({ action, expected: e >= 0 ? String(r[e] ?? '').trim() : '', needs_evidence: false });
    }
    if (!out.length) throw new Error('Nenhum caso de teste encontrado no CSV.');
    return out;
}

export function jsonToScenarios(text) {
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : parsed?.test_cases;
    if (!Array.isArray(list) || !list.length) throw new Error('JSON sem lista de casos de teste.');
    return list.map((c) => ({
        title: String(c.title ?? '').trim() || 'Sem título', bdd_description: String(c.bdd_description ?? ''),
        steps: (Array.isArray(c.steps) ? c.steps : []).map((s) => ({ action: String(s.action ?? ''), expected: String(s.expected ?? ''), needs_evidence: Boolean(s.needs_evidence) })), parameters: c.parameters || {}
    }));
}

export function importScenarios(fileName, text) {
    return /\.json$/i.test(fileName) ? jsonToScenarios(text) : csvToScenarios(text);
}

export function scenariosToCsv(scenarios) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Título', 'Passo', 'Resultado esperado'].map(esc).join(',')];
    for (const s of scenarios || []) {
        (s.steps?.length ? s.steps : [{ action: '', expected: '' }]).forEach((st, i) => lines.push([i === 0 ? s.title : '', st.action, st.expected].map(esc).join(',')));
    }
    return lines.join('\n');
}

export function scenariosToMarkdown(scenarios) {
    return (scenarios || []).map((s, i) => [`### ${i + 1}. ${s.title}`, s.bdd_description ? `\n${s.bdd_description}\n` : '', ...(s.steps || []).map((st, n) => `${n + 1}. ${st.action} → ${st.expected}`)].join('\n')).join('\n\n');
}
