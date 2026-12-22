// Smoke test visual: abre a janela, navega pelas telas e salva capturas. Uso: electron scripts/smoke.mjs <dir>
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { registerIpc } from '../src/main/ipc.js';
import { initStore, updateSettings } from '../src/main/store.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv.at(-1);
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(out, 'ud-')));

// Sem top-level await: o Electron so emite 'ready' depois de carregar o modulo ESM de entrada.
app.whenReady().then(async () => {
await initStore();
registerIpc();
const node = (id, title, state, liberado, children = []) => ({ id, title, state, type: 'Product Backlog Item', url: `https://dev.azure.com/o/p/_workitems/edit/${id}`, liberado, issues: liberado === 'no' ? ['Sem caso de teste executado'] : [], children, area: id % 2 ? 'Portal' : 'API', tags: id % 2 ? 'Backend' : 'Front', stackTags: id % 2 ? ['Backend'] : ['Front'], qaResponsibles: id % 3 ? ['Kauã'] : ['Marcos'] });
const routes = {
    '/api/board/azure/project-iterations': [{ name: 'Sprint 12', path: 'P\\Sprint 12' }],
    '/api/board/azure/deploy-validation': { iterationPath: 'P\\Sprint 12', summary: { total: 3, liberados: 1, problemas: 1, pendentes: 1 }, items: [node(101, 'Login com SSO', 'Done', 'yes', [node(102, 'Ajustar timeout', 'Done', 'yes')]), node(103, 'Relatório mensal', 'Active', 'no'), node(104, 'Exportar CSV', 'Blocked', 'pending')] },
    '/api/board/azure/support-cards': [{ id: 7, title: 'Erro no login', state: 'Em correção' }, { id: 8, title: 'Lentidão', state: 'New' }],
    '/api/board/azure/dashboard': [
        { id: 101, title: 'Login com SSO', type: 'Product Backlog Item', state: 'Done', iterationPath: 'P\\Sprint 12', url: 'https://x/101', testCases: [{ id: 9, title: 'CT login' }] },
        { id: 103, title: 'Relatório mensal', type: 'Product Backlog Item', state: 'Active', iterationPath: 'P\\Sprint 12', url: 'https://x/103', testCases: [] },
        { id: 105, title: 'Bug no menu', type: 'Bug', state: 'New', iterationPath: 'P\\Sprint 11', url: 'https://x/105', testCases: [] }
    ],
    '/api/board/azure/work-item': { id: 103, url: 'https://x/103', title: 'Relatório mensal', type: 'Product Backlog Item', acceptance_criteria: '<p>Deve exportar PDF</p>', existing_tests: [] },
    '/api/board/azure/test-cases-for-work-item': [{ id: 9, title: 'CT login', steps: [{ order: 1, action: 'Abrir tela', expected: 'Tela aberta' }] }],
    '/api/board/azure/test-points': [{ pointId: 1, planId: 5 }],
    '/api/board/azure/test-run': { success: true, runId: 77 },
    '/api/board/azure/run-results': [{ id: 500, testCase: { id: '9' } }],
    '/api/board/azure/test-result': { success: true },
    '/api/board/azure/complete-run': { success: true },
    '/api/board/azure/bug': { success: true, bugId: 900 },
    '/api/board/azure/test-case': { id: 1 },
    '/api/board/azure/sprint-estimation': { unestimated: [{ id: 103, title: 'Relatório mensal', type: 'PBI', existing_test_count: 2, url: 'https://x' }], reference: [], total: 4 }
};
const fake = http.createServer((req, res) => {
    if (req.url === '/api/scenarios/generate') {
        res.setHeader('Content-Type', 'application/x-ndjson');
        res.write(JSON.stringify({ type: 'progress', stage: 'plan', message: 'Planejando lotes…' }) + '\n');
        res.end(JSON.stringify({ type: 'result', data: { test_cases: [{ title: 'FUNC - Exportar PDF', bdd_description: 'DADO x\nQUANDO y\nENTAO z', steps: [{ action: 'DADO x', expected: 'ok' }] }] } }) + '\n');
        return;
    }
    if (req.url === '/api/failures/draft') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ success: true, report: { title: 'Erro ao exportar', severity: 'high', found_behavior: 'Tela branca', expected_behavior: 'Baixar PDF', technical_details: '', repro_steps: ['Abrir relatório', 'Clicar em exportar'] } })); return; }
    const data = routes[req.url]; res.setHeader('Content-Type', 'application/json');
    const flat = data && !Array.isArray(data) && data.success === true;
    res.end(JSON.stringify(data === undefined ? { success: false, error: { message: 'rota fake ausente' } } : flat ? data : { success: true, data }));
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
updateSettings({ backendUrl: `http://127.0.0.1:${fake.address().port}`, azureSessionToken: 'fake-session', azureUser: 'Silva, Ana', azureOrg: 'https://dev.azure.com/o', azureProject: 'P' });
const win = new BrowserWindow({ width: 1280, height: 820, show: true, webPreferences: { preload: path.join(here, '../src/preload/preload.cjs'), contextIsolation: true, sandbox: true } });
const problems = [];
win.webContents.on('console-message', (_e, level, message) => { if (level >= 2) problems.push(message); });
await win.loadFile(path.join(here, '../src/renderer/index.html'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const names = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.nav-item')].map(b => b.textContent.trim())`);
const click = (label) => win.webContents.executeJavaScript(`[...document.querySelectorAll('.nav-item')].find(b => b.textContent.includes(${JSON.stringify(label)})).click()`);
const run = (code) => Promise.race([win.webContents.executeJavaScript(code), new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT: ' + code.slice(0, 80))), 15000))]);
const shot = async (id) => { await wait(900); fs.writeFileSync(path.join(out, `${id}.png`), (await win.webContents.capturePage()).toPNG()); console.log('shot', id); };
for (const label of process.env.QF_FLOWS_ONLY ? [] : names.filter((n) => !n.includes('Buscar'))) {
    await click(label);
    await shot(label.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase());
}
// Fluxos interativos
await click('Gerador');
await wait(800);
await run(`document.querySelector('input[aria-label="ID do card"]').value='103'; [...document.querySelectorAll('button')].find(b=>b.textContent==='Carregar card').click()`);
await wait(700);
await run(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Gerar cenários')).click()`);
await wait(1200);
await shot('fluxo-gerador');
await click('Falhas');
await wait(500);
await run(`document.querySelector('textarea[placeholder="O que aconteceu de fato"]').value='Tela branca'; [...document.querySelectorAll('button')].find(b=>b.textContent.includes('Redigir com IA')).click()`);
await wait(1200);
await shot('fluxo-bug');
await click('Executar');
await wait(1500);
await run(`const sel=document.querySelector('select[aria-label="Card"]'); sel.value='101'; sel.dispatchEvent(new Event('change')); [...document.querySelectorAll('button')].find(b=>b.textContent.includes('Carregar casos')).click()`);
await wait(1500);
await shot('fluxo-runner');
await run(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Passou').click()`);
await wait(900);
await shot('fluxo-runner-fim');
await run(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true}))`);
await wait(500);
await run(`const i=document.querySelector('input[aria-label="Busca global"]'); i.value='daily'; i.dispatchEvent(new Event('input'))`);
await shot('fluxo-busca');
await run(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))`);
await click('Daily');
await wait(1200);
await run(`[...document.querySelectorAll('.cardrow input')].slice(0,2).forEach(i=>i.click())`);
await shot('fluxo-daily');
console.log('DBG', await run(`(() => { try { const i=document.querySelector('input[aria-label="Buscar cards"]'); if(!i) return 'sem input: '+[...document.querySelectorAll('input')].map(x=>x.getAttribute('aria-label')).join('|'); i.value='relat'; i.dispatchEvent(new Event('input')); return 'ok'; } catch(e) { return 'ERRO '+e.message; } })()`));
await wait(400);
await shot('fluxo-daily-filtrado');
await click('Sprint');
await wait(1200);
await shot('fluxo-sprint');
await click('Uso das IAs');
await wait(600);
await shot('fluxo-uso');
console.log('PROBLEMS', JSON.stringify(problems));
app.exit(0);
});
