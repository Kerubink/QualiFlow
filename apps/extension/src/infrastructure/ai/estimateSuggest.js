// Proxy fino para o backend QualiFlow: sugestao de story points por IA (nao grava nada no board).
import { buildAiSettingsPayload, postJson, relevanceText } from "../backend/client.js";

export async function suggestStoryPointsAi({ selectedAi, cards, reference }, settings) {
	const body = await postJson(
		"/api/estimates/suggest",
		{ selectedAi, cards, reference, aiSettings: buildAiSettingsPayload(settings, relevanceText(cards)) },
		settings
	);
	return body.estimates;
}
