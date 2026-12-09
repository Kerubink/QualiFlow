/*
 * Olhos e maos do agente de execucao, dentro da pagina testada.
 *  - observe(): lista numerada de elementos interativos, texto visivel, alertas e (opcional) captura de tela reduzida.
 *  - executeAction(): clica, digita, seleciona, marca, pressiona teclas, rola, espera e navega (so mesma origem).
 * O agente escolhe elementos pelo NUMERO da ultima observacao (nunca por coordenada). Campos secretos nunca saem da
 * pagina: o valor nao e lido e o agente nao digita neles. Regras de decisao em domain/agentRun.js e domain/pageElements.js.
 */
import { accessibleName, isSecretField, roleOf, visibleValue } from '../../../domain/pageElements.js';
import { MAX_WAIT_MS, isNavigationAllowed } from '../../../domain/agentRun.js';
import { generateForField, FIELD_KINDS } from '../../../domain/testData.js';
import { hashText } from '../../../domain/pageEffect.js';
import { captureBrowserTab } from './captureSources.js';
import { showQualiFlowUiAfterCapture } from './screenCapture.js';

const SELECTOR = [
    'a[href]', 'button', 'input:not([type=hidden])', 'select', 'textarea', 'summary',
    '[role=button]', '[role=link]', '[role=checkbox]', '[role=radio]', '[role=tab]', '[role=menuitem]',
    '[role=option]', '[role=switch]', '[role=combobox]', '[contenteditable=""]', '[contenteditable=true]',
    '[onclick]', '[tabindex]:not([tabindex="-1"])',
    '[role=textbox]', '[role=listbox]', '[role=spinbutton]', '[role=searchbox]', '[aria-haspopup]',
    'mat-select', 'mat-checkbox', 'mat-radio-button', 'mat-slide-toggle', 'mat-datepicker-toggle'
].join(',');
const ALERT_SELECTOR = '[role=alert],[aria-live=assertive],.error,.alert,.invalid-feedback,.toast,.snackbar,.field-error,[class*="error"]';
const DIALOG_SELECTOR = '[role=dialog],[role=alertdialog],[aria-modal=true],dialog[open],mat-dialog-container,.modal.show,.cdk-overlay-pane';
const MENU_SELECTOR = 'nav,[role=navigation],[role=menu],[role=menubar],aside,mat-sidenav,[class*="sidenav"],[class*="sidebar"],[class*="side-menu"]';
const HEADER_SELECTOR = 'header,[role=banner],mat-toolbar';
const MAX_ELEMENTS = 150;
const MAX_HEADINGS = 8;
const MAX_TEXT = 1800;
const SCREENSHOT_MAX_WIDTH = 1280;

let refs = []; // refs[id - 1] = elemento da ultima observacao
let infos = [];
let lastDialog = '';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isOurUi = (el) => !!el.closest('[id^="qualiflow-"], .qualiflow-root');

function isVisible(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = (el.ownerDocument.defaultView || window).getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
}

let crossOriginFrames = 0;

/** Busca em todo o documento, entrando em shadow roots abertos e iframes da mesma origem (formularios de micro-frontends). */
function deepQueryAll(root, selector, out = [], depth = 0) {
    if (depth > 6) return out;
    out.push(...root.querySelectorAll(selector));
    for (const host of root.querySelectorAll('*')) {
        if (host.shadowRoot) deepQueryAll(host.shadowRoot, selector, out, depth + 1);
        if (host.tagName === 'IFRAME' || host.tagName === 'FRAME') {
            let doc;
            try { doc = host.contentDocument; } catch { doc = null; }
            if (doc?.documentElement) deepQueryAll(doc, selector, out, depth + 1);
            else crossOriginFrames += 1;
        }
    }
    return out;
}

