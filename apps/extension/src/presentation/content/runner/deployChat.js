/*
 * Chat com a IA da validacao de deploy: tira duvidas sobre o item em foco (isso e bug? bloqueia o deploy?). O backend
 * nao guarda conversa: cada mensagem leva a sessao, o item em foco e os erros de console. So aconselha.
 */
import { escapeHtml } from '../dashboard/helpers.js';
import { sendRuntimeMessage } from '../shared/runtime.js';
import { RuntimeActions } from '../../../contracts/runtimeActions.js';
import { S } from './state.js';
import { D } from './deployStore.js';
import { setupDrag } from './helpers.js';
import { copyText } from './envInfo.js';
import { showToast } from './toast.js';
import { formatProbeEvents, isNoteworthy } from '../../../domain/probeEvents.js';
import { buildRequestMessages, renderAssistantText } from '../../../domain/assistant.js';
import { toChatContext } from '../../../domain/deployValidation.js';

const PANEL_ID = 'qualiflow-deploy-chat';
const QUICK = Object.freeze([
    { label: 'Isso é um bug?', prompt: 'Com base no item em foco e na minha anotação, isso é um bug ou pode ser comportamento esperado? O que eu confirmo antes de reportar?' },
    { label: 'Qual a severidade?', prompt: 'Que severidade e prioridade você daria para este problema e por quê? Ele bloqueia o deploy?' },
    { label: 'O que mais conferir?', prompt: 'O que mais vale conferir nesta tela ou fluxo antes de dar o item como aprovado (regressão e casos de borda)?' },
    { label: 'Analisar console', prompt: 'Analise os erros de console e rede capturados: algum está ligado ao item em foco ou a um bug?' },
    { label: 'Redigir anotação', prompt: 'Redija em 2 frases, para a anotação do item, o que foi encontrado versus o esperado. Baseie-se só no que eu já anotei e nos erros capturados.' }
]);

let history = [];
let busy = false;
let historyKey = '';

export const isChatOpen = () => !!document.getElementById(PANEL_ID);

export function closeChat() {
    document.getElementById(PANEL_ID)?.remove();
    document.removeEventListener('qualiflow:deploy-state', paintChat);
    document.getElementById('qualiflow-deploy-chat-btn')?.setAttribute('aria-pressed', 'false');
}

export function toggleChat(onUseNote) {
    if (isChatOpen()) closeChat(); else openChat(onUseNote);
}

const timeLabel = (t) => new Date(t).toLocaleTimeString('pt-BR');
export const consoleText = () => formatProbeEvents(S.probeEvents.filter(isNoteworthy).slice(-15), timeLabel);

function focusLabel() {
    const c = D.session?.checks.find((x) => x.id === D.focusCheckId);
    return c ? `Em foco: ${c.title}` : 'Sem item em foco: respondo sobre a validação em geral. Use "Perguntar à IA" em um item.';
}

function bubble(m, i) {
    if (m.role === 'user') return `<div class="qualiflow-ai-msg is-user"><div class="qualiflow-ai-bubble">${escapeHtml(m.text)}</div></div>`;
    if (m.pending) return '<div class="qualiflow-ai-msg"><div class="qualiflow-ai-bubble is-pending" role="status">Pensando…</div></div>';
    if (m.error) {
        return `<div class="qualiflow-ai-msg"><div class="qualiflow-ai-bubble is-error" role="alert">${escapeHtml(m.text)}
            <button type="button" class="qualiflow-hub-link" data-dc-retry>Tentar de novo</button></div></div>`;
    }
    return `<div class="qualiflow-ai-msg"><div class="qualiflow-ai-bubble">${renderAssistantText(m.text)}
        <div class="qualiflow-ai-tools"><button type="button" class="qualiflow-hub-link" data-dc-copy="${i}">Copiar</button>
        ${D.focusCheckId ? `<button type="button" class="qualiflow-hub-link" data-dc-note="${i}">Usar na anotação do item</button>` : ''}</div></div></div>`;
}

export function paintChat() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const list = panel.querySelector('#qualiflow-dc-list');
    list.innerHTML = history.length
        ? history.map(bubble).join('')
        : '<p class="qualiflow-hub-muted qualiflow-ai-empty">Tire dúvidas sobre o que você está vendo: eu enxergo os cards, o plano, suas anotações e os erros de console da página.</p>';
    list.scrollTop = list.scrollHeight;
    panel.querySelector('#qualiflow-dc-context').textContent = focusLabel();
    panel.querySelector('#qualiflow-dc-send').disabled = busy;
    panel.querySelectorAll('[data-dc-quick]').forEach((b) => { b.disabled = busy; });
}

