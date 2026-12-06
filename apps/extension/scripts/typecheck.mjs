// "Typecheck" do projeto (JS puro, sem TypeScript): valida a sintaxe de todos
// os arquivos .js/.mjs de src/, tests/, scripts/ e dev/ com `node --check`.
// Pega erros de parse/imports malformados sem exigir novas dependencias.
import { readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const DIRS = ['src', 'tests', 'scripts', 'dev'];
const files = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (['.js', '.mjs'].includes(extname(name))) files.push(full);
  }
}

for (const d of DIRS) {
  try { walk(join(root, d)); } catch { /* pasta opcional */ }
}

let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) {
    failed++;
    console.error(`✗ ${f}\n${r.stderr}`);
  }
}
console.log(`typecheck: ${files.length - failed}/${files.length} arquivos OK`);
process.exit(failed ? 1 : 0);
