// Pagina do board simulado: instala o chrome do "fluxo completo", semeia as configuracoes e carrega o QualiFlow real.
import { messageLog, resetExtensionStorage, subscribe } from './boardChrome.js';
import * as fb from './fakeBoard.js';
import { seedSettings } from './seed.js';
import { DEFAULT_BOARD_CONFIG, boardConfig, resetBoardConfig, setBoardConfig } from './boardConfig.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

await seedSettings(); // configuracoes de demonstracao (IA e Azure simulados)

fb.load(); // garante o seed do board

const state = { tab: 'board', selected: Number(new URLSearchParams(location.search).get('id')) || null };
let lastRendered = '';

const STATES = ['New', 'Active', 'Resolved', 'Done'];
const badgeClass = (t) => (t === 'Bug' ? 'bug' : t === 'Fix' ? 'fix' : t === 'Test Case' ? 'tc' : '');
const link = (id) => `<a data-open="${id}">#${id}</a>`;

function select(id) {
    state.selected = id;
    const url = new URL(location.href);
    if (id) url.searchParams.set('id', id); else url.searchParams.delete('id');
    history.replaceState(null, '', url); // o QualiFlow le o PBI aberto pela URL (?id=)
    render(true);
}

function renderBoard(snap) {
    $('#cols').innerHTML = STATES.map((st) => {
        const cards = snap.cards.filter((c) => c.state === st);
        return `<div class="col"><h3>${st} (${cards.length})</h3>${cards.map((c) => `
            <div class="card${state.selected === c.id ? ' sel' : ''}" data-open="${c.id}" tabindex="0">
              <b>${c.id}</b> ${esc(c.title)}
              <small>${esc(c.iterationPath.split('\\').pop())} · ${snap.testCasesOf(c).length} CT(s)</small>
              <span>${String(c.tags).split(';').filter((t) => t.trim()).map((t) => `<span class="tag">${esc(t.trim())}</span>`).join('')}</span>
            </div>`).join('')}</div>`;
    }).join('');
}

function relList(title, items, extra = () => '') {
    if (!items.length) return '';
    return `<h3>${title} (${items.length})</h3>${items.map((i) => `<div class="rel"><span class="badge ${badgeClass(i.type)}">${esc(i.type)}</span>${link(i.id)} <span>${esc(i.title)}</span><span class="muted">${esc(i.state)}</span>${extra(i)}</div>`).join('')}`;
}

function renderRuns(snap, item) {
    const runs = snap.runsOf(item);
    if (!runs.length) return '';
    return `<h3>Execuções de teste (${runs.length})</h3>${runs.map((r) => {
        const done = r.results.filter((x) => x.state === 'Completed');
        const failed = done.filter((x) => x.outcome === 'Failed').length;
        const passed = done.filter((x) => x.outcome === 'Passed').length;
        return `<div class="rel"><b>Run ${r.id}</b> <span>${esc(r.name)}</span> <span class="muted">${esc(r.state)}</span>
          <span class="ok">${passed} aprovado(s)</span> <span class="fail">${failed} reprovado(s)</span> <span class="muted">${r.results.length - done.length} sem resultado</span></div>`;
    }).join('')}`;
}

