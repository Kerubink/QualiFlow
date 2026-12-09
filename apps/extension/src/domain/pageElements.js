/* Heuristicas puras sobre elementos da pagina testada (nome acessivel, papel, campo secreto). O DOM e lido em
 * presentation/content/runner/agentDom.js; aqui so entram valores simples. */

const clean = (value, limit = 80) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);

const INPUT_ROLES = {
    checkbox: 'checkbox', radio: 'radio', button: 'button', submit: 'button', reset: 'button', image: 'button',
    range: 'slider', file: 'file', search: 'searchbox'
};

/** Papel do elemento: `role` explicito vence; senao deriva da tag e do type. */
export function roleOf({ tag = '', type = '', roleAttr = '' } = {}) {
    if (roleAttr) return clean(roleAttr, 30).toLowerCase();
    const t = String(tag).toLowerCase();
    if (t === 'a') return 'link';
    if (t === 'button' || t === 'summary') return 'button';
    if (t === 'select') return 'select';
    if (t === 'textarea') return 'textbox';
    if (t === 'input') return INPUT_ROLES[String(type).toLowerCase()] || 'textbox';
    return 'generic';
}

/** Nome que identifica o elemento para o agente: rotulo, aria-label, texto, placeholder... (nessa ordem). */
export function accessibleName(parts = {}) {
    const order = ['ariaLabel', 'labelledBy', 'labelText', 'text', 'placeholder', 'title', 'alt', 'value', 'name', 'id'];
    for (const key of order) {
        const text = clean(parts[key]);
        if (text) return text;
    }
    return '';
}

const SECRET_NAME_RE = /senha|password|passwd|\bcvv\b|\bcvc\b|\bpin\b|token|otp|segredo|secret/i;
const SECRET_AUTOCOMPLETE_RE = /^(cc-|one-time-code|current-password|new-password)/i;

/** Campo cujo conteudo nunca vai ao modelo e que o agente nao preenche (senha, cartao, codigo). */
export function isSecretField({ type = '', name = '', id = '', autocomplete = '', ariaLabel = '' } = {}) {
    if (String(type).toLowerCase() === 'password') return true;
    if (SECRET_AUTOCOMPLETE_RE.test(String(autocomplete).trim())) return true;
    return SECRET_NAME_RE.test(`${name} ${id} ${ariaLabel}`);
}

/** Valor mostrado ao modelo: vazio para secretos, curto para os demais. */
export function visibleValue({ value = '', secret = false } = {}) {
    return secret ? '' : clean(value, 60);
}
