import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';

const INSTRUCTIONS = 'Você é um assistente de QA em um time ágil. Responda em português, de forma objetiva e prática.';
const MAX_TURNS = 20;

export async function renderAssistant(main, ctx) {
    main.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Assistente IA'), h('p', {}, `Usando ${ctx.settings.selectedAi}. O histórico fica só nesta sessão.`))));
    const messages = ctx.params?.seed ? [] : [];
    const box = h('div', { class: 'messages', 'aria-live': 'polite' });
    const input = h('textarea', { class: 'input', rows: 3, placeholder: 'Pergunte algo… (Ctrl+Enter envia)', 'aria-label': 'Mensagem' });
    if (ctx.params?.seed) input.value = ctx.params.seed;
    const send = h('button', { class: 'btn primary' }, 'Enviar');

    const draw = () => box.replaceChildren(...(messages.length ? messages.map((m) => h('div', { class: `msg ${m.role === 'user' ? 'user' : 'bot'}` }, m.content)) : [h('div', { class: 'empty' }, 'Comece uma conversa ou use um prompt pronto.')]));
    const submit = async () => {
        const text = input.value.trim();
        if (!text || send.disabled) return;
        messages.push({ role: 'user', content: text });
        input.value = '';
        send.disabled = true;
        draw();
        try {
            const reply = await api.chat({ instructions: INSTRUCTIONS, messages: messages.slice(-MAX_TURNS) });
            messages.push({ role: 'assistant', content: reply });
        } catch (error) {
            messages.pop();
            input.value = text;
            toast(error.message, 'error');
        }
        send.disabled = false;
        draw();
        box.scrollTop = box.scrollHeight;
    };
    send.onclick = submit;
    input.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(); };
    main.append(h('div', { class: 'chat' }, box, h('div', { class: 'row', style: 'align-items:flex-end' }, h('div', { style: 'flex:1' }, input), send)));
    draw();
}
