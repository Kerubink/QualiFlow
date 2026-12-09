// Proxy fino para o backend QualiFlow: rascunho de bug/fix por IA a partir de CTs reprovados.
import { buildAiSettingsPayload, postJson, relevanceText } from "../backend/client.js";

export async function draftFailureReportAi({ selectedAi, kind, workItem, failures }, settings) {
	const body = await postJson(
		"/api/failures/draft",
		{ selectedAi, kind, workItem, failures, aiSettings: buildAiSettingsPayload(settings, relevanceText(workItem, failures)) },
		settings
	);
	return body.report;
}
