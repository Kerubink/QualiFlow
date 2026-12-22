// Montagem do texto da Daily (ontem / hoje / impedimentos) a partir de cards escolhidos. Modulo PURO.

import { bucketOf } from './workflowStates.js';

const line = (card) => `• #${card.id} ${card.title}`.trim();

function section(title, cards, emptyText) {
    const body = cards.length ? cards.map(line).join('\n') : `• ${emptyText}`;
    return `${title}\n${body}`;
}

// `cards`: [{ id, title, state }]. `blockers`: texto livre opcional.
export function buildDailyText(cards, { blockers = '' } = {}) {
    const list = Array.isArray(cards) ? cards : [];
    const done = list.filter((c) => bucketOf(c.state) === 'done');
    const doing = list.filter((c) => ['doing', 'fixing', 'todo'].includes(bucketOf(c.state)));
    const blocked = list.filter((c) => bucketOf(c.state) === 'blocked');
    const extra = String(blockers || '').trim();

    const blockerCards = blocked.map(line);
    if (extra) blockerCards.push(`• ${extra}`);

    return [
        section('Ontem', done, 'Sem entregas concluídas'),
        section('Hoje', doing, 'Sem cards planejados'),
        `Impedimentos\n${blockerCards.length ? blockerCards.join('\n') : '• Nenhum'}`
    ].join('\n\n');
}

// Pedido enviado a IA para deixar a Daily curta e natural, sem inventar fatos.
export function dailyPolishPrompt(draft) {
    return [
        'Reescreva a Daily de QA abaixo em tom natural e objetivo, no máximo 8 linhas.',
        'Mantenha os números dos cards. Não invente informações que não estejam no rascunho.',
        '',
        draft
    ].join('\n');
}
