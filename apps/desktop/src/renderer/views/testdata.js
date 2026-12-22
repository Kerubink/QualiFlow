import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { copy, empty, field, pageHead } from '../lib/ui.js';

export async function renderTestData(main) {
    main.append(pageHead('Dados de teste', 'Massas e contas por ambiente, a um clique. Fica só neste computador.'));
    let items = (await api.read('testData')) || [];
    let envFilter = '';
    const persist = () => api.write('testData', items);
    const list = h('div', { class: 'list' });
    const env = h('input', { class: 'input', placeholder: 'Ambiente (HML, DEV…)', 'aria-label': 'Ambiente' });
    const label = h('input', { class: 'input', placeholder: 'Descrição (ex.: Usuário admin)', 'aria-label': 'Descrição' });
    const value = h('textarea', { class: 'input', rows: 2, placeholder: 'Valor (login, CPF de teste, JSON…)', 'aria-label': 'Valor' });
    const filter = h('input', { class: 'input', placeholder: 'Filtrar por ambiente ou texto', 'aria-label': 'Filtrar', oninput: (e) => { envFilter = e.target.value.toLowerCase(); draw(); } });

    const draw = () => {
        const shown = items.filter((i) => !envFilter || `${i.env} ${i.label}`.toLowerCase().includes(envFilter));
        list.replaceChildren(...(shown.length ? shown.map((i) => h('div', { class: 'item' },
            h('div', { class: 'top' }, h('div', {}, h('div', { class: 'title' }, i.label), h('div', { class: 'meta' }, i.env || 'Sem ambiente')),
                h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => copy(i.value) }, 'Copiar'), h('button', { class: 'btn sm danger', onclick: () => { items = items.filter((x) => x.id !== i.id); persist(); draw(); } }, '✕'))),
            h('div', { class: 'pre', style: 'margin-top:8px;font-family:var(--qf-font-mono);font-size:var(--qf-text-sm)' }, i.value))) : [empty('Nenhuma massa cadastrada.')]));
    };
    main.append(h('div', { class: 'card', style: 'margin-bottom:16px' }, h('div', { class: 'grid cols-2' }, field('Ambiente', env), field('Descrição', label)), field('Valor', value),
        h('button', { class: 'btn primary', onclick: () => {
            if (!label.value.trim() || !value.value.trim()) return toast('Preencha descrição e valor.', 'error');
            items = [{ id: `d${Date.now().toString(36)}`, env: env.value.trim(), label: label.value.trim(), value: value.value }, ...items].slice(0, 500);
            persist(); label.value = ''; value.value = ''; draw();
        } }, 'Salvar massa')), h('div', { style: 'margin-bottom:12px' }, filter), list);
    draw();
}
