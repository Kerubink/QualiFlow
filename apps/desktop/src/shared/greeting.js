// Saudacao e data do painel inicial. Modulo PURO (recebe a data; nao le o relogio).

export function greetingFor(date) {
    const hour = date.getHours();
    if (hour < 5) return 'Boa madrugada';
    if (hour < 12) return 'Bom dia';
    if (hour < 18) return 'Boa tarde';
    return 'Boa noite';
}

export function firstName(fullName) {
    const name = String(fullName ?? '').trim();
    if (!name) return '';
    // "Sobrenome, Nome" (formato comum do Entra ID) e "Nome Sobrenome".
    if (name.includes(',')) return name.split(',')[1].trim().split(/\s+/)[0] || '';
    return name.split(/\s+/)[0];
}

export function longDate(date, locale = 'pt-BR') {
    const text = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
    return text.charAt(0).toUpperCase() + text.slice(1);
}
