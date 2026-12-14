"""Catalogo de prompts: monta as variaveis de cada template Jinja2 (prompts/system/*.j2) e renderiza
via prompt_registry. Implementa a porta PromptCatalog (application/ports.py).

O texto dos prompts vive nos .j2; aqui so ha preparacao de dados. Mantem um unico lugar definindo o
que "gerar casos de teste" e "avaliar cobertura" significam, independente do provedor de IA.
"""
import json

from ..domain import deploy_validation, estimation
from ..domain.cards import detect_track_from_tags
from ..domain.criteria import strip_html
from ..domain.rtm import summarize_tests_for_rtm
from ..domain.scenarios import compact_scenarios_for_adaptation
from . import prompt_registry
from .skills_prompt import with_skills


class PromptCatalog:
    def with_skills(self, prompt, skills):
        return with_skills(prompt, skills)

    def build_qa_prompt(self, user_prompt):
        return prompt_registry.render(
            "system/qa_test_debug.j2",
            user_prompt=user_prompt.strip(),
            expected_json_structure=prompt_registry.schema_example("qa_test_debug.schema.json"),
        )

    def build_failure_report_prompt(self, kind, work_item, failures, consolidated):
        return prompt_registry.render(
            "system/failure_report.j2",
            kind=kind,
            consolidated=consolidated,
            work_item=work_item,
            failures=failures,
            expected_json_structure=prompt_registry.schema_example("failure_report.schema.json"),
        )

    def build_sprint_estimate_prompt(self, cards, reference):
        return prompt_registry.render(
            "system/sprint_estimate.j2",
            cards=cards,
            reference=reference,
            scale=estimation.SCALE,
            max_risks=estimation.MAX_RISKS,
            expected_json_structure=prompt_registry.schema_example("sprint_estimate.schema.json"),
        )

    def validate_sprint_estimate(self, parsed_response):
        prompt_registry.validate_against_schema("sprint_estimate.schema.json", parsed_response)
        return parsed_response

    def build_run_plan_prompt(self, work_item, cases, notes):
        return prompt_registry.render(
            "system/run_plan.j2",
            work_item=work_item,
            cases=cases,
            notes=notes,
            expected_json_structure=prompt_registry.schema_example("run_plan.schema.json"),
        )

    def validate_run_plan(self, parsed_response):
        prompt_registry.validate_against_schema("run_plan.schema.json", parsed_response)
        return parsed_response

    def build_deploy_plan_prompt(self, environment, cards, notes):
        return prompt_registry.render(
            "system/deploy_plan.j2",
            environment=environment,
            cards=cards,
            notes=notes,
            max_steps=deploy_validation.MAX_STEPS,
            max_checks=deploy_validation.MAX_CHECKS,
            expected_json_structure=prompt_registry.schema_example("deploy_plan.schema.json"),
        )

    def validate_deploy_plan(self, parsed_response):
        prompt_registry.validate_against_schema("deploy_plan.schema.json", parsed_response)
        return parsed_response

    def build_deploy_report_prompt(self, session, counts, suggested, reasons, qa_verdict):
        return prompt_registry.render(
            "system/deploy_report.j2",
            session=session,
            counts=counts,
            suggested=suggested,
            reasons=reasons,
            qa_verdict=qa_verdict,
            expected_json_structure=prompt_registry.schema_example("deploy_report.schema.json"),
        )

    def validate_deploy_report(self, parsed_response):
        prompt_registry.validate_against_schema("deploy_report.schema.json", parsed_response)
        return parsed_response

    def build_deploy_assistant_prompt(self, context, messages):
        return prompt_registry.render("system/deploy_assistant.j2", messages=messages, **context)

    def build_runner_assistant_prompt(self, context, messages):
        return prompt_registry.render("system/runner_assistant.j2", messages=messages, **context)

    def build_agent_step_prompt(self, context, observation, history, skills, has_image, skill_index=None):
        return prompt_registry.render(
            "system/agent_step.j2",
            observation=observation,
            history=history,
            skills=skills,
            skill_index=skill_index or [],
            has_image=has_image,
            expected_json_structure=prompt_registry.schema_example("agent_action.schema.json"),
            **context,
        )

    def validate_agent_step(self, parsed_response):
        prompt_registry.validate_against_schema("agent_action.schema.json", parsed_response)
        return parsed_response

    def build_image_analysis_prompt(self, card_data, user_focus, images):
        card_data = card_data or {}
        return prompt_registry.render(
            "system/image_analysis.j2",
            work_item={
                "id": card_data.get("id"),
                "title": card_data.get("title"),
                "description": strip_html(card_data.get("description") or "")[:1500],
            },
            user_focus=user_focus or "",
            images=images,
            expected_json_structure=prompt_registry.schema_example("image_analysis.schema.json"),
        )

    def validate_image_analysis(self, parsed_response):
        prompt_registry.validate_against_schema("image_analysis.schema.json", parsed_response)
        return parsed_response

    def validate_failure_report(self, parsed_response):
        prompt_registry.validate_against_schema("failure_report.schema.json", parsed_response)
        return parsed_response

    def build_qa_generation_prompt(self, card_data, user_focus, technical_detail, generation_settings):
        """Prompt de geracao single-shot de cenarios a partir de um card e das configuracoes de geracao.

        Usado tanto pelo endpoint dedicado do Copilot quanto pelo fallback legado da orquestracao.
        """
        card_data = card_data or {}
        generation_settings = generation_settings or {}

        track = detect_track_from_tags(card_data.get("tags"))
        objective = generation_settings.get("objective") or "All Objectives"
        test_type = generation_settings.get("type") or "Funcional"
        granularity = generation_settings.get("granularity") or "Detalhado"
        data_level = generation_settings.get("dataLevel") or "Massa de dados basica"

        existing_tests = card_data.get("existing_tests")
        legacy_tests_for_upgrade = json.dumps(existing_tests, ensure_ascii=False) if existing_tests else "Nenhum"

        return prompt_registry.render(
            "system/qa_generator.j2",
            track=track,
            objective=objective,
            test_type=test_type,
            granularity=granularity,
            data_level=data_level,
            work_item={
                "id": card_data.get("id"),
                "title": card_data.get("title"),
                "description": card_data.get("description"),
                "acceptance_criteria": card_data.get("acceptance_criteria"),
                "tags": card_data.get("tags"),
            },
            user_technical_context=user_focus or "Nao informado pelo usuario.",
            deep_technical_detail=technical_detail or "Nao informado.",
            legacy_tests_for_upgrade=legacy_tests_for_upgrade,
            expected_json_structure=prompt_registry.schema_example("qa_test_case.schema.json"),
        )

    def build_qa_evaluation_prompt(self, card_data):
        card_data = card_data or {}
        return prompt_registry.render(
            "system/qa_evaluator.j2",
            acceptance_criteria=card_data.get("acceptance_criteria"),
            existing_tests=card_data.get("existing_tests"),
        )

    def build_decomposition_prompt(
        self, card_data, user_focus, technical_detail, generation_settings, criteria_list, existing_tests=None,
        image_analysis=None,
    ):
        card_data = card_data or {}
        return prompt_registry.render(
            "system/decomposition.j2",
            generation_settings=generation_settings,
            work_item={
                "id": card_data.get("id"),
                "title": card_data.get("title"),
                "description": strip_html(card_data.get("description") or ""),
                "acceptance_criteria": criteria_list,
                "tags": card_data.get("tags") or "",
            },
            existing_tests=existing_tests or [],
            image_analysis=image_analysis or "",
            user_focus=user_focus or "",
            technical_detail=technical_detail or "",
        )

    def build_batch_prompt(
        self,
        card_data,
        criteria_list,
        rules,
        batch_plan,
        generation_settings,
        user_focus,
        technical_detail,
        already_generated=None,
        image_analysis=None,
    ):
        card_data = card_data or {}
        return prompt_registry.render(
            "system/batch_generation.j2",
            rules=rules,
            generation_settings=generation_settings,
            work_item={
                "id": card_data.get("id"),
                "title": card_data.get("title"),
                "description": strip_html(card_data.get("description") or ""),
                "acceptance_criteria": criteria_list,
                "tags": card_data.get("tags") or "",
            },
            user_focus=user_focus or "",
            technical_detail=technical_detail or "",
            batch_plan=batch_plan,
            image_analysis=image_analysis or "",
            already_generated=[
                {"id": test.get("id"), "title": test.get("title")}
                for test in (already_generated or [])
                if isinstance(test, dict)
            ],
        )

    def build_rtm_prompt(self, criteria_list, generated_tests):
        return prompt_registry.render(
            "system/rtm.j2",
            criteria_list=criteria_list,
            generated_tests=summarize_tests_for_rtm(generated_tests),
        )

    def build_adaptation_prompt(
        self,
        target_card_data,
        source_work_item,
        copied_scenarios,
        criteria_list,
        generation_settings,
        user_focus,
        technical_detail,
    ):
        target_card_data = target_card_data or {}
        source_work_item = source_work_item or {}

        return prompt_registry.render(
            "system/adaptation.j2",
            generation_settings=generation_settings,
            source_work_item_id=source_work_item.get("id"),
            source_work_item_title=source_work_item.get("title") or "",
            compact_scenarios=compact_scenarios_for_adaptation(copied_scenarios),
            target_context={
                "id": target_card_data.get("id"),
                "title": target_card_data.get("title"),
                "description": strip_html(target_card_data.get("description") or ""),
                "acceptance_criteria": criteria_list,
                "tags": target_card_data.get("tags") or "",
            },
            user_focus=user_focus or "",
            technical_detail=technical_detail or "",
        )

    def validate_generated_test_cases(self, parsed_response):
        """Valida a resposta do modelo contra o JSON Schema (levanta RuntimeError 'invalid_json_response...')."""
        prompt_registry.validate_against_schema("qa_test_case.schema.json", parsed_response)
