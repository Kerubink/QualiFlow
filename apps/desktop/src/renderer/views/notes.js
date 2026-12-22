import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { newNote, removeNote, upsertNote, visibleNotes } from '../../shared/notes.js';

export async function renderNotes(main) {
    let notes = (await api.read('notes')) || [];
    let currentId = null;
    let query = '';
    const persist = () => api.write('notes', notes).catch((e) => toast(e.message, 'error'));

    main.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Anotações'), h('p', {}, 'Notas locais, só neste computador.'))));
    const listBox = h('div', { class: 'list' });
    const editor = h('div', {});
    const search = h('input', { class: 'input', placeholder: 'Buscar…', 'aria-label': 'Buscar anotações', oninput: (e) => { query = e.target.value; drawList(); } });

    function drawList() {
        const items = visibleNotes(notes, query);
        listBox.replaceChildren(...(items.length ? items.map((n) =>
            h('button', { class: 'item', style: n.id === currentId ? 'border-color:var(--qf-accent)' : '', onclick: () => { currentId = n.id; drawList(); drawEditor(); } },
                h('div', { class: 'title' }, `${n.pinned ? '📌 ' : ''}${n.title || 'Sem título'}`), h('div', { class: 'meta' }, (n.body || '').slice(0, 60)))) : [h('div', { class: 'empty' }, 'Nenhuma anotação.')]));
    }

    function drawEditor() {
        const note = notes.find((n) => n.id === currentId);
        if (!note) return editor.replaceChildren(h('div', { class: 'empty' }, 'Selecione ou crie uma anotação.'));
        const title = h('input', { class: 'input', placeholder: 'Título', value: note.title });
        const body = h('textarea', { class: 'input', rows: 18, placeholder: 'Escreva aqui…' });
        body.value = note.body;
        const save = () => { notes = upsertNote(notes, { ...note, title: title.value, body: body.value }); persist(); drawList(); };
        title.oninput = save; body.oninput = save;
        editor.replaceChildren(title, h('div', { style: 'height:8px' }), body, h('div', { class: 'row end', style: 'margin-top:8px' },
            h('button', { class: 'btn sm', onclick: () => { notes = upsertNote(notes, { ...note, pinned: !note.pinned }); persist(); drawList(); } }, note.pinned ? 'Desafixar' : 'Fixar'),
            h('button', { class: 'btn sm danger', onclick: () => { notes = removeNote(notes, note.id); currentId = null; persist(); drawList(); drawEditor(); } }, 'Excluir')));
    }

    main.append(h('div', { class: 'split' }, h('div', {}, h('div', { class: 'row', style: 'margin-bottom:8px' }, search,
        h('button', { class: 'btn primary', onclick: () => { const n = newNote(); notes = upsertNote(notes, n); currentId = n.id; persist(); drawList(); drawEditor(); } }, '+ Nova')), listBox), editor));
    drawList(); drawEditor();
}