/** Retangulo do elemento em coordenadas da janela principal (soma o deslocamento dos iframes). */
function topRect(el) {
    const r = el.getBoundingClientRect();
    let x = r.left; let y = r.top;
    let win = el.ownerDocument.defaultView;
    while (win && win !== window && win.frameElement) {
        const f = win.frameElement.getBoundingClientRect();
        x += f.left; y += f.top;
        win = win.parent;
    }
    return { left: x, top: y, width: r.width, height: r.height, bottom: y + r.height };
}

function labelledByText(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    return ids.map((id) => document.getElementById(id)?.innerText || '').join(' ');
}

/** Dialogo/modal/painel aberto mais ao topo (o ultimo no DOM), ou null. Overlays sem nada clicavel nao contam. */
function openDialog() {
    const candidates = deepQueryAll(document, DIALOG_SELECTOR).filter((d) => !isOurUi(d) && isVisible(d) && d.querySelector(SELECTOR));
    return candidates.length ? candidates[candidates.length - 1] : null;
}

function dialogTitle(dialog) {
    if (!dialog) return '';
    const label = dialog.getAttribute('aria-label') || labelledByText(dialog)
        || dialog.querySelector('h1,h2,h3,[role=heading],mat-dialog-title,.modal-title,[class*="title"]')?.innerText
        || dialog.innerText || 'sem título';
    return String(label).replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** Onde o elemento esta na pagina: ajuda o agente a se localizar (menu lateral x conteudo x cabecalho x dialogo). */
function areaOf(el, dialog) {
    if (dialog && dialog.contains(el)) return 'dialogo';
    if (el.closest(MENU_SELECTOR)) return 'menu';
    if (el.closest(HEADER_SELECTOR)) return 'cabecalho';
    return 'conteudo';
}

function pageHeadings() {
    const seen = new Set();
    deepQueryAll(document, 'h1,h2,h3,[role=heading]')
        .filter((el) => !isOurUi(el) && isVisible(el))
        .forEach((el) => {
            const text = (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80);
            if (text) seen.add(text);
        });
    return Array.from(seen).slice(0, MAX_HEADINGS);
}

function describe(el, id, dialog = null) {
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const secret = isSecretField({
        type, name: el.getAttribute('name') || '', id: el.id || '',
        autocomplete: el.getAttribute('autocomplete') || '', ariaLabel: el.getAttribute('aria-label') || ''
    });
    const isInput = tag === 'input' || tag === 'textarea' || tag === 'select';
    const isButtonInput = tag === 'input' && ['button', 'submit', 'reset'].includes(type);
    let checked = null;
    if (tag === 'input' && (type === 'checkbox' || type === 'radio')) checked = el.checked;
    else if (el.hasAttribute('aria-checked')) checked = el.getAttribute('aria-checked') === 'true';
    return {
        id,
        tag,
        role: roleOf({ tag, type, roleAttr: el.getAttribute('role') || '' }),
        type,
        name: accessibleName({
            ariaLabel: el.getAttribute('aria-label'),
            labelledBy: labelledByText(el),
            labelText: el.labels?.[0]?.innerText || '',
            text: isInput && !isButtonInput ? '' : el.innerText,
            placeholder: el.getAttribute('placeholder'),
            title: el.getAttribute('title'),
            alt: el.getAttribute('alt'),
            value: isButtonInput ? el.value : '',
            name: el.getAttribute('name'),
            id: el.id
        }),
        value: isInput && !isButtonInput ? visibleValue({ value: tag === 'select' ? el.selectedOptions?.[0]?.text || el.value : el.value, secret }) : '',
        checked,
        disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true',
        required: !!el.required || el.getAttribute('aria-required') === 'true',
        secret,
        area: areaOf(el, dialog),
        expanded: el.hasAttribute('aria-expanded') ? el.getAttribute('aria-expanded') === 'true' : null,
        current: el.getAttribute('aria-current') === 'page' || el.getAttribute('aria-current') === 'true' || el.getAttribute('aria-selected') === 'true',
        href: tag === 'a' ? String(el.getAttribute('href') || '').slice(0, 160) : ''
    };
}

/** Elementos interativos visiveis (os da tela primeiro), numerados a partir de 1. */
export function collectElements() {
    const vh = window.innerHeight;
    crossOriginFrames = 0;
    const seen = new Set();
    const dialog = openDialog();
    lastDialog = dialog ? dialogTitle(dialog) : '';
    const found = deepQueryAll(document, SELECTOR)
        .filter((el) => !seen.has(el) && seen.add(el) && !isOurUi(el) && isVisible(el))
        // com um dialogo aberto o fundo nao e clicavel: so os elementos do dialogo entram na lista
        .filter((el) => !dialog || dialog.contains(el))
        .map((el, order) => {
            const r = topRect(el);
            return { el, order, inView: r.bottom > 0 && r.top < vh };
        })
        .sort((a, b) => (a.inView === b.inView ? a.order - b.order : a.inView ? -1 : 1))
        .slice(0, MAX_ELEMENTS);
    refs = found.map((f) => f.el);
    infos = found.map((f, i) => describe(f.el, i + 1, dialog));
    return infos;
}

export function elementInfo(id) {
    return infos[Number(id) - 1] || null;
}

function pageText() {
    const parts = Array.from(document.body.children)
        .filter((el) => !isOurUi(el) && !['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName))
        .map((el) => el.innerText || '');
    return parts.join('\n').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, MAX_TEXT);
}

function pageAlerts() {
    const seen = new Set();
    Array.from(document.querySelectorAll(ALERT_SELECTOR))
        .filter((el) => !isOurUi(el) && isVisible(el))
        .forEach((el) => {
            const text = (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200);
            if (text) seen.add(text);
        });
    return Array.from(seen).slice(0, 8);
}

async function downscale(dataUrl) {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const scale = Math.min(1, SCREENSHOT_MAX_WIDTH / img.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.7);
}

/** Captura da aba (sem a interface do QualiFlow) reduzida para JPEG; undefined se a captura falhar. */
export async function captureScreenshot() {
    try {
        const dataUrl = await captureBrowserTab();
        showQualiFlowUiAfterCapture();
        return await downscale(dataUrl);
    } catch {
        showQualiFlowUiAfterCapture();
        return undefined;
    }
}

/** Retrato barato da pagina (nao renumera os elementos): usado para descrever o efeito de cada acao. */
export function snapshotPage() {
    const seen = new Set();
    const interactive = deepQueryAll(document, SELECTOR).filter((el) => !seen.has(el) && seen.add(el) && !isOurUi(el) && isVisible(el)).length;
    return {
        url: location.href,
        title: document.title,
        dialog: dialogTitle(openDialog()),
        alerts: pageAlerts(),
        textHash: hashText(pageText()),
        interactive,
        scrollY: Math.round(window.scrollY)
    };
}

export async function observe({ withScreenshot = false } = {}) {
    const elements = collectElements();
    const observation = {
        url: location.href,
        title: document.title,
        text: `${crossOriginFrames ? `[AVISO: ha ${crossOriginFrames} iframe(s) de outra origem cujo conteudo nao e legivel; se o formulario estiver neles, peca ajuda.]\n` : ''}${pageText()}`,
        alerts: pageAlerts(),
        dialog: lastDialog,
        headings: pageHeadings(),
        scroll: { y: Math.round(window.scrollY), max: Math.max(0, Math.round(document.documentElement.scrollHeight - window.innerHeight)) },
        elements
    };
    if (withScreenshot) {
        const shot = await captureScreenshot();
        if (shot) observation.screenshot = shot;
    }
    return observation;
}

// ---------------------------------------------------------------- acoes

function highlight(el) {
    let box = document.getElementById('qualiflow-agent-hl');
    if (!box) {
        box = document.createElement('div');
        box.id = 'qualiflow-agent-hl';
        box.style.cssText = 'position:fixed;z-index:2147483000;pointer-events:none;border:2px solid #7c3aed;border-radius:4px;background:rgba(124,58,237,.12);transition:all .15s';
        document.body.appendChild(box);
    }
    const r = topRect(el);
    Object.assign(box.style, { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px`, display: 'block' });
    setTimeout(() => { box.style.display = 'none'; }, 900);
}

function resolveElement(id) {
    const el = refs[Number(id) - 1];
    if (!el || !el.isConnected) return { error: `O elemento #${id} não existe mais: a página mudou. Observe de novo.` };
    return { el };
}

function setNativeValue(el, value) {
    const w = el.ownerDocument.defaultView || window;
    const tag = el.tagName;
    const proto = tag === 'TEXTAREA' ? w.HTMLTextAreaElement.prototype
        : tag === 'SELECT' ? w.HTMLSelectElement.prototype : w.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value); else el.value = value;
}

const fire = (el, type, init = {}) => el.dispatchEvent(new (type.startsWith('key') ? KeyboardEvent : Event)(type, { bubbles: true, cancelable: true, ...init }));

function typeInto(el, text) {
    el.focus();
    if (el.isContentEditable) { el.textContent = text; fire(el, 'input'); return; }
    setNativeValue(el, '');
    fire(el, 'input');
    let current = '';
    for (const ch of String(text)) {
        current += ch;
        fire(el, 'keydown', { key: ch });
        setNativeValue(el, current);
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' }));
        fire(el, 'keyup', { key: ch });
    }
    fire(el, 'change');
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

function selectOption(el, wanted) {
    if (el.tagName !== 'SELECT') return 'O elemento não é uma lista de seleção; tente clicar nele.';
    const target = norm(wanted);
    const option = Array.from(el.options).find((o) => norm(o.value) === target || norm(o.text) === target)
        || Array.from(el.options).find((o) => target && norm(o.text).includes(target));
    if (!option) return `Opção "${wanted}" não encontrada. Opções: ${Array.from(el.options).map((o) => o.text).slice(0, 12).join(' | ')}`;
    el.focus();
    setNativeValue(el, option.value);
    fire(el, 'input');
    fire(el, 'change');
    return null;
}

function pressKey(el, key) {
    const target = el || document.activeElement || document.body;
    const init = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key };
    const down = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(down);
    if (key === 'Enter' && !down.defaultPrevented) {
        const form = target.closest?.('form');
        if (form && target.tagName === 'INPUT') form.requestSubmit ? form.requestSubmit() : form.submit();
        else if (['BUTTON', 'A'].includes(target.tagName)) target.click();
    }
    if (key === 'Tab' && !down.defaultPrevented) {
        const list = refs.filter((r) => r.isConnected && !r.disabled);
        const next = list[(list.indexOf(target) + 1) % Math.max(1, list.length)];
        next?.focus();
    }
    target.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, ...init }));
}

