// Teste de integracao da ponte: servidor real do Hub + codigo real da extensao (cliente e casos de uso).
// Uso: electron scripts/bridge-smoke.mjs <pasta-temporaria>
import { app } from 'electron';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv.at(-1);
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(out, 'bridge-')));

const ext = (p) => import(path.resolve(here, '../../extension/src', p));
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`); if (!ok) failed += 1; };
const raw = (port, opts) => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: opts.path || '/v1/status', method: opts.method || 'GET', headers: opts.headers || {} }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); });
    req.on('error', () => resolve({ status: 0, body: '' }));
    if (opts.body) req.write(opts.body);
    req.end();
});

app.whenReady().then(async () => {
    try {
        const { initStore, getSettings, updateSettings, readCollection } = await import('../src/main/store.js');
        const bridge = await import('../src/main/bridge.js');
        const { createHubPoller, ...uc } = await ext('application/hubBridge.js');
        const client = await ext('infrastructure/hub/hubClient.js');
        await initStore();
        updateSettings({ bridgePort: 47631, backendUrl: 'http://localhost:3000', azureOrg: 'https://dev.azure.com/hub-org' });
        bridge.startBridge();
        await new Promise((r) => setTimeout(r, 400));
        const port = 47631;

        // "storage" e settings da extensao em memoria
        const mem = { hubUrl: `http://127.0.0.1:${port}`, geminiKey: 'SEGREDO-GEMINI', azureSessionToken: 'SEGREDO-AZURE', copilotBackendUrl: 'http://ext-backend:3000', selectedAi: 'groq' };
        const opened = [];
        const deps = { getSettings: async () => ({ ...mem }), saveSettings: async (p) => { Object.assign(mem, p); }, hub: client, storage: { get: async (k) => Object.fromEntries(k.map((x) => [x, mem[x]])), set: async (p) => { Object.assign(mem, p); } }, openTab: async (u) => { opened.push(u); }, keepServiceWorkerAlive() {} };

        check('status sem pareamento', (await uc.getHubStatus(deps)).reachable === true && (await uc.getHubStatus(deps)).paired === false);
        const noPair = await uc.pairWithHub({ code: '12345678', url: mem.hubUrl }, deps).then(() => 'aceitou', (e) => e.message);
        check('pareamento sem codigo ativo e recusado', /incorreto|expirado|código/i.test(noPair), noPair);

        const code = bridge.startPairing().pairing.code;
        // codigo errado x5 => bloqueio 429, mesmo com o certo depois
        let last;
        for (let i = 0; i < 5; i += 1) last = await raw(port, { method: 'POST', path: '/v1/pair', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: '00000000' }) });
        check('5 codigos errados bloqueiam (429)', last.status === 429, String(last.status));
        const locked = await raw(port, { method: 'POST', path: '/v1/pair', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
        check('codigo certo durante bloqueio e recusado', locked.status === 429, String(locked.status));
        bridge.startPairing(); // novo pareamento limpa o bloqueio
        await uc.pairWithHub({ code: bridge.bridgeStatus().pairing.code, url: mem.hubUrl }, deps);
        check('pareamento com codigo certo salva o token', typeof mem.hubToken === 'string' && mem.hubToken.length > 20);
        check('codigo e de uso unico', bridge.bridgeStatus().pairing === null);
        const st = await uc.getHubStatus(deps);
        check('status pareado', st.paired === true);

        // seguranca
        check('sem token => 401', (await raw(port, { path: '/v1/settings' })).status === 401);
        check('token errado => 401', (await raw(port, { path: '/v1/settings', headers: { Authorization: 'Bearer ' + 'x'.repeat(43) } })).status === 401);
        check('Host forjado (DNS rebinding) => 403', (await raw(port, { path: '/v1/status', headers: { Host: 'evil.com' } })).status === 403);
        check('Origin de site comum => 403', (await raw(port, { path: '/v1/status', headers: { Origin: 'https://evil.com' } })).status === 403);
        check('Origin de extensao passa', (await raw(port, { path: '/v1/status', headers: { Origin: 'chrome-extension://abcdefghijklmnop' } })).status === 200);
        check('corpo gigante => 413', (await raw(port, { method: 'POST', path: '/v1/inbox', headers: { Authorization: `Bearer ${mem.hubToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'card', card: { id: 1, description: 'x'.repeat(300000) } }) })).status === 413);

        // extensao -> Hub: card e falhas
        await uc.sendCardToHub({ card: { id: 321, title: 'Card da extensão', type: 'PBI', url: 'https://dev.azure.com/o/p/_workitems/edit/321', acceptance_criteria: '<p>x</p>', existing_tests: [{ id: 5, title: 'CT' }] }, provider: 'azure' }, deps);
        await uc.sendFailuresToHub({ workItem: { id: 321, title: 'Card' }, failures: [{ id: 5, title: 'CT', actual: 'erro', steps: [{ action: 'a', expected: 'b' }] }] }, deps);
        const inbox = readCollection('inbox') || [];
        check('inbox recebeu card e falhas', inbox.length === 2 && inbox.some((i) => i.type === 'card' && i.card.id === '321') && inbox.some((i) => i.type === 'failures'));

        // sincronizacao: sem segredos e backendUrl protegido
        const pulled = await uc.pullSettingsFromHub(deps);
        check('importar do Hub traz so configuracoes, sem sobrescrever segredos', pulled.applied.includes('copilotBackendUrl') && mem.azureOrg === 'https://dev.azure.com/hub-org' && mem.geminiKey === 'SEGREDO-GEMINI');
        const pushed = await uc.pushSettingsToHub(deps);
        const hubNow = getSettings();
        check('pareamento/envio leva ao Hub backend, chaves de IA e logins da extensao', pushed.applied.includes('geminiKey') && hubNow.geminiKey === 'SEGREDO-GEMINI' && hubNow.azureSessionToken === 'SEGREDO-AZURE' && hubNow.backendUrl === 'http://ext-backend:3000', JSON.stringify(pushed));
        const hostile = await client.hubPushSettings(await deps.getSettings(), { backendUrl: 'javascript:alert(1)', geminiKey: 'tem espaco', bridgePort: '1' }).catch((e) => e);
        check('valores invalidos e chaves desconhecidas sao ignorados', getSettings().backendUrl === 'http://ext-backend:3000' && getSettings().bridgePort === 47631 && getSettings().geminiKey === 'SEGREDO-GEMINI', JSON.stringify(hostile));
        check('o Hub nunca devolve segredos a extensao', !JSON.stringify(await client.hubGetSettings(await deps.getSettings())).includes('SEGREDO'));
        // Uso das IAs: a extensao envia estimativas, o Hub soma e rejeita lixo
        const { buildUsageEvent } = await import('../../extension/src/domain/aiUsage.js');
        const { usageSummary, clearUsage } = await import('../src/main/usage.js');
        clearUsage();
        const queue = [buildUsageEvent({ path: '/api/assistant/chat', payload: { selectedAi: 'copilot', cardData: 'x'.repeat(400), aiSettings: { copilotModel: 'claude-sonnet-4.5', geminiKey: 'SEGREDO-GEMINI' } }, result: { reply: 'ok' } }), { id: 'lixo', ts: 1, provider: 'evil', inTok: -9 }];
        const uc2 = { ...deps, usageLog: { take: async () => queue.splice(0, 100), restore: async (e) => { queue.unshift(...e); } } };
        const flushed = await uc.flushUsageToHub(uc2);
        const sum = usageSummary();
        check('uso da extensao chega ao Hub (lixo descartado)', flushed.sent === 2 && sum.month.requests === 1 && sum.bySource.extension?.requests === 1 && !JSON.stringify(sum).includes('SEGREDO'), JSON.stringify(sum.month));
        queue.push(buildUsageEvent({ path: '/api/assistant/chat', payload: { selectedAi: 'copilot' } }));
        const down = { ...uc2, hub: { ...client, hubPostUsage: async () => { throw new Error('Hub fechado'); } } };
        await uc.flushUsageToHub(down).catch(() => {});
        check('falha no envio devolve os eventos a fila', queue.length === 1);
        clearUsage();

        // Hub -> extensao: long-poll entrega "abrir URL" rapido, e bloqueia URL fora de board
        const poller = uc.pollHubCommands(deps);
        await new Promise((r) => setTimeout(r, 300));
        const t0 = Date.now();
        const via = await bridge.openUrl('https://dev.azure.com/o/p/_workitems/edit/321');
        await poller;
        check('Hub abre URL pela extensao (long-poll)', via.via === 'extension' && opened[0] === 'https://dev.azure.com/o/p/_workitems/edit/321' && Date.now() - t0 < 3000, JSON.stringify({ via, opened }));
        const nonBoard = await bridge.openUrl('https://example.com/x').catch((e) => e);
        check('URL fora de board nao vai pela extensao', !(nonBoard?.via === 'extension') && opened.length === 1);

        // despareamento pelo lado da extensao
        await uc.unpairFromHub(deps);
        check('despareamento limpa token e cliente do Hub', !mem.hubToken && bridge.bridgeStatus().clients.length === 0);
        check('apos desparear: 401', (await raw(port, { path: '/v1/settings', headers: { Authorization: 'Bearer ' + 'x'.repeat(43) } })).status === 401);

        // PAT do Azure: header X-Azure-Pat (prioridade sobre OAuth), sem Authorization; descoberta so com OAuth
        const seen = [];
        const fakeBackend = http.createServer((req, res) => { seen.push(req.headers); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ success: true, data: [{ name: 'Sprint 1', path: 'P\\\\Sprint 1' }] })); });
        await new Promise((r) => fakeBackend.listen(47632, '127.0.0.1', r));
        const { boardCall } = await import('../src/main/backend.js');
        updateSettings({ backendUrl: 'http://127.0.0.1:47632', azureOrg: 'https://dev.azure.com/o', azureProject: 'P', azureSessionToken: 'sessao-oauth', azurePat: 'pat-de-teste' });
        await boardCall('iterations');
        check('PAT tem prioridade e vai em X-Azure-Pat', seen[0]['x-azure-pat'] === 'pat-de-teste' && !seen[0].authorization, JSON.stringify(seen[0]));
        await boardCall('organizations').catch(() => {});
        check('descoberta usa a sessao OAuth, nao o PAT', seen[1]?.authorization === 'Bearer sessao-oauth' && !seen[1]?.['x-azure-pat'], JSON.stringify(seen[1]));
        updateSettings({ azureSessionToken: '' });
        const patOnly = await boardCall('projects', { orgUrl: 'x' }).catch((e) => e.message);
        check('descoberta so com PAT explica o que fazer', /manualmente/.test(patOnly), String(patOnly));
        updateSettings({ azureSessionToken: '', azurePat: '' });
        const none = await boardCall('iterations').catch((e) => e.message);
        check('sem PAT nem login: erro claro', /PAT|login/i.test(none), String(none));
        // chat: o backend espera `text` em cada mensagem
        let chatBody = null;
        fakeBackend.removeAllListeners('request');
        fakeBackend.on('request', (req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { chatBody = JSON.parse(b || '{}'); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ success: true, reply: 'ok', usage: { measured: true, requests: 1, inputTokens: 777, outputTokens: 33, models: [{ provider: 'gemini', model: 'g', requests: 1, inputTokens: 777, outputTokens: 33, nanoAiu: 0 }], copilotQuota: { name: 'premium_interactions', entitlement: 300, used: 42, remainingPercentage: 86 } } })); }); });
        updateSettings({ geminiKey: 'chave-de-teste' });
        const { aiChat } = await import('../src/main/backend.js');
        await aiChat({ instructions: 'x', messages: [{ role: 'user', content: 'oi' }] });
        check('chat envia `text` e nao `content`', chatBody?.messages?.[0]?.text === 'oi' && !('content' in chatBody.messages[0]), JSON.stringify(chatBody?.messages));
        const { usageSummary: realSummary, clearUsage: clearReal } = await import('../src/main/usage.js');
        const real = realSummary();
        check('uso REAL do backend entra no contador (sem estimativa) com a cota do Copilot', real.month.inTok === 777 && real.month.outTok === 33 && real.month.measuredRequests === 1 && real.quota?.used === 42, JSON.stringify({ m: real.month, q: real.quota }));
        clearReal();
        fakeBackend.close();
    } catch (error) {
        check('execucao sem excecao', false, error.stack || String(error));
    }
    console.log(failed ? `RESULTADO: ${failed} falha(s)` : 'RESULTADO: tudo certo');
    app.exit(failed ? 1 : 0);
});
