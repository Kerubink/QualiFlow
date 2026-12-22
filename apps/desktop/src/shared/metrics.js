// Metricas por sprint a partir da RTM e do log de tempo. Modulo PURO.
import { bucketOf } from './workflowStates.js';

export function sprintMetrics(rows) {
    const map = new Map();
    for (const r of rows || []) {
        const m = map.get(r.iterationPath) || { sprint: r.iterationPath, total: 0, covered: 0, done: 0, bugs: 0, bugsOpen: 0, risk: 0 };
        m.total += 1;
        if (r.status === 'covered') m.covered += 1;
        if (r.status === 'risk') m.risk += 1;
        if (bucketOf(r.state) === 'done') m.done += 1;
        if (r.isBug) { m.bugs += 1; if (bucketOf(r.state) !== 'done') m.bugsOpen += 1; }
        map.set(r.iterationPath, m);
    }
    return [...map.values()]
        .map((m) => ({ ...m, coveragePct: m.total ? Math.round((m.covered / m.total) * 100) : 0, bugRatioPct: m.total ? Math.round((m.bugs / m.total) * 100) : 0 }))
        .sort((a, b) => b.sprint.localeCompare(a.sprint, 'pt-BR', { numeric: true }));
}

export function shortSprint(path) {
    return String(path ?? '').split('\\').pop();
}
