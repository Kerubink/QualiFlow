/* Evidencias da validacao de deploy: captura da aba, imagem anexada pelo QA e reducao de tamanho. */
import { captureBrowserTab } from './captureSources.js';
import { showQualiFlowUiAfterCapture } from './screenCapture.js';

const MAX_WIDTH = 1400;
const QUALITY = 0.82;
export const MAX_FILE_BYTES = 8 * 1024 * 1024;

/** Reduz e converte para JPEG: uma captura em PNG chega a 1 MB e o armazenamento local e limitado. */
export function shrinkImage(dataUrl) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            const scale = Math.min(1, MAX_WIDTH / img.naturalWidth);
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.naturalWidth * scale);
            canvas.height = Math.round(img.naturalHeight * scale);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', QUALITY));
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
    });
}

const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);

/** Captura a aba visivel (sem o painel do QualiFlow). Devolve { name, type, dataUrl }. */
export async function captureEvidence(label) {
    try {
        const raw = await captureBrowserTab();
        showQualiFlowUiAfterCapture();
        return { name: `deploy_${label}_${stamp()}.jpg`, type: 'image/jpeg', dataUrl: await shrinkImage(raw), kind: 'screenshot' };
    } catch (err) {
        showQualiFlowUiAfterCapture();
        throw err;
    }
}

/** Imagem escolhida ou colada pelo QA. */
export function readImageFile(file) {
    return new Promise((resolve, reject) => {
        if (!file || !String(file.type).startsWith('image/')) { reject(new Error('Escolha um arquivo de imagem.')); return; }
        if (file.size > MAX_FILE_BYTES) { reject(new Error('Imagem maior que 8 MB.')); return; }
        const reader = new FileReader();
        reader.onload = async () => resolve({
            name: file.name || `imagem_${stamp()}.jpg`, type: 'image/jpeg', dataUrl: await shrinkImage(String(reader.result)), kind: 'file'
        });
        reader.onerror = () => reject(new Error('Não consegui ler a imagem.'));
        reader.readAsDataURL(file);
    });
}
