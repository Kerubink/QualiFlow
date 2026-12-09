// Proxy fino para o backend QualiFlow: agente de execucao (proxima acao a partir da observacao da pagina).
import { buildAiSettingsPayload, getJson, postJson } from "../backend/client.js";

export async function agentStepAi({ selectedAi, context, observation, history, skills }, settings) {
	const body = await postJson(
		"/api/agent/step",
		{ selectedAi, context, observation, history, skills, aiSettings: buildAiSettingsPayload(settings, false) },
		settings
	);
	return body.step;
}

export async function agentCapabilitiesAi({ selectedAi }, settings) {
	const body = await getJson(`/api/agent/capabilities?selectedAi=${encodeURIComponent(selectedAi)}`, settings);
	return { provider: body.provider, vision: !!body.vision, nativeSkills: !!body.nativeSkills, mode: body.mode };
}
