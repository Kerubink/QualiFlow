// Relatorio de sprint em Markdown (deterministico) + pedido de polimento por IA. Modulo PURO.
import { shortSprint } from './metrics.js';

export function buildSprintReport({ sprintPath, deploy, rtmRows, support, hoursTested = null, date = new Date() }) {
    const s = deploy?.summary || { total: 0, liberados: 0, problemas: 0, pendentes: 0 };
    const risks = (rtmRows || []).filter((r) => r.status === 'risk');
    const problems = [];
    const walk = (items) => (items || []).forEach((n) => { if (n.liberado === 'no') problems.push(n); walk(n.children); });
    walk(deploy?.items);
    const lines = [
        `# Relatório de QA — ${shortSprint(sprintPath)}`,
        `_Gerado em ${date.toLocaleDateString('pt-BR')}_`,
        '',
        '## Resumo',
        `- Cards avaliados: ${s.total}`,
        `- Liberados para deploy: ${s.liberados}`,
        `- Pendentes: ${s.pendentes}`,
        `- Com problema: ${s.problemas}`
    ];
    if (hoursTested != null) lines.push(`- Horas de teste registradas: ${hoursTested} h`);
    if (support) lines.push(`- Cards de sustentação em aberto: ${support.open}`);
    lines.push('', '## Cards com problema');
    lines.push(...(problems.length ? problems.map((p) => `- #${p.id} ${p.title}: ${(p.issues || []).join('; ') || 'sem detalhe'}`) : ['- Nenhum']));
    lines.push('', '## Riscos de cobertura (sem casos de teste e não concluídos)');
    lines.push(...(risks.length ? risks.slice(0, 30).map((r) => `- #${r.id} ${r.title} (${r.state})`) : ['- Nenhum']));
    return lines.join('\n');
}

export function reportPolishPrompt(markdown) {
    return ['Transforme o relatório de QA abaixo em um resumo executivo curto (máx. 12 linhas) para o time e o PO.',
        'Destaque riscos e próximos passos. Não invente números: use só os do relatório.', '', markdown].join('\n');
}
