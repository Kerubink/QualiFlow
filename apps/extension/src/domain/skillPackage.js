/* Monta skills a partir de arquivos de texto de um pacote (ZIP ou pasta). Modulo PURO.
 * Cada pasta com SKILL.md vira uma skill; os demais arquivos de texto da pasta entram no conteudo como referencias. */
import { MAX_CONTENT, parseSkillMarkdown, slugifySkillName } from './agentSkills.js';

export const TEXT_EXTENSIONS = Object.freeze(['md', 'markdown', 'txt', 'json', 'yml', 'yaml', 'csv', 'feature', 'http']);
export const MAX_FILE_BYTES = 200 * 1024;

const extOf = (path) => (path.split('.').pop() || '').toLowerCase();
const baseName = (path) => path.split('/').pop();
const dirOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

export const isTextPath = (path) => TEXT_EXTENSIONS.includes(extOf(path));

/**
 * files: [{ path, text }]; packageName: nome base (do arquivo .zip) usado quando nao ha nome melhor.
 * Devolve { skills: [{ name, description, content }], warnings: [string] }.
 */
export function buildSkillsFromFiles(files = [], packageName = 'skill') {
    const warnings = [];
    const texts = files.filter((f) => isTextPath(f.path) && String(f.text ?? '').trim());
    const skillFiles = texts.filter((f) => baseName(f.path).toLowerCase() === 'skill.md');
    const skills = [];

    const finish = (skill, label) => {
        let content = skill.content.trim();
        if (content.length > MAX_CONTENT) {
            content = content.slice(0, MAX_CONTENT);
            warnings.push(`"${label}": conteúdo cortado em ${MAX_CONTENT} caracteres (limite por skill).`);
        }
        skills.push({ ...skill, content });
    };

    if (skillFiles.length) {
        const dirs = skillFiles.map((f) => dirOf(f.path));
        skillFiles.forEach((main) => {
            const dir = dirOf(main.path);
            const parsed = parseSkillMarkdown(main.text);
            const name = parsed.name || slugifySkillName(dir ? baseName(dir) : packageName) || 'skill';
            const nested = dirs.filter((d) => d !== dir && (dir === '' || d.startsWith(`${dir}/`)));
            const refs = texts.filter((f) => f !== main
                && baseName(f.path).toLowerCase() !== 'skill.md'
                && (dir === '' || f.path.startsWith(`${dir}/`))
                && !nested.some((d) => f.path.startsWith(`${d}/`)));
            let content = parsed.content;
            refs.forEach((ref) => {
                const rel = dir ? ref.path.slice(dir.length + 1) : ref.path;
                content += `\n\n## Referência: ${rel}\n\n${ref.text.trim()}`;
            });
            finish({ name, description: parsed.description, content }, name);
        });
    } else {
        const mds = texts.filter((f) => ['md', 'markdown'].includes(extOf(f.path)));
        if (!mds.length) warnings.push('Nenhum SKILL.md ou arquivo .md encontrado no pacote.');
        mds.forEach((file) => {
            const parsed = parseSkillMarkdown(file.text);
            const stem = baseName(file.path).replace(/\.[^.]+$/, '');
            finish({ ...parsed, name: parsed.name || slugifySkillName(stem) || 'skill' }, stem);
        });
    }

    skills.forEach((s) => {
        if (!s.description) {
            s.description = `Orientações do pacote ${packageName}`.slice(0, 300);
            warnings.push(`"${s.name}": sem descrição no SKILL.md; usei uma descrição padrão (edite depois).`);
        }
    });
    return { skills, warnings };
}
