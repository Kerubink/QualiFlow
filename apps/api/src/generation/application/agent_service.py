"""Agente de execucao de testes: decide a PROXIMA acao de um passo a partir do que a extensao observa na pagina.

Stateless: a extensao executa a acao (clicar, digitar, ...) e reenvia observacao, historico e skills a cada turno.
Depende apenas de domain e das portas (AiGateway, PromptCatalog).
"""
from ...shared.log import log
from ..domain.agent_step import (
    extract_image,
    normalize_step,
    prepare_agent_context,
    prepare_history,
    prepare_observation,
    prepare_skills,
)


class AgentService:
    def __init__(self, ai, prompts):
        """`ai`: porta AiGateway; `prompts`: porta PromptCatalog."""
        self._ai = ai
        self._prompts = prompts

    def capabilities(self, selected_ai):
        """O que o provedor escolhido suporta no agente (a extensao decide se envia captura de tela)."""
        is_copilot = selected_ai == "copilot"
        return {
            "provider": selected_ai,
            "vision": bool(self._ai.supports_vision(selected_ai)),
            "nativeSkills": bool(self._ai.supports_native_skills(selected_ai)),
            "mode": self._ai.copilot_mode() if is_copilot else "api",
        }

    def agent_step(
        self, selected_ai, ai_settings, context, observation, history, skills, github_token=None
    ):
        """Proxima acao do agente (dict no formato do contrato /api/agent/step).

        ValueError se a entrada for invalida. As skills entram inline no prompt para qualquer provedor e, no Copilot SDK,
        tambem como skills nativas do runtime.
        """
        prepared_observation = prepare_observation(observation)
        prepared_skills = prepare_skills(skills)
        image = extract_image(prepared_observation)
        use_image = bool(image) and bool(self._ai.supports_vision(selected_ai))
        prompt_observation = {k: v for k, v in prepared_observation.items() if k != "screenshot"}

        log(
            "agente", "passo iniciado", ia=selected_ai, elementos=len(prepared_observation["elements"]),
            imagem=use_image, skills=len(prepared_skills),
        )
        prompt = self._prompts.build_agent_step_prompt(
            prepare_agent_context(context), prompt_observation, prepare_history(history), prepared_skills, use_image
        )
        parsed = self._ai.agent_json_prompt(
            selected_ai, ai_settings, prompt, [image] if use_image else None, prepared_skills, 0.2, github_token
        )
        step = normalize_step(self._prompts.validate_agent_step(parsed), prepared_observation["elements"])
        log("agente", "passo concluido", acao=step["action"])
        return step
