import { normalizeSelectedAi } from '../domain/constants.js';
import { hasAzureConfig } from '../domain/settingsRules.js';

const MSG_INCOMPLETE_AZURE = 'Configuração incompleta do Azure.';

// Cards da sprint sem story point (a estimar) e os ja pontuados (referencia de calibragem). So leitura.
export async function getSprintEstimation({ iterationPath }, { getSettings, azure }) {
    const settings = await getSettings();
    if (!hasAzureConfig(settings)) throw new Error(MSG_INCOMPLETE_AZURE);
    if (!iterationPath) throw new Error('Selecione uma Sprint/Iteration.');
    return azure.azureGetSprintEstimation(settings, iterationPath);
}

// Sugestao de pontos por IA (provedor das configuracoes) para um lote de cards. Nao altera o board.
export async function suggestStoryPoints({ cards, reference }, { getSettings, ai }) {
    const settings = await getSettings();
    const selectedAi = normalizeSelectedAi(settings.selectedAi);
    return ai.suggestStoryPointsAi({ selectedAi, cards, reference }, settings);
}
