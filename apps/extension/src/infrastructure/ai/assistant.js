// Proxy fino para o backend QualiFlow: assistente de QA do runner (chat com o contexto da execucao).
import { buildAiSettingsPayload, postJson, relevanceText } from "../backend/client.js";

export async function assistantChatAi({ selectedAi, context, messages }, settings) {
	const body = await postJson(
		"/api/assistant/chat",
		{ selectedAi, context, messages, aiSettings: buildAiSettingsPayload(settings, relevanceText(context, messages?.at?.(-1))) },
		settings
	);
	return body.reply;
}