function renderDetail(snap) {
    const item = state.selected ? snap.db.items[state.selected] : null;
    if (!item) { $('#detail').innerHTML = '<div class="panel muted">Clique em um card para abrir o work item. O QualiFlow usa o item aberto (<code>?id=</code> na URL).</div>'; return; }

    const parents = item.relations.filter((r) => r.rel.includes('Hierarchy-Reverse')).map((r) => snap.db.items[r.id]).filter(Boolean);
    const isPbi = !['Test Case', 'Bug', 'Fix'].includes(item.type);
    const html = [];
    html.push(`<div class="panel"><span class="badge ${badgeClass(item.type)}">${esc(item.type)}</span> <h2>${item.id} : ${esc(item.title)}</h2>
      <div class="meta">Estado: <b>${esc(item.state)}</b> · Iteration: ${esc(item.iterationPath)} · Área: ${esc(item.areaPath)}${item.severity ? ` · Severidade: ${esc(item.severity)}` : ''}</div>`);
    if (isPbi) {
        html.push(`<div class="row">${STATES.map((s) => `<button class="pg-btn ${s === item.state ? '' : 'secondary'}" data-state="${s}" type="button">${s}</button>`).join('')}</div>`);
    }
    if (parents.length) html.push(`<h3>Parent</h3>${parents.map((p) => `<div class="rel"><span class="badge">${esc(p.type)}</span>${link(p.id)} ${esc(p.title)}</div>`).join('')}`);
    if (item.description) html.push(`<h3>Descrição</h3><div class="field-html">${item.description}</div>`);
    if (item.acceptance_criteria) html.push(`<h3>Critérios de aceite</h3><div class="field-html">${item.acceptance_criteria}</div>`);
    if (item.type === 'Fix') {
        html.push(`<h3>Comportamento encontrado</h3><div class="field-html">${item.found || '<i>vazio</i>'}</div>
          <h3>Comportamento esperado</h3><div class="field-html">${item.expected || '<i>vazio</i>'}</div>
          <h3>Detalhes Técnicos</h3><div class="field-html">${item.technical || '<i>vazio</i>'}</div>
          <h3>Correção</h3><div class="field-html"><i>Click to add Correção. (a ser preenchida pelo dev)</i></div>`);
    }
    if (item.type === 'Bug') html.push(`<h3>Repro Steps</h3><div class="field-html">${item.reproSteps || '<i>vazio</i>'}</div>`);
    if (item.attachments && item.attachments.length) html.push(`<h3>Anexos (${item.attachments.length})</h3>${item.attachments.map((n) => `<div class="rel">${esc(n)}</div>`).join('')}`);
    if (item.type === 'Test Case') {
        html.push(`<h3>Passos</h3><table class="pts"><tr><th>#</th><th>Ação</th><th>Resultado esperado</th></tr>${item.steps.map((s) => `<tr><td>${s.order}</td><td>${esc(s.action)}</td><td>${esc(s.expected)}</td></tr>`).join('')}</table>`);
    }
    if (isPbi) {
        const hit = snap.suiteOf(item);
        html.push(relList('Casos de teste (Tested By)', snap.testCasesOf(item)));
        html.push(relList('Filhos (Child)', snap.childrenOf(item)));
        html.push(relList('Bugs', snap.linkedBugs(item)));
        html.push(`<h3>Test Plan</h3><div class="rel">${hit ? `Suite <b>${hit.suite.id}</b> no plano <b>${esc(hit.plan.name)}</b>` : '<span class="muted">Sem suite para este PBI (o runner cria ao iniciar a execução).</span>'}</div>`);
        html.push(renderRuns(snap, item));
    }
    html.push('</div>');
    $('#detail').innerHTML = html.join('');
}

function renderPlans(snap) {
    $('#tab-plans').innerHTML = snap.db.plans.map((p) => `<div class="panel"><h2 style="font-size:15px">${esc(p.name)} <span class="badge">${p.active ? 'ativo' : 'inativo'}</span></h2>
      <div class="meta">${esc(p.iteration)}</div>
      ${p.suites.length ? p.suites.map((s) => {
        const req = snap.db.items[s.requirementId];
        const tcs = req ? snap.testCasesOf(req) : [];
        return `<div class="rel"><b>${s.requirementId}</b> <span>${esc(req?.title || '')}</span> <span class="muted">(${tcs.length} ponto(s) de teste)</span></div>`;
      }).join('') : '<div class="muted">Nenhuma suite ainda.</div>'}</div>`).join('');
}

function render(force = false) {
    const snap = fb.boardSnapshot();
    const signature = JSON.stringify([snap.db, state.selected, state.tab]);
    if (!force && signature === lastRendered) return;
    lastRendered = signature;
    renderBoard(snap);
    renderPlans(snap);
    renderDetail(snap);
    $('#tab-board').hidden = state.tab !== 'board';
    $('#tab-plans').hidden = state.tab !== 'plans';
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab));
}

document.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open]');
    if (open) { select(Number(open.dataset.open)); return; }
    const st = e.target.closest('[data-state]');
    if (st && state.selected) { fb.updateWorkItemsState([state.selected], st.dataset.state); render(true); }
    const tab = e.target.closest('#tabs button');
    if (tab) { state.tab = tab.dataset.tab; render(true); }
});

