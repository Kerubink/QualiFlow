// Proxy fino para o backend QualiFlow: plano, assistente e relatorio da validacao de deploy (nada vai para o board).
import { buildAiSettingsPayload, postJson, relevanceText } from "../backend/client.js";

export async function deployPlanAi({ selectedAi, environment, cards, notes }, settings) {
	const body = await postJson(
		"/api/deploy/plan",
		{ selectedAi, environment, cards, notes, aiSettings: buildAiSettingsPayload(settings, relevanceText(cards, notes)) },
		settings
	);
	return body.plan;
}

export async function deployReportAi({ selectedAi, session, qaVerdict }, settings) {
	const body = await postJson(
		"/api/deploy/report",
		{ selectedAi, session, qaVerdict, aiSettings: buildAiSettingsPayload(settings, relevanceText(session?.cards)) },
		settings
	);
	return body.report;
}

export async function deployAssistantAi({ selectedAi, context, messages }, settings) {
	const body = await postJson(
		"/api/deploy/assistant",
		{ selectedAi, context, messages, aiSettings: buildAiSettingsPayload(settings, relevanceText(context?.session?.cards, messages?.at?.(-1))) },
		settings
	);
	return body.reply;
}
