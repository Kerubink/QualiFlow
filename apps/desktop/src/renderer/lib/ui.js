import { api } from './api.js';
import { h, toast } from './dom.js';

export function link(url, text) {
    return h('a', { class: 'link', href: '#', onclick: (e) => { e.preventDefault(); api.open(url).catch((err) => toast(err.message, 'error')); } }, text);
}

export function pageHead(title, subtitle, ...actions) {
    return h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, title), subtitle ? h('p', {}, subtitle) : null), actions.length ? h('div', { class: 'row' }, actions) : null);
}

export function field(label, input, hint) {
    return h('div', { class: 'field' }, h('label', {}, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}

export function tile(label, value, cls = '') {
    return h('div', { class: `stat ${cls}`, style: 'background:var(--qf-surface);border:1px solid var(--qf-border)' }, h('span', {}, label), h('b', {}, String(value)));
}

export function badge(text, cls = '') {
    return h('span', { class: `badge ${cls}` }, text);
}

export function empty(text) {
    return h('div', { class: 'empty' }, text);
}

export function bar(pct, cls = 'ok') {
    return h('div', { class: 'bar', role: 'img', 'aria-label': `${pct}%` }, h('i', { class: cls, style: `width:${Math.max(0, Math.min(100, pct))}%` }));
}

export async function exportText(defaultName, content, kind) {
    try {
        const r = await api.exportText({ defaultName, content, kind });
        if (r.saved) toast(`Salvo em ${r.path}`, 'ok');
    } catch (error) { toast(error.message, 'error'); }
}

export function copy(text, msg = 'Copiado.') {
    return navigator.clipboard.writeText(text).then(() => toast(msg, 'ok'));
}
