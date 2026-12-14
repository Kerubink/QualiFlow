import { normalizeSelectedAi } from '../domain/constants.js';
import { isRunnerDisabled } from '../domain/settingsRules.js';

// Validacao de deploy: so usa o provedor de IA das configuracoes. O estado (plano, resultados) vem da tela.
async function aiContext({ getSettings }) {
    const settings = await getSettings();
    if (isRunnerDisabled(settings)) throw new Error('Runner indisponível no momento.');
    return { settings, selectedAi: normalizeSelectedAi(settings.selectedAi) };
}

export async function planDeploy({ environment, cards, notes }, deps) {
    const { settings, selectedAi } = await aiContext(deps);
    return deps.ai.deployPlanAi({ selectedAi, environment, cards, notes }, settings);
}

export async function reportDeploy({ session, qaVerdict }, deps) {
    const { settings, selectedAi } = await aiContext(deps);
    return deps.ai.deployReportAi({ selectedAi, session, qaVerdict }, settings);
}

export async function deployAssistant({ context, messages }, deps) {
    const { settings, selectedAi } = await aiContext(deps);
    return deps.ai.deployAssistantAi({ selectedAi, context, messages }, settings);
}
