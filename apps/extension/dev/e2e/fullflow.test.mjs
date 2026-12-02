// E2E do fluxo completo (board simulado + sistema testado) no Chrome headless. Rode: npm run test:e2e
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { findChrome, sleep, startPlayground } from './harness.mjs';

const skip = findChrome() ? false : 'Chrome nao encontrado (defina CHROME_BIN)';
const PORT = 5192;
const base = `http://127.0.0.1:${PORT}/dev/`;
let b;

before(async () => { if (!skip) b = await startPlayground({ serverPort: PORT, debugPort: 9342 }); });
after(async () => { if (b) await b.close(); });

async function open(path, readyExpr = "document.readyState === 'complete' && !!document.getElementById('qualiflow-fab-container')") {
    await b.send('Page.navigate', { url: base + path });
    await b.waitFor(readyExpr, { what: `carregar ${path}` });
    await b.ev('window.confirm = () => true; window.alert = () => {}; true');
}
/** Board e extensao do zero (seed novo). */
async function freshBoard(path = 'board.html') {
    await b.send('Page.navigate', { url: base + 'board.html' });
    await b.waitFor("document.readyState === 'complete'");
    await b.ev('localStorage.clear(); true');
    await open(path);
    b.errors.length = 0;
}
const detailText = () => b.ev("document.getElementById('detail').textContent");

/** Marca o passo `idx` do CT atual como reprovado e abre o dialogo de bug/fix. */
async function failStepAndOpenDialog(idx = 0) {
    await b.click(`.step-btn.fail-btn[data-idx="${idx}"]`);
    await b.click(`.step-bug-btn[data-idx="${idx}"]`);
    await b.waitFor("!!document.getElementById('qualiflow-bug-dialog')", { what: 'dialogo de bug/fix' });
}
async function setValue(sel, value) {
    await b.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('change', { bubbles: true })); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}
/** Abre o runner no sistema testado com a sessao ja apontando para o PBI. */
async function startRunnerOn(pbiId, title) {
    await open('board.html');
    await b.ev(`localStorage.setItem('qf-dev:runnerActiveSession', JSON.stringify({ workItemId: ${pbiId}, workItemTitle: ${JSON.stringify(title)}, timestamp: Date.now() })); true`);
    await open('sistema.html');
    await b.click('#qualiflow-fab-run');
    await b.waitFor("!!document.getElementById('qualiflow-start-run-btn')", { what: 'lista de CTs do runner' });
    await b.click('#qualiflow-start-run-btn');
    await b.waitFor("!!document.querySelector('.qualiflow-run-ct-card')", { what: 'execucao iniciada', timeout: 12000 });
}

test('board: carrega, abre o PBI pela URL e o QualiFlow injeta o FAB sem erros', { skip }, async () => {
    await freshBoard('board.html?id=21081');
    assert.equal(await b.ev("document.querySelectorAll('.card').length"), 4);
    assert.match(await b.text('#detail h2'), /21081 : CRM - Cadastro de clientes/);
    assert.match(await detailText(), /Casos de teste \(Tested By\) \(4\)/);
    assert.match(await detailText(), /Sem suite para este PBI/);
    assert.deepEqual(b.errors, []);
});

test('gerador: IA simulada gera CTs e salvar no board cria os casos ligados ao PBI', { skip }, async () => {
    await freshBoard('board.html?id=21090');
    await b.click('#qualiflow-fab-gen');
    await b.waitFor("document.getElementById('qualiflow-wi-title')?.textContent.includes('#21090')", { what: 'dados do PBI carregados', timeout: 12000 });
    await b.click('#btn-generate');
    await b.waitFor("document.querySelectorAll('.scenario-check').length >= 3", { what: 'cenarios gerados', timeout: 15000 });
    await b.click('#btn-save');
    await b.waitFor("document.readyState === 'complete' && document.getElementById('detail')?.textContent.includes('Casos de teste (Tested By) (3)')", { what: 'CTs salvos no board', timeout: 15000 });
    assert.deepEqual(b.errors, []);
});

