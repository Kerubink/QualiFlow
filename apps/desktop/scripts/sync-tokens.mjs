// Copia os design tokens da extensao (fonte unica da identidade visual) para o renderer.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(root, '../extension/src/styles/tokens.css');
const target = path.join(root, 'src/renderer/tokens.css');

if (fs.existsSync(source)) {
    fs.copyFileSync(source, target);
    console.log('tokens.css sincronizado a partir da extensão.');
} else if (!fs.existsSync(target)) {
    throw new Error('tokens.css da extensão não encontrado e não há cópia local.');
}
