// Gerenciador de skills do agente, compartilhado pela pagina de opcoes e pelas configuracoes dentro do Azure/Jira:
// cria, edita, importa (.md/.zip), ativa e remove skills (persistidas em `agentSkills`).
// O texto das skills vai ao backend a cada passo do agente; aqui so ha edicao local. Regras em domain/agentSkills.js.
import {
    STARTER_SKILLS, parseSkillMarkdown, removeSkill, setSkillEnabled, slugifySkillName, upsertSkill
} from '../../domain/agentSkills.js';
import { MAX_FILE_BYTES, buildSkillsFromFiles, isTextPath } from '../../domain/skillPackage.js';
import { readZipEntries } from '../../domain/zipReader.js';

const KEY = 'agentSkills';

/** Descompacta uma entrada do ZIP (guardada ou deflate) com limite de tamanho; devolve texto. */
async function entryText(entry) {
    if (entry.uncompressedSize > MAX_FILE_BYTES) throw new Error(`"${entry.path}" é grande demais (máximo ${MAX_FILE_BYTES / 1024} KB por arquivo).`);
    let bytes = entry.data;
    if (entry.method === 8) {
        const reader = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        const chunks = []; let size = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > MAX_FILE_BYTES) { await reader.cancel(); throw new Error(`"${entry.path}" é grande demais depois de descompactar.`); }
            chunks.push(value);
        }
        bytes = new Uint8Array(size);
        let at = 0;
        chunks.forEach((c) => { bytes.set(c, at); at += c.length; });
    } else if (entry.method !== 0) {
        throw new Error(`"${entry.path}": método de compressão não suportado.`);
    }
    return new TextDecoder().decode(bytes);
}

/**
 * Liga o gerenciador aos elementos `${prefix}skill-*` ja existentes na pagina.
 * deps: { prefix, classes: { item, info, name, desc, empty, btn, btnDanger }, getStorage, setStorage, notify(message, type) }
 */
export function setupSkillsManager({ prefix = '', classes, getStorage, setStorage, notify }) {
    const $ = (id) => document.getElementById(`${prefix}${id}`);
    if (!$('skill-list')) return;
    let skills = [];
    let editing = null;

    const persist = (message) => setStorage({ [KEY]: skills }, () => { if (message) notify(message, 'success'); });

    function resetForm() {
        editing = null;
        $('skill-name').value = '';
        $('skill-name').disabled = false;
        $('skill-description').value = '';
        $('skill-content').value = '';
        $('skill-form-title').textContent = 'Nova skill';
        $('skill-cancel').hidden = true;
    }

    function fillForm(skill) {
        editing = skill.name;
        $('skill-name').value = skill.name;
        $('skill-name').disabled = true;
        $('skill-description').value = skill.description;
        $('skill-content').value = skill.content;
        $('skill-form-title').textContent = `Editando: ${skill.name}`;
        $('skill-cancel').hidden = false;
        $('skill-content').focus();
    }

    function button(label, className, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = className;
        b.textContent = label;
        b.addEventListener('click', onClick);
        return b;
    }

    function render() {
        const list = $('skill-list');
        list.textContent = '';
        if (!skills.length) {
            const empty = document.createElement('li');
            empty.className = classes.empty;
            empty.textContent = 'Nenhuma skill instalada. Crie uma, importe um SKILL.md ou .zip, ou instale os exemplos.';
            list.appendChild(empty);
            return;
        }
        skills.forEach((skill) => {
            const li = document.createElement('li');
            li.className = classes.item;
            const info = document.createElement('div');
            info.className = classes.info;
            const name = document.createElement('strong');
            name.className = classes.name;
            name.textContent = skill.name;
            const desc = document.createElement('span');
            desc.className = classes.desc;
            desc.textContent = skill.description;
            info.append(name, desc);

            const toggle = document.createElement('label');
            const check = document.createElement('input');
            check.type = 'checkbox';
            check.checked = skill.enabled !== false;
            check.setAttribute('aria-label', `Ativar a skill ${skill.name}`);
            check.addEventListener('change', () => { skills = setSkillEnabled(skills, skill.name, check.checked); persist(); });
            toggle.append(check, document.createTextNode(' Ativa'));

            li.append(
                info, toggle,
                button('Editar', classes.btn, () => fillForm(skill)),
                button('Remover', classes.btnDanger, () => {
                    skills = removeSkill(skills, skill.name);
                    if (editing === skill.name) resetForm();
                    render();
                    persist('Skill removida.');
                })
            );
            list.appendChild(li);
        });
    }

    function save(skill) {
        try {
            skills = upsertSkill(skills, skill);
        } catch (error) {
            notify(error.message, 'error');
            return false;
        }
        render();
        persist('Skill salva. Ela vale a partir do próximo passo do agente.');
        return true;
    }

    /** Importa um .zip (uma ou mais pastas com SKILL.md + arquivos de apoio). */
    async function importZip(file) {
        let built;
        try {
            const entries = readZipEntries(new Uint8Array(await file.arrayBuffer())).filter((e) => isTextPath(e.path));
            const files = [];
            for (const entry of entries) files.push({ path: entry.path, text: await entryText(entry) });
            built = buildSkillsFromFiles(files, slugifySkillName(file.name.replace(/\.zip$/i, '')) || 'pacote');
        } catch (error) {
            notify(error.message, 'error');
            return;
        }
        const { skills: found, warnings } = built;
        let added = 0;
        const failed = [];
        found.forEach((skill) => {
            try { skills = upsertSkill(skills, skill); added += 1; } catch (error) { failed.push(`${skill.name}: ${error.message}`); }
        });
        render();
        if (added) persist();
        const notes = [...warnings, ...failed];
        if (!added) notify(notes.join(' ') || 'Nenhuma skill encontrada no ZIP.', 'error');
        else notify(`${added} skill(s) importada(s) do ZIP.${notes.length ? ` Avisos: ${notes.join(' ')}` : ''}`, notes.length ? 'error' : 'success');
    }

    getStorage([KEY], (data) => { skills = Array.isArray(data[KEY]) ? data[KEY] : []; render(); });

    $('skill-name').addEventListener('blur', () => { if (!editing) $('skill-name').value = slugifySkillName($('skill-name').value); });
    $('skill-save').addEventListener('click', () => {
        const ok = save({
            name: editing || slugifySkillName($('skill-name').value),
            description: $('skill-description').value,
            content: $('skill-content').value,
            enabled: skills.find((s) => s.name === editing)?.enabled
        });
        if (ok) resetForm();
    });
    $('skill-cancel').addEventListener('click', resetForm);
    $('skill-starters').addEventListener('click', () => {
        let added = 0;
        STARTER_SKILLS.forEach((starter) => {
            if (skills.some((s) => s.name === starter.name)) return;
            try { skills = upsertSkill(skills, starter); added += 1; } catch { /* limite de skills atingido */ }
        });
        render();
        persist(added ? `${added} skill(s) de exemplo instalada(s).` : 'As skills de exemplo já estão instaladas.');
    });
    $('skill-import').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (/\.zip$/i.test(file.name)) { await importZip(file); return; }
        const parsed = parseSkillMarkdown(await file.text());
        const name = parsed.name || slugifySkillName(file.name.replace(/\.md$/i, ''));
        if (!save({ ...parsed, name })) {
            $('skill-name').value = name;
            $('skill-description').value = parsed.description;
            $('skill-content').value = parsed.content;
        }
    });
}
