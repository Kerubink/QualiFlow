// Visualizador de evidencias em tela cheia: abre ao clicar numa miniatura/anexo, navega entre os anexos do escopo
// (CT ou passo) com as setas e fecha com Esc ou clicando fora.
import { S } from './state.js';

const OVERLAY_ID = 'qualiflow-evidence-viewer';

function escapeHtml(text) {
    return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function previewUrl(ev) {
    if (ev?.dataUrl) return ev.dataUrl;
    if (ev?.blob) {
        if (!ev.previewUrl) ev.previewUrl = URL.createObjectURL(ev.blob);
        return ev.previewUrl;
    }
    return '';
}

export function closeEvidenceViewer() {
    document.getElementById(OVERLAY_ID)?.remove();
}

/** Abre o visualizador na posicao `index` de `list` (anexos de um CT/passo). */
export function openEvidenceViewer(list, index = 0) {
    if (!Array.isArray(list) || !list.length) return;
    closeEvidenceViewer();
    let current = Math.min(Math.max(index, 0), list.length - 1);

    const overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.className = 'qualiflow-root qualiflow-ev-viewer';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Visualizador de evidências');
    document.body.appendChild(overlay);

    function paint() {
        const ev = list[current];
        const url = previewUrl(ev);
        const media = !url
            ? '<div class="qualiflow-ev-viewer-empty">Pré-visualização indisponível para este anexo.</div>'
            : ev.type === 'video/webm'
                ? `<video src="${url}" controls autoplay class="qualiflow-ev-viewer-media"></video>`
                : `<img src="${url}" alt="Evidência ${current + 1}" class="qualiflow-ev-viewer-media">`;
        overlay.innerHTML = `
          <div class="qualiflow-ev-viewer-bar">
            <span class="qualiflow-ev-viewer-title">${escapeHtml(ev.name || 'anexo')} &middot; ${current + 1}/${list.length}</span>
            <span>
              ${url && ev.type !== 'video/webm' ? '<a class="qualiflow-btn-inline qualiflow-btn-secondary qualiflow-btn-sm" data-ev-open href="' + url + '" target="_blank" rel="noopener">Abrir em nova aba</a>' : ''}
              <button type="button" class="qualiflow-close" data-ev-close aria-label="Fechar visualizador">&times;</button>
            </span>
          </div>
          <div class="qualiflow-ev-viewer-stage">
            <button type="button" class="qualiflow-ev-viewer-nav" data-ev-prev aria-label="Anterior" ${list.length < 2 ? 'hidden' : ''}>&#8249;</button>
            ${media}
            <button type="button" class="qualiflow-ev-viewer-nav" data-ev-next aria-label="Próximo" ${list.length < 2 ? 'hidden' : ''}>&#8250;</button>
          </div>`;
    }

    const step = (delta) => { current = (current + delta + list.length) % list.length; paint(); };
    const onKey = (e) => {
        if (!document.getElementById(OVERLAY_ID)) { document.removeEventListener('keydown', onKey, true); return; }
        if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeEvidenceViewer(); }
        else if (e.key === 'ArrowLeft') { e.stopPropagation(); step(-1); }
        else if (e.key === 'ArrowRight') { e.stopPropagation(); step(1); }
    };
    document.addEventListener('keydown', onKey, true);

    overlay.addEventListener('click', (e) => {
        if (e.target.closest('[data-ev-close]') || e.target === overlay || e.target.classList.contains('qualiflow-ev-viewer-stage')) closeEvidenceViewer();
        else if (e.target.closest('[data-ev-prev]')) step(-1);
        else if (e.target.closest('[data-ev-next]')) step(1);
    });
    paint();
}

/** Abre o visualizador para os anexos guardados em S.runnerState.evidences[key]. */
export function openEvidenceViewerByKey(key, index = 0) {
    openEvidenceViewer(S.runnerState?.evidences?.[key] || [], index);
}