// --- opcoes
const cfg = boardConfig();
const bind = (sel, key, kind) => {
    const el = $(sel);
    if (kind === 'check') el.checked = !!cfg[key]; else el.value = cfg[key];
    el.addEventListener('change', () => setBoardConfig({ [key]: kind === 'check' ? el.checked : Number(el.value) }));
};
bind('#o-lat', 'latencyMs', 'number'); bind('#o-ai', 'aiDelayMs', 'number');
bind('#o-save', 'saveFails', 'check'); bind('#o-bug', 'bugFails', 'check'); bind('#o-attach', 'attachFails', 'check');
bind('#o-draft', 'draftFails', 'check'); bind('#o-gen', 'generateFails', 'check');
void DEFAULT_BOARD_CONFIG;

// --- IA real (Copilot via backend local, pelo proxy /backend do servidor do playground)
const BACKEND_PROXY = `${location.origin}/backend`;
const setStatus = (text) => { $('#copilot-status').textContent = text; };
const readSettings = (keys) => new Promise((resolve) => chrome.storage.local.get(keys, resolve));
async function refreshCopilotStatus() {
    const { copilotSessionToken, selectedAi } = await readSettings(['copilotSessionToken', 'selectedAi']);
    const real = boardConfig().realAi;
    setStatus(copilotSessionToken ? `Conectado ao GitHub${real && selectedAi === 'copilot' ? ' · assistente com IA real' : ''}` : 'Não conectado');
}
$('#o-real').checked = !!cfg.realAi;
$('#o-real').addEventListener('change', async (e) => {
    setBoardConfig({ realAi: e.target.checked });
    await new Promise((resolve) => chrome.storage.local.set(
        e.target.checked ? { selectedAi: 'copilot', copilotBackendUrl: BACKEND_PROXY } : { selectedAi: 'gemini' }, resolve));
    refreshCopilotStatus();
});
document.addEventListener('qf-dev:login-url', (e) => {
    const box = $('#copilot-link');
    box.hidden = false;
    box.textContent = '';
    const a = document.createElement('a');
    a.href = e.detail; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Abrir login do GitHub (se a aba não abriu)';
    box.appendChild(a);
});
$('#copilot-login').addEventListener('click', () => {
    setStatus('Iniciando login…');
    chrome.runtime.sendMessage({ action: 'COPILOT_AUTH_START', backendUrl: BACKEND_PROXY }, (start) => {
        if (!start?.success) { setStatus(`Falha ao iniciar: ${start?.error || 'sem resposta'}`); return; }
        setStatus('Aguardando você autorizar no GitHub…');
        const deadline = Date.now() + 3 * 60 * 1000;
        const poll = () => chrome.runtime.sendMessage({ action: 'COPILOT_AUTH_POLL', backendUrl: BACKEND_PROXY, pollPath: start.pollPath }, (r) => {
            if (r?.success && r.status === 'completed') { $('#copilot-link').hidden = true; refreshCopilotStatus(); return; }
            if (!r?.success) { setStatus(`Falha no login: ${r?.error || 'sem resposta'}`); return; }
            if (Date.now() > deadline) { setStatus('Tempo esgotado. Clique em Entrar de novo.'); return; }
            setTimeout(poll, 2000);
        });
        poll();
    });
});
refreshCopilotStatus();

$('#reset-board').addEventListener('click', () => {
    if (!confirm('Voltar o board, as configurações e o estado do runner ao início?')) return;
    fb.resetBoard();
    resetBoardConfig();
    resetExtensionStorage();
    location.href = './board.html';
});

// --- log de mensagens
function renderLog() {
    $('#log-count').textContent = String(messageLog.length);
    $('#log').innerHTML = messageLog.map((m) => {
        const failed = m.response && m.response.error;
        const json = esc(JSON.stringify({ requisicao: m.request, resposta: m.response ?? 'aguardando...' }, null, 2));
        return `<details><summary><span class="act${failed ? ' err' : ''}">${esc(m.action)}</span> <small>${m.time.toLocaleTimeString('pt-BR')}${failed ? ' - erro' : ''}</small></summary><pre>${json}</pre></details>`;
    }).join('') || '<small>Nenhuma mensagem ainda.</small>';
}
subscribe(() => { renderLog(); render(); });
renderLog();
render(true);
setInterval(() => render(), 1500); // o runner (outra aba) altera o board: reflete aqui
window.addEventListener('storage', () => render());

// --- QualiFlow real (FAB + gerador + dashboard + runner cards), igual ao content script da extensao
await import('../src/presentation/content/main.js');
