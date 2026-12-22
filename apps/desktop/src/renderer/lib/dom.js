// Criacao de DOM sem innerHTML: todo texto entra por textContent (dados do board nunca viram HTML).
export function h(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
        if (value === false || value == null) continue;
        if (key === 'class') node.className = value;
        else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
        else if (key === 'dataset') Object.assign(node.dataset, value);
        else if (key in node && key !== 'list') node[key] = value;
        else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat()) {
        if (child == null || child === false) continue;
        node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
}

export function clear(node) {
    node.replaceChildren();
    return node;
}

export function toast(message, kind = '') {
    const box = document.getElementById('toasts');
    const item = h('div', { class: `toast ${kind}` }, message);
    box.append(item);
    setTimeout(() => item.remove(), kind === 'error' ? 7000 : 3500);
}

export function skeletons(count = 3) {
    return h('div', { class: 'grid cols-3' }, Array.from({ length: count }, () => h('div', { class: 'skeleton' })));
}
