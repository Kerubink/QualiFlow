/* Skills do agente de execucao: orientacoes do QA (SKILL.md) enviadas ao Copilot/IA a cada passo. Modulo PURO. */

export const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const MAX_SKILLS = 40; // biblioteca do QA
export const MAX_SKILLS_PER_REQUEST = 10; // enviadas ao backend a cada passo
export const MAX_DESCRIPTION = 300;
export const MAX_CONTENT = 200000;
export const MAX_TOTAL_CONTENT = 300000;
// Teto de conteudo de skills por passo do agente: prompt enorme faz o modelo perder o foco (e custa caro a cada passo).
export const AGENT_SKILLS_BUDGET = 60000;
const MIN_TRUNCATED = 2000;

export function slugifySkillName(text) {
    return String(text ?? '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 41)
        .replace(/-+$/g, '');
}

/** Valida uma skill; devolve a lista de erros (vazia = valida). */
export function validateSkill(skill) {
    const errors = [];
    const name = String(skill?.name ?? '');
    const description = String(skill?.description ?? '').trim();
    const content = String(skill?.content ?? '').trim();
    if (!SKILL_NAME_RE.test(name)) errors.push('Nome inválido: use 2 a 41 caracteres com letras minúsculas, números e hífen.');
    if (!description) errors.push('Informe uma descrição curta (quando a skill deve ser usada).');
    if (description.length > MAX_DESCRIPTION) errors.push(`Descrição acima de ${MAX_DESCRIPTION} caracteres.`);
    if (!content) errors.push('Informe o conteúdo da skill.');
    if (content.length > MAX_CONTENT) errors.push(`Conteúdo acima de ${MAX_CONTENT} caracteres.`);
    return errors;
}

/** Le um SKILL.md (frontmatter `name`/`description` + corpo). Sem frontmatter, o texto inteiro vira o conteudo. */
export function parseSkillMarkdown(text) {
    const raw = String(text ?? '').replace(/\r/g, '');
    const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
    if (!match) return { name: '', description: '', content: raw.trim() };
    const meta = {};
    match[1].split('\n').forEach((line) => {
        const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line.trim());
        if (kv) meta[kv[1].toLowerCase()] = kv[2].replace(/^["']|["']$/g, '').trim();
    });
    return { name: slugifySkillName(meta.name), description: meta.description || '', content: match[2].trim() };
}

export function toSkillMarkdown(skill) {
    return `---\nname: ${skill.name}\ndescription: ${String(skill.description).replace(/\n/g, ' ')}\n---\n\n${String(skill.content).trim()}\n`;
}

/** Adiciona ou substitui (pelo nome) mantendo a skill ativa. Lanca Error com a mensagem ao usuario se invalida. */
export function upsertSkill(list = [], skill) {
    const clean = {
        name: String(skill?.name ?? ''),
        description: String(skill?.description ?? '').trim(),
        content: String(skill?.content ?? '').trim(),
        enabled: skill?.enabled !== false
    };
    const errors = validateSkill(clean);
    if (errors.length) throw new Error(errors[0]);
    const exists = list.some((s) => s.name === clean.name);
    if (!exists && list.length >= MAX_SKILLS) throw new Error(`No máximo ${MAX_SKILLS} skills.`);
    return exists ? list.map((s) => (s.name === clean.name ? clean : s)) : [...list, clean];
}

export function removeSkill(list = [], name) {
    return list.filter((s) => s.name !== name);
}

export function setSkillEnabled(list = [], name, enabled) {
    return list.map((s) => (s.name === name ? { ...s, enabled: !!enabled } : s));
}

const STOPWORDS = new Set(['para', 'com', 'uma', 'que', 'dos', 'das', 'nos', 'nas', 'por', 'use', 'quando', 'ao', 'em', 'de', 'do', 'da', 'no', 'na', 'os', 'as', 'um', 'e', 'o', 'a', 'ou', 'se']);
const tokens = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOPWORDS.has(t));

/**
 * Relevancia da skill para o contexto (caso de teste, card, pagina): termos do nome/descricao pesam 3x; os do inicio do
 * conteudo (rotas, nomes de telas) pesam 1x, ate 10 termos.
 */
export function skillRelevance(skill, contextText = '') {
    const ctx = new Set(tokens(contextText));
    const own = new Set(tokens(`${String(skill?.name ?? '').replace(/-/g, ' ')} ${skill?.description ?? ''}`));
    const head = new Set(tokens(String(skill?.content ?? '').slice(0, 1500)));
    const named = [...own].filter((t) => ctx.has(t)).length;
    const inBody = [...head].filter((t) => !own.has(t) && ctx.has(t)).length;
    return named * 3 + Math.min(inBody, 10);
}

/**
 * Skills ativas e validas, no formato do backend, respeitando os limites por requisicao.
 * Com `contextText`, as mais relevantes para o caso de teste/pagina vao primeiro; as demais completam o que sobrar.
 */
export function selectEnabledSkills(list = [], contextText = '', { budget = MAX_TOTAL_CONTENT, pinned = [] } = {}) {
    const pinnedSet = new Set(pinned);
    const valid = (Array.isArray(list) ? list : [])
        .filter((s) => s && s.enabled !== false && !validateSkill(s).length)
        // skills que o agente pediu (load_skill) vem antes de qualquer outra e ficam ate o fim do CT
        .map((s, index) => ({ s, index, score: pinnedSet.has(s.name) ? Infinity : skillRelevance(s, contextText) }))
        .sort((a, b) => b.score - a.score || a.index - b.index);
    const out = [];
    let total = 0;
    for (const { s } of valid) {
        const content = String(s.content).trim();
        const left = Math.min(budget, MAX_TOTAL_CONTENT) - total;
        if (out.length >= MAX_SKILLS_PER_REQUEST) break;
        if (content.length > left && left < MIN_TRUNCATED) continue;
        // skill maior que o orcamento restante entra cortada (melhor um trecho que nenhuma orientacao)
        const fitted = content.length > left ? `${content.slice(0, left - 40).trimEnd()}\n[... skill cortada por tamanho ...]` : content;
        total += fitted.length;
        out.push({ name: s.name, description: String(s.description).trim(), content: fitted });
    }
    return out;
}

export const MAX_SKILL_INDEX = 40;

/**
 * Indice das skills ativas que NAO foram enviadas por inteiro (nome + quando usar). Com ele o agente sabe que existem e pode
 * pedir uma pelo nome (acao load_skill), em vez de depender so da relevancia calculada pelo texto.
 */
export function buildSkillIndex(list = [], selected = []) {
    const sent = new Set(selected.map((s) => s.name));
    return (Array.isArray(list) ? list : [])
        .filter((s) => s && s.enabled !== false && !validateSkill(s).length && !sent.has(s.name))
        .slice(0, MAX_SKILL_INDEX)
        .map((s) => ({ name: s.name, description: String(s.description).trim() }));
}

/** Skills prontas para o QA instalar com um clique (ajuste o texto para o seu projeto). */
export const STARTER_SKILLS = Object.freeze([
    {
        name: 'dados-de-teste-br',
        description: 'Use ao preencher campos com dados brasileiros (CPF, CNPJ, telefone, CEP, e-mail) sem usar dados reais de pessoas.',
        content: '- Nunca use dados reais de pessoas. E-mails: usuario+teste@exemplo.com.\n- CPF/CNPJ: use apenas números de teste conhecidos válidos pelo dígito verificador, nunca de pessoas reais.\n- Telefone: (11) 99999-0000. CEP: 01001-000.\n- Se o caso de teste trouxer o dado, use exatamente o do caso de teste.\n- Se o dado exigido não existir, pergunte ao QA com ask_human em vez de inventar.'
    },
    {
        name: 'formularios-e-validacoes',
        description: 'Use ao testar formulários: campos obrigatórios, limites e mensagens de validação.',
        content: '- Para validar obrigatoriedade, deixe o campo vazio e tente enviar; a evidência é a mensagem exibida.\n- Compare a mensagem exibida com a esperada no passo, palavra por palavra.\n- Após enviar, aguarde alguns instantes (wait) antes de concluir que não houve resposta.\n- Mensagens de erro costumam aparecer nos alertas da observação: leia-os antes de decidir o veredito.'
    },
    {
        name: 'login-e-credenciais',
        description: 'Use quando o fluxo pedir login, senha, captcha ou código de verificação.',
        content: '- Nunca digite senhas, tokens ou códigos: campos secretos exigem ask_human.\n- Peça ao QA para entrar manualmente e continuar quando a sessão estiver aberta.\n- Se aparecer captcha ou 2FA, use ask_human e descreva o que é preciso.'
    }
]);
