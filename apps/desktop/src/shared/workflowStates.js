// Classifica o estado de um work item (Azure DevOps, PT/EN) em buckets do hub. Modulo PURO.

export const BUCKETS = ['todo', 'doing', 'fixing', 'blocked', 'done'];

export const BUCKET_LABELS = {
    todo: 'A fazer',
    doing: 'Em andamento',
    fixing: 'Em correção',
    blocked: 'Bloqueado',
    done: 'Concluído'
};

const RULES = [
    ['done', /(done|closed|resolved|conclu|finaliz|fechad|entregue|released|liberad)/],
    ['blocked', /(block|bloquea|impedi|imped|on hold|pausad)/],
    ['fixing', /(corre[cç]|fix|rework|retrabalho|reprovad|rejeitad|hotfix)/],
    ['doing', /(active|doing|progress|andamento|desenvolv|testing|teste|valida|review|revis|committed)/],
    ['todo', /(new|to do|todo|backlog|approved|ready|a fazer|novo|aprovad|proposed)/]
];

export function bucketOf(state) {
    const text = String(state ?? '').trim().toLowerCase();
    if (!text) return 'todo';
    for (const [bucket, re] of RULES) {
        if (re.test(text)) return bucket;
    }
    return 'doing';
}

// Conta quantos itens caem em cada bucket; `items` precisam de `state`.
export function countByBucket(items) {
    const counts = Object.fromEntries(BUCKETS.map((b) => [b, 0]));
    for (const item of items || []) counts[bucketOf(item?.state)] += 1;
    return counts;
}

export function percent(part, total) {
    const t = Number(total);
    if (!t || t <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((Number(part) / t) * 100)));
}
