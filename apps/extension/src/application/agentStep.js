import { normalizeSelectedAi } from '../domain/constants.js';
import { AGENT_SKILLS_BUDGET, buildSkillIndex, selectEnabledSkills } from '../domain/agentSkills.js';
import { isRunnerDisabled } from '../domain/settingsRules.js';

async function aiSettings({ getSettings }) {
    const settings = await getSettings();
    if (isRunnerDisabled(settings)) throw new Error('Runner indisponível no momento.');
    return { settings, selectedAi: normalizeSelectedAi(settings.selectedAi) };
}

// Proxima acao do agente de execucao. As skills ativas do QA vem das configuracoes (nunca da pagina testada).
export async function agentStep({ context, observation, history, pinnedSkills = [] }, deps) {
    const { settings, selectedAi } = await aiSettings(deps);
    // as skills mais relevantes ao caso de teste e a pagina atual vao primeiro (a biblioteca pode ter dezenas)
    const contextText = `${JSON.stringify(context ?? {})} ${observation?.url ?? ''} ${observation?.title ?? ''}`;
    const skills = selectEnabledSkills(settings.agentSkills, contextText, { budget: AGENT_SKILLS_BUDGET, pinned: pinnedSkills });
    // as que ficaram de fora aparecem num indice: o agente pode pedir uma pelo nome (load_skill)
    const skillIndex = buildSkillIndex(settings.agentSkills, skills);
    return deps.ai.agentStepAi({ selectedAi, context, observation, history, skills, skillIndex }, settings);
}

// O que o provedor atual suporta (captura de tela, skills nativas do Copilot): decide o que a tela envia.
export async function agentCapabilities(deps) {
    const { settings, selectedAi } = await aiSettings(deps);
    return deps.ai.agentCapabilitiesAi({ selectedAi }, settings);
}

// Plano de execucao: a IA sugere a ordem produtiva dos CTs (agrupados por modulo/tela). So sugere; a tela decide se aplica.
export async function planRun({ workItem, cases, notes }, deps) {
    const { settings, selectedAi } = await aiSettings(deps);
    return deps.ai.runPlanAi({ selectedAi, workItem, cases, notes }, settings);
}
