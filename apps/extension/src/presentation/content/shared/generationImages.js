/*
 * Imagens de apoio do gerador: prints que o QA anexa (botao, Ctrl+V ou arrastar) e imagens do proprio card.
 * As imagens do card sao buscadas aqui, na pagina do Azure DevOps, com a sessao do QA (cookie); nada disso passa por
 * token. Tudo e reduzido (maior lado 1600px) antes de ir ao backend, que as le com um modelo que aceite imagem.
 */
import { escapeHtml } from './dom.js';
import {
    MAX_DATA_URL_CHARS, MAX_IMAGES, MAX_SIDE, buildImagePayload, extractImageUrls, fitWithin, isFetchableImageUrl, resolveImageUrl
} from '../../../domain/cardImages.js';

const uploads = []; // { id, name, dataUrl }
let nextId = 1;

const el = (id) => document.getElementById(id);

function loadBitmap(blob) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagem ilegivel')); };
        img.src = url;
    });
}

/** Reduz e converte para PNG (se couber) ou JPEG; devolve null se nao der para ficar abaixo do limite. */
async function toDataUrl(blob) {
    const img = await loadBitmap(blob);
    let { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, MAX_SIDE);
    for (let attempt = 0; attempt < 3; attempt++) {
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const png = canvas.toDataURL('image/png');
        if (png.length <= MAX_DATA_URL_CHARS) return png;
        const jpeg = canvas.toDataURL('image/jpeg', 0.85);
        if (jpeg.length <= MAX_DATA_URL_CHARS) return jpeg;
        width = Math.round(width * 0.7); height = Math.round(height * 0.7);
    }
    return null;
}

function paint() {
    const list = el('qualiflow-gen-images-list');
    if (!list) return;
    list.innerHTML = uploads.map((u) => `<div class="qualiflow-gen-image"><img src="${u.dataUrl}" alt="${escapeHtml(u.name)}" title="${escapeHtml(u.name)}"><button type="button" class="qualiflow-gen-image-x" data-image-id="${u.id}" aria-label="Remover ${escapeHtml(u.name)}">&times;</button></div>`).join('');
    const hint = el('qualiflow-gen-images-hint');
    if (hint) hint.textContent = uploads.length ? `${uploads.length} de ${MAX_IMAGES} imagens anexadas` : 'Cole (Ctrl+V), arraste ou escolha prints, mockups ou diagramas.';
}

async function addFiles(files) {
    const images = [...files].filter((f) => /^image\//.test(f.type));
    for (const file of images) {
        if (uploads.length >= MAX_IMAGES) { setNote(`Limite de ${MAX_IMAGES} imagens.`); break; }
        try {
            const dataUrl = await toDataUrl(file);
            if (dataUrl) uploads.push({ id: nextId++, name: file.name || `print-${uploads.length + 1}.png`, dataUrl });
            else setNote(`"${file.name}" é grande demais mesmo reduzida.`);
        } catch { setNote(`Não consegui ler "${file.name}".`); }
    }
    paint();
}

function setNote(text) {
    const note = el('qualiflow-gen-images-note');
    if (note) note.textContent = text;
}

export function setupGenerationImages() {
    const box = el('qualiflow-gen-images');
    if (!box || box.dataset.ready) return;
    box.dataset.ready = '1';
    const input = el('qualiflow-gen-images-input');
    el('qualiflow-gen-images-add').addEventListener('click', () => input.click());
    input.addEventListener('change', async () => { await addFiles(input.files); input.value = ''; });
    box.addEventListener('click', (e) => {
        const id = Number(e.target.closest('[data-image-id]')?.dataset.imageId);
        if (!id) return;
        uploads.splice(uploads.findIndex((u) => u.id === id), 1);
        paint();
    });
    ['dragover', 'dragenter'].forEach((t) => box.addEventListener(t, (e) => { e.preventDefault(); box.classList.add('is-drag'); }));
    ['dragleave', 'drop'].forEach((t) => box.addEventListener(t, () => box.classList.remove('is-drag')));
    box.addEventListener('drop', (e) => { e.preventDefault(); addFiles(e.dataTransfer?.files || []); });
    // Ctrl+V de um print nos campos de texto do gerador (so quando a area de transferencia tem imagem)
    for (const id of ['qualiflow-technical-detail', 'qualiflow-user-focus']) {
        el(id)?.addEventListener('paste', (e) => {
            const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
            if (files.length) { e.preventDefault(); addFiles(files); }
        });
    }
    paint();
}

async function fetchCardImage(url, index) {
    const response = await fetch(url, { credentials: 'include' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) throw new Error('nao e imagem');
    const dataUrl = await toDataUrl(blob);
    return dataUrl ? { name: `imagem-do-card-${index + 1}`, source: 'card', dataUrl } : null;
}

/** Prints do QA + (opcional) imagens do card. Falha em uma imagem do card nao impede a geracao. */
export async function collectGenerationImages(cardData, { onStatus = () => {} } = {}) {
    const items = uploads.map((u) => ({ name: u.name, source: 'upload', dataUrl: u.dataUrl }));
    const includeCard = el('qualiflow-gen-images-card')?.checked !== false;
    if (includeCard && cardData) {
        const urls = extractImageUrls(cardData.description, cardData.acceptance_criteria, cardData.repro_steps)
            .map((u) => resolveImageUrl(u, location.href))
            .filter((u) => u && isFetchableImageUrl(u, location.href))
            .slice(0, Math.max(0, MAX_IMAGES - items.length));
        if (urls.length) onStatus(`Lendo ${urls.length} imagem(ns) do card...`);
        const settled = await Promise.allSettled(urls.map((u, i) => fetchCardImage(u, i)));
        for (const r of settled) if (r.status === 'fulfilled' && r.value) items.push(r.value);
    }
    return buildImagePayload(items);
}
