// Matriz de rastreabilidade (RTM) a partir dos registros do dashboard do Azure. Modulo PURO.
import { bucketOf } from './workflowStates.js';

const isTestCase = (type) => /test case|caso de teste/i.test(String(type ?? ''));
const isBug = (type) => /bug/i.test(String(type ?? ''));

// status: covered (tem CT) | risk (sem CT e ainda nao concluido) | uncovered (sem CT, ja concluido)
export function buildRtm(records) {
    return (records || [])
        .filter((r) => !isTestCase(r.type))
        .map((r) => {
            const tests = Array.isArray(r.testCases) ? r.testCases : [];
            const done = bucketOf(r.state) === 'done';
            const status = tests.length ? 'covered' : done ? 'uncovered' : 'risk';
            return {
                id: r.id, title: r.title, type: r.type, state: r.state, url: r.url,
                iterationPath: r.iterationPath || 'Sem sprint', tests, testCount: tests.length, status, isBug: isBug(r.type)
            };
        });
}

export function rtmSummary(rows) {
    const s = { total: rows.length, covered: 0, risk: 0, uncovered: 0, coveragePct: 0 };
    for (const row of rows) s[row.status] += 1;
    s.coveragePct = s.total ? Math.round((s.covered / s.total) * 100) : 0;
    return s;
}

const fold = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function filterRtm(rows, { iteration = '', status = '', query = '' } = {}) {
    const q = fold(query).trim();
    return rows.filter((r) =>
        (!iteration || r.iterationPath === iteration) &&
        (!status || r.status === status) &&
        (!q || fold(r.title).includes(q) || String(r.id).includes(q)));
}

export function iterationsOf(rows) {
    return [...new Set(rows.map((r) => r.iterationPath))].sort((a, b) => b.localeCompare(a, 'pt-BR', { numeric: true }));
}

export function rtmToCsv(rows) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['ID', 'Titulo', 'Tipo', 'Estado', 'Sprint', 'Casos de teste', 'Status'];
    return [header, ...rows.map((r) => [r.id, r.title, r.type, r.state, r.iterationPath, r.testCount, r.status])].map((l) => l.map(esc).join(',')).join('\n');
}