function clickElement(el) {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    highlight(el);
    el.focus?.({ preventScroll: true });
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })));
    el.click();
}

/** Troca marcadores {{gerar:cpf}} (cpf, cnpj, rg, cep, email, phone, name, birth, password, card, cnh, pis) por dados validos. */
function resolveGenerated(text, el) {
    return text.replace(/\{\{\s*gerar:\s*([a-z]+)\s*\}\}/gi, (match, kind) => {
        const k = kind.toLowerCase();
        if (!Object.values(FIELD_KINDS).includes(k)) return match;
        return generateForField(k, { maxLength: el?.maxLength > 0 ? el.maxLength : undefined, placeholder: el?.getAttribute?.('placeholder') || '' });
    });
}

/** Preenche varios campos de uma vez. Um campo que falha nao interrompe os demais; o resumo vai ao historico do agente. */
async function fillForm(fields) {
    const list = Array.isArray(fields) ? fields : [];
    if (!list.length) return { ok: false, message: 'Nenhum campo para preencher.' };
    const done = [];
    const failed = [];
    for (const f of list) {
        const name = String(elementInfo(f.target)?.name || '').slice(0, 40);
        const label = `#${f.target}${name ? ` «${name}»` : ''}`;
        const r = await executeAction({ action: f.action || 'type', target: f.target, text: f.text, value: f.value });
        if (r.ok) done.push(f.action === 'select' ? `${label}=${f.value}` : f.action === 'check' ? `${label}=${f.value}` : `${label}=${r.message.replace(/^Digitei "|"\.$/g, '')}`);
        else failed.push(`${label}: ${r.message}`);
        await sleep(40);
    }
    const message = `Preenchi ${done.length} de ${list.length} campos.${done.length ? ` OK: ${done.join('; ')}.` : ''}${failed.length ? ` Falharam: ${failed.join('; ')}.` : ''}`;
    return { ok: done.length > 0, message };
}

