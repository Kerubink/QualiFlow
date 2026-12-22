// Exportar (Markdown/CSV/PDF) e importar arquivos pelo dialogo do sistema. So o processo principal toca o disco.
import { BrowserWindow, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const FILTERS = { md: { name: 'Markdown', extensions: ['md'] }, csv: { name: 'CSV', extensions: ['csv'] }, txt: { name: 'Texto', extensions: ['txt'] }, pdf: { name: 'PDF', extensions: ['pdf'] } };

export async function saveText(win, { defaultName, content, kind }) {
    const ext = FILTERS[kind] ? kind : 'txt';
    const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: String(defaultName || `qualiflow.${ext}`), filters: [FILTERS[ext]] });
    if (canceled || !filePath) return { saved: false };
    fs.writeFileSync(filePath, String(content ?? ''), 'utf8');
    return { saved: true, path: filePath };
}

const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// Markdown simples -> HTML minimo (titulos, listas, paragrafos) para o PDF; todo texto e escapado.
function markdownToHtml(md) {
    return String(md).split('\n').map((l) => {
        if (/^### /.test(l)) return `<h3>${esc(l.slice(4))}</h3>`;
        if (/^## /.test(l)) return `<h2>${esc(l.slice(3))}</h2>`;
        if (/^# /.test(l)) return `<h1>${esc(l.slice(2))}</h1>`;
        if (/^[-•] /.test(l)) return `<li>${esc(l.slice(2))}</li>`;
        return l.trim() ? `<p>${esc(l)}</p>` : '';
    }).join('\n');
}

export async function savePdf(win, { defaultName, markdown }) {
    const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: String(defaultName || 'relatorio.pdf'), filters: [FILTERS.pdf] });
    if (canceled || !filePath) return { saved: false };
    const hidden = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
    try {
        const html = `<!doctype html><meta charset="utf-8"><style>body{font-family:sans-serif;font-size:12pt;padding:24px;color:#111}h1{font-size:20pt}h2{font-size:14pt;margin-top:18px}li{margin-left:18px}</style>${markdownToHtml(markdown)}`;
        await hidden.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
        fs.writeFileSync(filePath, await hidden.webContents.printToPDF({ pageSize: 'A4' }));
        return { saved: true, path: filePath };
    } finally {
        hidden.destroy();
    }
}

export async function openText(win, { extensions = ['csv', 'json'] } = {}) {
    const allowed = extensions.filter((e) => ['csv', 'json', 'txt', 'md'].includes(e));
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Arquivos', extensions: allowed }] });
    if (canceled || !filePaths[0]) return null;
    const stat = fs.statSync(filePaths[0]);
    if (stat.size > MAX_IMPORT_BYTES) throw new Error('Arquivo grande demais (máximo 2 MB).');
    return { name: path.basename(filePaths[0]), text: fs.readFileSync(filePaths[0], 'utf8') };
}