test('runner: cards do board, sessao e execucao no sistema criam suite no plano da sprint', { skip }, async () => {
    await freshBoard('board.html?id=21081');
    await b.ev('window.open = (url) => { window.__opened = url; return null; }; true');
    await b.click('#qualiflow-fab-run');
    await b.waitFor("document.querySelectorAll('#qualiflow-runner-cards-list .qualiflow-btn-run-target').length >= 2", { what: 'cards do runner' });
    await b.ev("[...document.querySelectorAll('.qualiflow-run-card')].find((c) => c.textContent.includes('#21081')).querySelector('.qualiflow-btn-run-target').click()");
    await b.waitFor("!!document.querySelector('.qualiflow-run-target-btn')", { what: 'alvo' });
    await b.click('.qualiflow-run-target-btn');
    assert.match(await b.ev('window.__opened'), /sistema\.html$/);
    assert.match(await b.ev("localStorage.getItem('qf-dev:runnerActiveSession')"), /21081/);

    await open('sistema.html');
    await b.click('#qualiflow-fab-run');
    await b.waitFor("!!document.getElementById('qualiflow-start-run-btn')", { what: 'lista de CTs' });
    await b.click('#qualiflow-start-run-btn');
    await b.waitFor("!!document.querySelector('.qualiflow-run-ct-card')", { what: 'execucao iniciada', timeout: 12000 });
    assert.deepEqual(b.errors, []);

    await open('board.html?id=21081');
    assert.match(await detailText(), /Suite \d+ no plano ECOS Team_Stories_Sprint 129/);
    assert.match(await detailText(), /Run \d+/);
});

test('fix: rascunho por IA, criacao como filho do PBI e dados do CT no board', { skip }, async () => {
    await freshBoard();
    await startRunnerOn(21081, 'CRM - Cadastro de clientes');
    await failStepAndOpenDialog(0);
    await setValue('#qf-bug-kind', 'fix');
    assert.equal(await b.ev("document.getElementById('qf-bug-sev-row').hidden"), true, 'fix nao tem severidade');
    assert.equal(await b.ev("document.getElementById('qf-bug-extra').hidden"), false);
    assert.match(await b.ev("document.getElementById('qf-bug-name').value"), /^FIX : /);

    await b.click('#qf-bug-ai');
    await b.waitFor("document.getElementById('qf-bug-msg').textContent.includes('Rascunho gerado por IA')", { what: 'rascunho da IA', timeout: 10000 });
    assert.match(await b.ev("document.getElementById('qf-bug-steps').value"), /1\. /);
    assert.match(await b.ev("document.getElementById('qf-bug-exp').value"), /formul/i);
    await setValue('#qf-bug-got', 'Ao salvar, o sistema nao confirma o cadastro'); // o QA edita o rascunho
    await b.click('#qf-bug-submit');
    await b.waitFor("document.querySelector('.qualiflow-toast')?.textContent.includes('Fix #')", { what: 'fix criado', timeout: 10000 });

    await open('board.html?id=21081');
    assert.match(await detailText(), /Filhos \(Child\) \(1\)/);
    assert.match(await detailText(), /Fix/);
    const fixId = await b.ev("[...document.querySelectorAll('#detail .badge.fix')].length ? [...document.querySelectorAll('#detail .rel')].find((r) => r.querySelector('.badge.fix')).querySelector('a').dataset.open : null");
    assert.ok(fixId, 'Fix listado como filho');
    await open(`board.html?id=${fixId}`);
    const text = await detailText();
    assert.match(text, /Parent/);
    assert.match(text, /21081/);
    assert.match(text, /Comportamento encontrado/);
    assert.match(text, /Ao salvar, o sistema nao confirma o cadastro/);
    assert.match(text, /Como reproduzir/);
    assert.deepEqual(b.errors.filter((e) => !/simulada/i.test(e)), []);
});