/** Executa a acao. Devolve { ok, message, navigating? }; nunca lanca (o erro vai para o historico do agente). */
export async function executeAction(step) {
    if (step.action === 'fill_form') return fillForm(step.fields);
    try {
        const needsElement = ['click', 'type', 'select', 'check'].includes(step.action);
        let el = null;
        if (needsElement) {
            const found = resolveElement(step.target);
            if (found.error) return { ok: false, message: found.error };
            el = found.el;
            if (el.disabled || el.getAttribute('aria-disabled') === 'true') return { ok: false, message: 'O elemento está desabilitado.' };
        }
        switch (step.action) {
            case 'click':
                clickElement(el);
                return { ok: true, message: 'Cliquei.' };
            case 'type': {
                if (elementInfo(step.target)?.secret) return { ok: false, message: 'Campo secreto: o agente não preenche.' };
                el.scrollIntoView({ block: 'center' });
                highlight(el);
                const value = resolveGenerated(String(step.text ?? ''), el);
                typeInto(el, value);
                return { ok: true, message: `Digitei "${value}".` };
            }
            case 'select': {
                el.scrollIntoView({ block: 'center' });
                highlight(el);
                const error = selectOption(el, step.value);
                return error ? { ok: false, message: error } : { ok: true, message: 'Selecionei.' };
            }
            case 'check': {
                const want = String(step.value) !== 'false';
                const isNative = el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(el.type);
                const now = isNative ? el.checked : el.getAttribute('aria-checked') === 'true';
                if (now !== want) clickElement(el);
                return { ok: true, message: now === want ? 'Já estava no estado pedido.' : 'Alterei a marcação.' };
            }
            case 'press':
                pressKey(refs[Number(step.target) - 1], String(step.key || 'Enter'));
                return { ok: true, message: `Pressionei ${step.key}.` };
            case 'scroll': {
                const dir = step.direction || 'down';
                if (dir === 'top') window.scrollTo({ top: 0, behavior: 'instant' });
                else if (dir === 'bottom') window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
                else window.scrollBy({ top: (dir === 'up' ? -1 : 1) * window.innerHeight * 0.8, behavior: 'instant' });
                return { ok: true, message: 'Rolei a página.' };
            }
            case 'wait':
                await sleep(Math.min(Math.max(Number(step.ms) || 1000, 100), MAX_WAIT_MS));
                return { ok: true, message: 'Aguardei.' };
            case 'navigate': {
                const nav = isNavigationAllowed(step.url, location.href);
                if (!nav.ok) return { ok: false, message: 'Navegação recusada: só é permitido abrir páginas da mesma origem.' };
                location.assign(nav.url);
                return { ok: true, message: 'Abrindo a página.', navigating: true };
            }
            default:
                return { ok: false, message: `Ação sem executor: ${step.action}` };
        }
    } catch (error) {
        return { ok: false, message: `Falha ao executar: ${error?.message || error}` };
    }
}