function send(text) {
    const clean = String(text || '').trim();
    if (!clean || busy || !D.session) return;
    history.push({ role: 'user', text: clean }, { role: 'assistant', text: '', pending: true });
    busy = true;
    paintChat();
    const context = toChatContext(D.session, D.focusCheckId, consoleText());
    sendRuntimeMessage({ action: RuntimeActions.DEPLOY_ASSISTANT, context, messages: buildRequestMessages(history) }, (res) => {
        busy = false;
        history = history.filter((m) => !m.pending);
        history.push(!res || res.error || !res.reply
            ? { role: 'assistant', error: true, text: `Não consegui responder: ${res?.error || 'sem resposta do assistente'}` }
            : { role: 'assistant', text: res.reply });
        paintChat();
    });
}

/** Abre o chat ja com uma pergunta (botao "Perguntar à IA" do item). */
export function askAbout(checkId, onUseNote) {
    D.focusCheckId = checkId;
    if (!isChatOpen()) openChat(onUseNote);
    paintChat();
    document.getElementById('qualiflow-dc-input')?.focus();
}

function openChat(onUseNote) {
    if (historyKey !== D.session?.id) { history = []; historyKey = D.session?.id || ''; }
    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.className = 'qualiflow-root qualiflow-hub qualiflow-assistant';
    panel.setAttribute('role', 'complementary');
    panel.setAttribute('aria-label', 'Assistente da validação de deploy');
    panel.innerHTML = `
        <div class="qualiflow-hub-head" id="qualiflow-dc-head">
            <span class="qualiflow-hub-title">Assistente da validação</span>
            <span><button type="button" class="qualiflow-hub-link" id="qualiflow-dc-clear">Limpar</button>
            <button type="button" class="qualiflow-close" id="qualiflow-dc-close" aria-label="Fechar assistente" title="Fechar">&times;</button></span>
        </div>
        <div class="qualiflow-ai-context" id="qualiflow-dc-context"></div>
        <div class="qualiflow-ai-list" id="qualiflow-dc-list" aria-live="polite"></div>
        <div class="qualiflow-ai-quick">${QUICK.map((q, i) => `<button type="button" class="qualiflow-hub-btn" data-dc-quick="${i}">${q.label}</button>`).join('')}</div>
        <form class="qualiflow-ai-form" id="qualiflow-dc-form">
            <textarea id="qualiflow-dc-input" class="qualiflow-textarea-edit" rows="2" placeholder="Pergunte algo… (Enter envia, Shift+Enter quebra linha)" aria-label="Mensagem para o assistente"></textarea>
            <button type="submit" id="qualiflow-dc-send" class="qualiflow-btn-inline qualiflow-btn-sm">Enviar</button>
        </form>`;
    document.body.appendChild(panel);
    panel.style.left = '24px';
    panel.style.top = '72px';
    setupDrag(panel, panel.querySelector('#qualiflow-dc-head'));
    const input = panel.querySelector('#qualiflow-dc-input');
    const submit = () => { const t = input.value; input.value = ''; send(t); };
    panel.querySelector('#qualiflow-dc-close').addEventListener('click', closeChat);
    panel.querySelector('#qualiflow-dc-clear').addEventListener('click', () => { if (!busy) { history = []; paintChat(); } });
    panel.querySelector('#qualiflow-dc-form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    });
    panel.addEventListener('click', (e) => {
        const quick = e.target.closest('[data-dc-quick]');
        if (quick) { send(QUICK[Number(quick.dataset.dcQuick)]?.prompt); return; }
        const copy = e.target.closest('[data-dc-copy]');
        if (copy) { copyText(history[Number(copy.dataset.dcCopy)]?.text || ''); showToast('Resposta copiada.'); return; }
        const note = e.target.closest('[data-dc-note]');
        if (note) { onUseNote?.(D.focusCheckId, history[Number(note.dataset.dcNote)]?.text || ''); return; }
        if (e.target.closest('[data-dc-retry]') && !busy) {
            history = history.filter((m) => !m.error);
            const last = history.pop();
            if (last?.role === 'user') send(last.text); else paintChat();
        }
    });
    document.addEventListener('qualiflow:deploy-state', paintChat);
    document.getElementById('qualiflow-deploy-chat-btn')?.setAttribute('aria-pressed', 'true');
    paintChat();
    input.focus();
}