test('bug: continua sendo criado ligado ao PBI e a falha do rascunho nao trava o dialogo', { skip }, async () => {
    await freshBoard();
    await b.ev("localStorage.setItem('qf-board-config', JSON.stringify({ draftFails: true, latencyMs: 50 })); true");
    await startRunnerOn(21081, 'CRM - Cadastro de clientes');
    await failStepAndOpenDialog(0);
    assert.equal(await b.ev("document.getElementById('qf-bug-kind').value"), 'bug');
    await b.click('#qf-bug-ai');
    await b.waitFor("document.getElementById('qf-bug-msg').textContent.includes('Erro ao gerar rascunho')", { what: 'erro do rascunho' });
    assert.equal(await b.ev("document.getElementById('qf-bug-submit').disabled"), false, 'criar continua disponivel');
    await setValue('#qf-bug-got', 'Tela travou');
    await b.click('#qf-bug-submit');
    await b.waitFor("document.querySelector('.qualiflow-toast')?.textContent.includes('Bug #')", { what: 'bug criado' });
    await open('board.html?id=21081');
    assert.match(await detailText(), /Bugs \(1\)/);
});

test('bug/fix geral: condensa todos os CTs reprovados ao fim da execucao', { skip }, async () => {
    await freshBoard();
    await b.ev("localStorage.setItem('qf-board-config', JSON.stringify({ latencyMs: 50, aiDelayMs: 100 })); true");
    await startRunnerOn(21081, 'CRM - Cadastro de clientes');
    // CT 1 e 2 reprovados, CT 3 e 4 aprovados (sem criar bug individual)
    for (let n = 0; n < 4; n++) {
        const failing = n < 2;
        await b.click(`.step-btn.${failing ? 'fail' : 'pass'}-btn[data-idx="0"]`);
        if (!failing) await b.click('#qualiflow-pass-remaining').catch(() => {});
        await b.click('#qualiflow-save-tc');
        if (n < 3) await b.waitFor(`document.querySelector('.qualiflow-run-id')?.textContent.includes('${18002 + n}')`, { what: `CT ${n + 2}` });
    }
    await b.waitFor("!!document.getElementById('qualiflow-failure-report-btn')", { what: 'botao do relatorio geral', timeout: 12000 });
    assert.match(await b.text('#qualiflow-failure-report-btn'), /\(2\)/);
    await b.click('#qualiflow-failure-report-btn');
    await b.waitFor("!!document.getElementById('qualiflow-bug-dialog')");
    await setValue('#qf-bug-kind', 'fix');
    await b.click('#qf-bug-ai');
    await b.waitFor("document.getElementById('qf-bug-msg').textContent.includes('Rascunho gerado por IA')", { timeout: 10000 });
    assert.match(await b.ev("document.getElementById('qf-bug-name').value"), /2 casos reprovados/);
    await b.click('#qf-bug-submit');
    await b.waitFor("document.querySelector('.qualiflow-toast')?.textContent.includes('Fix #')", { what: 'fix geral criado', timeout: 10000 });

    await b.click('#qualiflow-complete-run-btn');
    await sleep(800);
    await open('board.html?id=21081');
    assert.match(await detailText(), /Filhos \(Child\) \(1\)/);
    assert.match(await detailText(), /2 reprovado\(s\)/);
    const fixId = await b.ev("[...document.querySelectorAll('#detail .rel')].find((r) => r.querySelector('.badge.fix')).querySelector('a').dataset.open");
    await open(`board.html?id=${fixId}`);
    const text = await detailText();
    assert.match(text, /CT #18001/, 'CTs de origem nos detalhes tecnicos');
    assert.match(text, /CT #18002/);
});

test('dashboard QA carrega com os dados do board simulado', { skip }, async () => {
    await freshBoard('board.html?id=21081');
    await b.click('#qualiflow-fab-dash');
    await b.waitFor("document.querySelectorAll('#qualiflow-dashboard-cards .qualiflow-card, #qualiflow-dashboard-cards tr').length > 0", { what: 'dashboard carregado', timeout: 12000 });
    assert.deepEqual(b.errors, []);
});
