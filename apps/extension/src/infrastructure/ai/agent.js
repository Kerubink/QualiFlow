// Proxy fino para o backend QualiFlow: agente de execucao (proxima acao a partir da observacao da pagina).
import { buildAiSettingsPayload, getJson, postJson, relevanceText } from "../backend/client.js";

export async function agentStepAi({ selectedAi, context, observation, history, skills, skillIndex }, settings) {
	const body = await postJson(
		"/api/agent/step",
		{ selectedAi, context, observation, history, skills, skillIndex, aiSettings: buildAiSettingsPayload(settings, false) },
		settings
	);
	return body.step;
}

export async function agentCapabilitiesAi({ selectedAi }, settings) {
	const body = await getJson(`/api/agent/capabilities?selectedAi=${encodeURIComponent(selectedAi)}`, settings);
	return { provider: body.provider, vision: !!body.vision, nativeSkills: !!body.nativeSkills, mode: body.mode };
}

// As skills ativas (relevantes aos CTs e ao card) tambem vao no plano: elas dizem onde ficam as telas e os fluxos.
export async function runPlanAi({ selectedAi, workItem, cases, notes }, settings) {
	const body = await postJson(
		"/api/run/plan",
		{ selectedAi, workItem, cases, notes, aiSettings: buildAiSettingsPayload(settings, relevanceText(cases, workItem?.title, notes)) },
		settings
	);
	return body.plan;
}
