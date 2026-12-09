"""Portas (contratos) que a camada de aplicacao de geracao exige da infraestrutura.

Implementacoes: infrastructure/ai_gateway.py (AiGateway), infrastructure/prompts.py (PromptCatalog)
e infrastructure/providers/copilot.py (CopilotGateway).
"""
from typing import Protocol


class AiGateway(Protocol):
    def json_prompt(self, selected_ai, ai_settings, prompt, temperature=0.2, github_token=None):
        """Envia o prompt ao provedor e devolve a resposta ja parseada como JSON."""

    def text_prompt(self, selected_ai, ai_settings, prompt, temperature=0.3, github_token=None):
        """Envia o prompt ao provedor e devolve o texto bruto."""

    def agent_json_prompt(self, selected_ai, ai_settings, prompt, images=None, skills=None, temperature=0.2, github_token=None):
        """Como json_prompt, com captura(s) de tela (`images`: {mimeType, data base64}) e skills do QA. Provedores sem
        visao ou sem skills nativas ignoram o que nao suportam (o servico ja avisou no prompt / pos as skills inline)."""

    def supports_vision(self, selected_ai): ...

    def vision_json_prompt(self, selected_ai, ai_settings, prompt, images, temperature=0.1, github_token=None): ...

    def supports_native_skills(self, selected_ai): ...

    def copilot_mode(self): ...

    def list_gemini_models(self, gemini_key): ...

    def list_groq_models(self, groq_key): ...


class CopilotGateway(Protocol):
    def send_prompt(self, prompt, github_token=None, preferred_model=None): ...

    def get_model_candidates(self, preferred_model=None): ...

    def get_status(self): ...


class PromptCatalog(Protocol):
    def with_skills(self, prompt, skills): ...

    def build_qa_prompt(self, user_prompt): ...

    def validate_failure_report(self, parsed_response): ...

    def build_failure_report_prompt(self, kind, work_item, failures, consolidated): ...

    def build_agent_step_prompt(self, context, observation, history, skills, has_image): ...

    def build_sprint_estimate_prompt(self, cards, reference): ...

    def validate_sprint_estimate(self, parsed_response): ...

    def validate_agent_step(self, parsed_response): ...

    def build_runner_assistant_prompt(self, context, messages): ...

    def build_qa_generation_prompt(self, card_data, user_focus, technical_detail, generation_settings): ...

    def build_qa_evaluation_prompt(self, card_data): ...

    def build_image_analysis_prompt(self, card_data, user_focus, images): ...

    def validate_image_analysis(self, parsed_response): ...

    def build_decomposition_prompt(
        self, card_data, user_focus, technical_detail, generation_settings, criteria_list, existing_tests=None,
        image_analysis=None,
    ): ...

    def build_batch_prompt(
        self, card_data, criteria_list, rules, batch_plan, generation_settings, user_focus, technical_detail,
        already_generated=None, image_analysis=None,
    ): ...

    def build_rtm_prompt(self, criteria_list, generated_tests): ...

    def build_adaptation_prompt(
        self,
        target_card_data,
        source_work_item,
        copied_scenarios,
        criteria_list,
        generation_settings,
        user_focus,
        technical_detail,
    ): ...

    def validate_generated_test_cases(self, parsed_response): ...
