// Biblioteca de prompts prontos do hub (QA agil). Modulo PURO.
// `template` usa {{variavel}}; variaveis ausentes ficam visiveis para o QA preencher.

export const BUILTIN_PROMPTS = [
    {
        id: 'scenario-assistant',
        group: 'Prompts',
        title: 'Assistente de cenários',
        description: 'Gera cenários BDD a partir dos critérios de aceite.',
        template:
            'Atue como QA sênior. A partir dos critérios de aceite abaixo, proponha cenários de teste BDD (Dado/Quando/Então), ' +
            'cobrindo caminho feliz, alternativos, limites e erros.\n\nCard: {{card}}\n\nCritérios de aceite:\n{{criterios}}'
    },
    {
        id: 'scenario-improve',
        group: 'Prompts',
        title: 'Melhoria de cenários',
        description: 'Revisa cenários existentes: lacunas, ambiguidades e duplicidades.',
        template:
            'Revise os cenários de teste abaixo. Aponte lacunas de cobertura, passos ambíguos, resultados esperados vagos e duplicidades. ' +
            'Depois devolva a versão melhorada.\n\n{{cenarios}}'
    },
    {
        id: 'report-failure',
        group: 'Prompts',
        title: 'Reportar falha',
        description: 'Descreve um bug de forma clara e padronizada.',
        template:
            'Escreva um relato de bug com: título, ambiente, passos para reproduzir, resultado atual, resultado esperado, severidade sugerida e evidências.\n\n' +
            'Observações do QA:\n{{observacoes}}'
    },
    {
        id: 'blocker-reason',
        group: 'Prompts',
        title: 'Motivo de bloqueio resumido',
        description: 'Resume em poucas linhas por que um card está bloqueado.',
        template:
            'Resuma em até 3 linhas o motivo do bloqueio abaixo, dizendo o que falta e quem pode destravar.\n\n{{contexto}}'
    },
    {
        id: 'shift-left',
        group: 'Prompts',
        title: 'Análise de QA (Shift Left)',
        description: 'Analisa o card antes do desenvolvimento: riscos, dúvidas e critérios faltantes.',
        template:
            'Faça uma análise Shift Left Testing do card abaixo: ambiguidades, critérios de aceite faltantes, riscos, dependências e perguntas ao PO/dev.\n\n' +
            'Card: {{card}}\n\nDescrição:\n{{descricao}}'
    },
    {
        id: 'sprint-risk',
        group: 'Prompts',
        title: 'Riscos da sprint',
        description: 'Aponta riscos de qualidade e prazo a partir do resumo da sprint.',
        template:
            'Com base no resumo da sprint abaixo, liste os principais riscos de qualidade e de prazo e sugira ações para o QA.\n\n{{resumo}}'
    }
];

const VAR_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function promptVariables(template) {
    return [...new Set([...String(template ?? '').matchAll(VAR_RE)].map((m) => m[1]))];
}

export function fillPrompt(template, values = {}) {
    return String(template ?? '').replace(VAR_RE, (whole, name) => {
        const value = values[name];
        return typeof value === 'string' && value.trim() ? value.trim() : whole;
    });
}

export function validateCustomPrompt(prompt) {
    const errors = [];
    if (!String(prompt?.title ?? '').trim()) errors.push('Informe um título.');
    if (!String(prompt?.template ?? '').trim()) errors.push('Escreva o texto do prompt.');
    return errors;
}
