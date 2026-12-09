import { normalizeSelectedAi } from '../domain/constants.js';
import { isRunnerDisabled } from '../domain/settingsRules.js';

// Assistente de QA do runner: responde a conversa com o provedor de IA das configuracoes.
// Nao depende do Azure: o contexto (card, CT, console) vem montado pela tela.
export async function assistantChat({ context, messages }, { getSettings, ai }) {
    const settings = await getSettings();
    if (isRunnerDisabled(settings)) throw new Error('Runner indisponível no momento.');
    const selectedAi = normalizeSelectedAi(settings.selectedAi);
    return ai.assistantChatAi({ selectedAi, context, messages }, settings);
}
