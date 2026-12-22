import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { BUILTIN_PROMPTS, fillPrompt, promptVariables, validateCustomPrompt } from '../../shared/prompts.js';

export async function renderPrompts(main, ctx) {
    let custom = (await api.read('customPrompts')) || [];
    main.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Prompts prontos'), h('p', {}, 'Preencha as variáveis, copie ou envie direto ao assistente.'))));

    const panel = h('div', {});
    const list = h('div', { class: 'list' });

    function open(prompt) {
        const vars = promptVariables(prompt.template);
        const values = {};
        const preview = h('div', { class: 'pre' });
        const refresh = () => { preview.textContent = fillPrompt(prompt.template, values); };
        const fields = vars.map((v) => {
            const input = h('textarea', { class: 'input', rows: 3, oninput: (e) => { values[v] = e.target.value; refresh(); } });
            return h('div', { class: 'field' }, h('label', {}, v), input);
        });
        panel.replaceChildren(h('h3', {}, prompt.title), h('p', { class: 'sub' }, prompt.description), ...fields, preview,
            h('div', { class: 'row end', style: 'margin-top:12px' },
                h('button', { class: 'btn', onclick: () => navigator.clipboard.writeText(preview.textContent).then(() => toast('Prompt copiado.', 'ok')) }, 'Copiar'),
                h('button', { class: 'btn primary', onclick: () => ctx.go('assistant', { seed: preview.textContent }) }, 'Enviar ao assistente'),
                prompt.custom ? h('button', { class: 'btn danger', onclick: async () => { custom = custom.filter((p) => p.id !== prompt.id); await api.write('customPrompts', custom); drawList(); panel.replaceChildren(); } }, 'Excluir') : null));
        refresh();
    }

    function drawList() {
        const all = [...BUILTIN_PROMPTS, ...custom.map((p) => ({ ...p, group: 'Meus prompts', custom: true }))];
        list.replaceChildren(...all.map((p) => h('button', { class: 'item', onclick: () => open(p) }, h('div', { class: 'title' }, p.title), h('div', { class: 'meta' }, p.description || p.group))));
    }

    const addBtn = h('button', { class: 'btn primary', onclick: () => {
        const title = h('input', { class: 'input', placeholder: 'Título' });
        const template = h('textarea', { class: 'input', rows: 10, placeholder: 'Texto do prompt. Use {{variavel}} para campos a preencher.' });
        panel.replaceChildren(h('h3', {}, 'Novo prompt'), h('div', { class: 'field' }, title), h('div', { class: 'field' }, template),
            h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: async () => {
                const prompt = { id: `c${Date.now().toString(36)}`, title: title.value.trim(), description: 'Prompt próprio', template: template.value };
                const errors = validateCustomPrompt(prompt);
                if (errors.length) return toast(errors[0], 'error');
                custom = [prompt, ...custom];
                await api.write('customPrompts', custom);
                drawList(); open({ ...prompt, custom: true });
            } }, 'Salvar')));
    } }, '+ Novo prompt');

    main.append(h('div', { class: 'split' }, h('div', {}, h('div', { style: 'margin-bottom:8px' }, addBtn), list), panel));
    drawList();
}
