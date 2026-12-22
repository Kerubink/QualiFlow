"""Gateway de IA: despacha prompts para Gemini, Groq ou Copilot conforme o provedor escolhido.

Implementa a porta AiGateway (application/ports.py). Gemini/Groq usam a API key enviada na requisicao
(nunca persistida); Copilot usa o token da sessao GitHub.
"""
from ...shared.json_utils import parse_json_loosely
from .providers import gemini, groq
from .skills_prompt import FREE_PLAN_SKILLS_CHARS, with_skills


def _skills_budget(selected_ai):
    """Gemini/Groq (planos gratuitos limitados) recebem skills com teto de tamanho; o Copilot segue sem corte."""
    return None if selected_ai == "copilot" else FREE_PLAN_SKILLS_CHARS


class ProviderAiGateway:
    def __init__(self, copilot):
        self._copilot = copilot

    def json_prompt(self, selected_ai, ai_settings, prompt, temperature=0.2, github_token=None):
        ai_settings = ai_settings or {}
        skills = ai_settings.get("skills")
        prompt = with_skills(prompt, skills, _skills_budget(selected_ai))

        if selected_ai == "groq":
            return groq.groq_json_prompt(prompt, ai_settings.get("groqKey"), ai_settings.get("groqModel"), temperature)

        if selected_ai == "copilot":
            # Copilot nao tem modo JSON nativo: uma resposta fora do formato e transitoria, tenta de novo.
            extras = {"skills": skills} if skills and self.supports_native_skills("copilot") else {}
            for attempt in range(2):
                raw = self._copilot.send_prompt(
                    prompt, github_token=github_token, preferred_model=ai_settings.get("copilotModel"), **extras
                )
                try:
                    return parse_json_loosely(raw)
                except RuntimeError as error:
                    if attempt == 1 or "INVALID_JSON_RESPONSE" not in str(error):
                        raise

        return gemini.gemini_json_prompt(
            prompt, ai_settings.get("geminiKey"), ai_settings.get("geminiModel"), temperature
        )

    def supports_vision(self, selected_ai):
        """Gemini aceita imagem pela API; Copilot so no modo SDK (anexo blob); Groq e Copilot http-direct, nao."""
        if selected_ai == "copilot":
            return bool(getattr(self._copilot, "supports_images", False))
        return selected_ai != "groq"

    def supports_native_skills(self, selected_ai):
        return selected_ai == "copilot" and bool(getattr(self._copilot, "supports_native_skills", False))

    def copilot_mode(self):
        return "sdk" if getattr(self._copilot, "supports_images", False) else "http-direct"

    def agent_json_prompt(
        self, selected_ai, ai_settings, prompt, images=None, skills=None, temperature=0.2, github_token=None
    ):
        """json_prompt do agente: anexa a captura de tela e entrega as skills nativamente onde o provedor suporta."""
        ai_settings = ai_settings or {}
        images = images if self.supports_vision(selected_ai) else None

        if selected_ai == "groq":
            return groq.groq_json_prompt(prompt, ai_settings.get("groqKey"), ai_settings.get("groqModel"), temperature)

        if selected_ai == "copilot":
            extras = {}
            if images:
                extras["images"] = images
            if skills and self.supports_native_skills("copilot"):
                extras["skills"] = skills
            for attempt in range(2):
                raw = self._copilot.send_prompt(
                    prompt, github_token=github_token, preferred_model=ai_settings.get("copilotModel"), **extras
                )
                try:
                    return parse_json_loosely(raw)
                except RuntimeError as error:
                    if attempt == 1 or "INVALID_JSON_RESPONSE" not in str(error):
                        raise

        return gemini.gemini_json_prompt(
            prompt, ai_settings.get("geminiKey"), ai_settings.get("geminiModel"), temperature, images=images
        )

    def vision_json_prompt(self, selected_ai, ai_settings, prompt, images, temperature=0.1, github_token=None):
        """json_prompt com imagens anexas (sem skills: a leitura das imagens nao precisa delas)."""
        return self.agent_json_prompt(selected_ai, ai_settings, prompt, images, None, temperature, github_token)

    def text_prompt(self, selected_ai, ai_settings, prompt, temperature=0.3, github_token=None):
        ai_settings = ai_settings or {}
        skills = ai_settings.get("skills")
        prompt = with_skills(prompt, skills, _skills_budget(selected_ai))

        if selected_ai == "groq":
            return groq.groq_text_prompt(prompt, ai_settings.get("groqKey"), ai_settings.get("groqModel"), temperature)

        if selected_ai == "copilot":
            extras = {"skills": skills} if skills and self.supports_native_skills("copilot") else {}
            return self._copilot.send_prompt(
                prompt, github_token=github_token, preferred_model=ai_settings.get("copilotModel"), **extras
            )

        return gemini.gemini_text_prompt(
            prompt, ai_settings.get("geminiKey"), ai_settings.get("geminiModel"), temperature
        )

    def list_gemini_models(self, gemini_key):
        return gemini.fetch_gemini_models(gemini_key)

    def list_groq_models(self, groq_key):
        return groq.fetch_groq_models(groq_key)
