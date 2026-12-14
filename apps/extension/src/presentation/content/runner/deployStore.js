/*
 * Estado e persistencia da validacao de deploy (uma sessao por vez, em chrome.storage). Salva a cada mudanca (com
 * pequeno atraso) e ao sair da pagina, entao sobrevive a recarregar a pagina testada e a fechar o painel.
 */
import { getStorage, removeStorage, setStorage } from '../shared/runtime.js';
import { isRestorable, stripEvidenceImages } from '../../../domain/deployValidation.js';

const KEY = 'deployValidationSession';
const MAX_JSON_CHARS = 7_000_000; // chrome.storage.local ~10 MB
const SAVE_DELAY_MS = 400;

export const D = { session: null, view: 'setup', focusCheckId: '' };
let timer = null;
let wired = false;

function persistNow() {
    clearTimeout(timer);
    timer = null;
    if (!D.session) return;
    let snap = D.session;
    if (JSON.stringify(snap).length > MAX_JSON_CHARS) snap = stripEvidenceImages(snap);
    setStorage({ [KEY]: snap });
}

/** Troca a sessao (ja imutavel) e agenda o salvamento. */
export function updateSession(next) {
    D.session = next;
    clearTimeout(timer);
    timer = setTimeout(persistNow, SAVE_DELAY_MS);
    document.dispatchEvent(new CustomEvent('qualiflow:deploy-state'));
}

export function startSession(session) {
    D.session = session;
    D.view = 'run';
    D.focusCheckId = '';
    persistNow();
    document.dispatchEvent(new CustomEvent('qualiflow:deploy-state'));
}

export function discardSession() {
    clearTimeout(timer);
    timer = null;
    D.session = null;
    D.view = 'setup';
    D.focusCheckId = '';
    removeStorage(KEY);
    document.dispatchEvent(new CustomEvent('qualiflow:deploy-state'));
}

/** cb(sessaoSalva | null): so devolve a sessao se ainda for recente e valida. */
export function readSavedSession(cb) {
    getStorage([KEY], (data) => cb(isRestorable(data[KEY]) ? data[KEY] : null));
}

export function resumeSession(snap) {
    D.session = snap;
    D.view = snap.report ? 'report' : 'run';
    document.dispatchEvent(new CustomEvent('qualiflow:deploy-state'));
}

export function initDeployStore() {
    if (wired) return;
    wired = true;
    window.addEventListener('pagehide', persistNow);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persistNow(); });
}
