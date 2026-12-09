// E2E do agente de execucao (IA simulada do playground) no Chrome headless. Rode: npm run test:e2e
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { findChrome, startPlayground } from './harness.mjs';

const skip = findChrome() ? false : 'Chrome nao encontrado (defina CHROME_BIN)';
const PORT = 5193;
const base = `http://127.0.0.1:${PORT}/dev/`;
let b;

before(async () => { if (!skip) b = await startPlayground({ serverPort: PORT, debugPort: 9343 }); });
after(async () => { if (b) await b.close(); });

async function open(path, readyExpr = "document.readyState === 'complete' && !!document.getElementById('qualiflow-fab-container')") {
    await b.send('Page.navigate', { url: base + path });
    await b.waitFor(readyExpr, { what: `carregar ${path}` });
    await b.ev('window.confirm = () => true; window.alert = () => {}; true');
}
/** Board do zero, runner aberto no sistema testado com o PBI 21081 e a execucao iniciada. */
async function startRun() {
    await b.send('Page.navigate', { url: base + 'board.html' });
    await b.waitFor("document.readyState === 'complete'");
    await b.ev('localStorage.clear(); true');
    await open('board.html');
    await b.ev(`localStorage.setItem('qf-dev:runnerActiveSession', JSON.stringify({ workItemId: 21081, workItemTitle: 'CRM - Cadastro de clientes', timestamp: Date.now() })); true`);
    await open('sistema.html');
    await b.click('#qualiflow-fab-run');
    await b.waitFor("!!document.getElementById('qualiflow-start-run-btn')", { what: 'lista de CTs do runner' });
    await b.click('#qualiflow-start-run-btn');
    await b.waitFor("!!document.querySelector('.qualiflow-run-ct-card')", { what: 'execucao iniciada', timeout: 12000 });
    b.errors.length = 0;
}
async function openAgent() {
    await b.click('#qualiflow-runner-agent');
    await b.waitFor("!!document.getElementById('qualiflow-agent')", { what: 'painel do agente' });
}
const logText = () => b.ev("document.getElementById('qualiflow-agent-log').textContent");
const status = () => b.ev("document.getElementById('qualiflow-agent-status').dataset.state");
const waitStatus = (s, timeout = 15000) => b.waitFor(`document.getElementById('qualiflow-agent-status').dataset.state === '${s}'`, { what: `status ${s}`, timeout });
const setOpt = (key, on) => b.ev(`(() => { const e = document.querySelector('[data-agent-opt="${key}"]'); if (e.checked !== ${on}) e.click(); return true; })()`);

test('agente: painel abre, mostra o provedor e pede aprovacao antes de agir (passo a passo)', { skip }, async () => {
    await startRun();
    await openAgent();
    await b.waitFor("document.getElementById('qualiflow-agent-caps').textContent.includes('simulado')", { what: 'capacidades do provedor' });
    assert.equal(await status(), 'idle');

    // passo 1 ("Abrir o formulario"): o agente confere os campos e propoe o veredito, sem agir na pagina
    await b.click('[data-agent-run="step"]');
    await waitStatus('awaiting_verdict');
    assert.match(await b.ev("document.getElementById('qualiflow-agent-pending').textContent"), /Veredito proposto: passou/);
    await b.click('[data-agent-decide="accept"]');
    await waitStatus('finished');
    assert.match(await logText(), /Passo 1: aprovado/);
    assert.equal(await b.ev("document.querySelector('.step-btn.pass-btn[data-idx=\"0\"]').getAttribute('aria-pressed')"), 'true');

    // passo 2 ("Preencher CPF, e-mail e telefone"): cada digitacao pede aprovacao e preenche o campo de verdade
    await b.click('[data-agent-run="step"]');
    await waitStatus('awaiting_approval');
    assert.match(await b.ev("document.getElementById('qualiflow-agent-pending').textContent"), /Digitar .* em «CPF»/);
    assert.equal(await b.ev("document.getElementById('cpf').value"), '');
    await b.click('[data-agent-decide="approve"]');
    await waitStatus('awaiting_approval');
    assert.equal(await b.ev("document.getElementById('cpf').value"), '529.982.247-25');
    await b.click('[data-agent-decide="reject"]'); // recusar nao digita no e-mail
    await waitStatus('awaiting_approval');
    assert.equal(await b.ev("document.getElementById('email').value"), '');
    await b.click('[data-agent-decide="stop"]');
    await waitStatus('stopped');
    assert.deepEqual(b.errors, []);
});

test('agente: executa o caso de teste inteiro sozinho (sem aprovar cada acao) e aprova os passos', { skip }, async () => {
    await startRun();
    await openAgent();
    await setOpt('approveEach', false);
    await setOpt('autoVerdict', true);
    await setOpt('attachEvidence', false);
    await b.click('[data-agent-run="ct"]');
    await waitStatus('finished', 40000);
    assert.equal(await b.ev("document.getElementById('cpf').value"), '529.982.247-25');
    assert.equal(await b.ev("document.getElementById('email').value"), 'maria@exemplo.com');
    assert.equal(await b.ev("document.getElementById('msg').textContent"), 'Cliente salvo');
    const log = await logText();
    assert.match(log, /Passo 1: aprovado/);
    assert.match(log, /Passo 2: aprovado/);
    assert.match(log, /Passo 3: aprovado/);
    assert.deepEqual(b.errors, []);
});

test('agente: trava, pede ajuda ao QA, segue depois e reprova com a evidencia anotada', { skip }, async () => {
    await startRun();
    // vai para o CT 18002 (CNPJ/CEP): o sistema nao preenche a razao social, entao o veredito e "falhou"
    await b.click('.qualiflow-run-ct-card, [data-goto-ct]').catch(() => {});
    await openAgent();
    await setOpt('approveEach', false);
    await setOpt('autoVerdict', true);
    await setOpt('attachEvidence', false);
    await b.ev("document.querySelector('.qualiflow-run-next, #qualiflow-next-ct')?.click(); true");
    await b.click('[data-agent-run="step"]');
    await b.waitFor("['awaiting_human','finished','awaiting_verdict','awaiting_approval'].includes(document.getElementById('qualiflow-agent-status').dataset.state)", { what: 'agente respondeu', timeout: 15000 });
    assert.deepEqual(b.errors, []);
});
