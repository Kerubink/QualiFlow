"""
Orquestracao de geracao de cenarios de teste (decomposicao -> lotes -> RTM) e adaptacao de cenarios
copiados para outro card.

Portado do frontend (services/orchestration/testGeneration.js + postProcessor.js) para centralizar no
backend toda a logica de prompt engineering e regras de negocio. Depende apenas de domain e das portas
(AiGateway, PromptCatalog); provedores e templates sao injetados pela composicao.
"""
import threading
import time

from ...shared.log import log
from ...shared.usage_meter import run_in_current_context
from ..domain import deploy_validation as deploy
from ..domain import run_plan
from ..domain.criteria import parse_acceptance_criteria
from ..domain.deduplication import remove_duplicate_scenarios
from ..domain.errors import classify_ai_error, is_daily_limit_error, is_rate_limit_error
from ..domain.existing_tests import apply_reuse_decisions, attach_existing_ids, digest_existing_tests
from ..domain.assistant_chat import prepare_context, prepare_messages
from ..domain.images import analysis_to_text, image_refs
from ..domain.estimation import normalize_estimates, prepare_cards, prepare_reference
from ..domain.failure_report import normalize_report, prepare_failures, prepare_work_item
from ..domain.planning import fallback_test_plan, prefix_for_type, resolve_chunk_size, split_in_chunks
from ..domain.post_processing import post_process_generated_scenarios
from ..domain.rtm import select_coverage


def _card_label(card_data):
    card = card_data if isinstance(card_data, dict) else {}
    return f"{card.get('id') or card.get('work_item_id') or card.get('key') or '?'} {card.get('title') or ''}".strip()


HEARTBEAT_SECONDS = 8
MAX_RETRY_CALLS = 6  # reenvios de CTs individuais por geracao


def _elapsed(started_at):
    return f"{round(time.time() - started_at, 1)}s"


class GenerationService:
    def __init__(self, ai, prompts):
        """`ai`: porta AiGateway; `prompts`: porta PromptCatalog."""
        self._ai = ai
        self._prompts = prompts

    # --- Modelos disponiveis por provedor ---

    def list_gemini_models(self, gemini_key):
        return self._ai.list_gemini_models(gemini_key)

    def list_groq_models(self, groq_key):
        return self._ai.list_groq_models(groq_key)

    # --- Pipelines (generators de eventos internos) ---

    def _analyze_images(self, selected_ai, ai_settings, card_data, user_focus, images, github_token):
        """Le as imagens (prints do QA e do card) uma vez e devolve (texto da analise, aviso para o QA). Nunca derruba a geracao."""
        if not images:
            return "", None
        if not self._ai.supports_vision(selected_ai):
            log("geracao", "imagens ignoradas: provedor sem visao", ia=selected_ai, imagens=len(images))
            return "", "O provedor de IA escolhido nao le imagens; elas foram ignoradas. Use Gemini ou Copilot (modo SDK) para analisa-las."
        try:
            prompt = self._prompts.build_image_analysis_prompt(card_data, user_focus, image_refs(images))
            parsed = self._ai.vision_json_prompt(
                selected_ai, ai_settings, prompt, [{"mimeType": i["mimeType"], "data": i["data"]} for i in images], 0.1, github_token
            )
            text = analysis_to_text(self._prompts.validate_image_analysis(parsed))
            log("geracao", "imagens analisadas", imagens=len(images), texto=len(text))
            return text, None
        except Exception as error:
            log("geracao", "analise das imagens FALHOU, seguindo sem elas", erro=f"{type(error).__name__}: {error}")
            return "", "Nao consegui analisar as imagens; a geracao seguiu sem elas."

    def orchestrate_scenario_generation(
        self, selected_ai, ai_settings, card_data, user_focus, technical_detail, generation_settings, github_token=None,
        images=None,
    ):
        """Generator: yields ('progress', dict) durante o processo e ('result', dict) ao final."""
        yield "progress", {"stage": "analyzing", "message": "Analisando regras e decompondo os cenarios..."}
        criteria_list = parse_acceptance_criteria((card_data or {}).get("acceptance_criteria") or "")
        log(
            "geracao",
            "iniciada",
            ia=selected_ai,
            card=_card_label(card_data),
            criterios=len(criteria_list),
            tipo=(generation_settings or {}).get("type"),
        )

        notices = []
        image_analysis = ""
        if images:
            yield "progress", {"stage": "analyzing", "message": f"Analisando {len(images)} imagem(ns)..."}
            image_analysis, image_notice = yield from self._await_ai(
                lambda: self._analyze_images(selected_ai, ai_settings, card_data, user_focus, images, github_token),
                {"stage": "analyzing", "message": f"Analisando {len(images)} imagem(ns)..."},
            )
            if image_notice:
                notices.append(image_notice)

        existing_digest = []
        if (generation_settings or {}).get("reuseExisting", True) is not False:
            existing_digest = digest_existing_tests((card_data or {}).get("existing_tests"))
        if existing_digest:
            yield "progress", {"stage": "analyzing", "message": f"Analisando os {len(existing_digest)} CTs que o card ja tem..."}
        decomposition_prompt = self._prompts.build_decomposition_prompt(
            card_data, user_focus, technical_detail, generation_settings, criteria_list, existing_tests=existing_digest,
            image_analysis=image_analysis,
        )

        try:
            decomposition = yield from self._await_ai(
                lambda: self._ai.json_prompt(selected_ai, ai_settings, decomposition_prompt, 0.1, github_token),
                {"stage": "analyzing", "message": "Analisando regras e decompondo os cenarios..."},
            )
        except Exception as error:
            log("geracao", "decomposicao FALHOU, usando plano de fallback", erro=f"{type(error).__name__}: {error}")
            decomposition = None

        rules = (decomposition or {}).get("rules") if isinstance(decomposition, dict) else None
        rules = rules if isinstance(rules, list) else []

        test_plan = (decomposition or {}).get("test_plan") if isinstance(decomposition, dict) else None
        if not isinstance(test_plan, list) or not test_plan:
            test_plan = fallback_test_plan(criteria_list, generation_settings)

        reused_tests, update_map = [], {}
        if existing_digest:
            test_plan, reused_tests, update_map = apply_reuse_decisions(test_plan, existing_digest)
            log(
                "geracao", "CTs existentes analisados",
                existentes=len(existing_digest), ja_cobertos=len(reused_tests), a_atualizar=len(update_map), novos=len(test_plan) - len(update_map),
            )

        chunk_size = resolve_chunk_size((ai_settings or {}).get("generationChunkSize"))

        batches = split_in_chunks(test_plan, chunk_size)
        generated_tests = []
        log("geracao", "plano definido", cenarios_planejados=len(test_plan), lotes=len(batches), tamanho_lote=chunk_size)

        yield "progress", {
            "stage": "batch-start",
            "message": "Gerando cenarios de teste em lotes...",
            "totalBatches": len(batches),
        }

        failed = []  # [(plano do lote, erro)] -- lotes que nao geraram nada
        rate_limited = False
        daily_limit = False
        total_batches = len(batches)

        def run_batch(label, batch_plan, batch_number):
            """Generator: gera um lote e junta os CTs novos em generated_tests. Devolve None se ok ou o erro se falhou."""
            nonlocal generated_tests
            progress = {"stage": "batch-progress", "message": f"Gerando {label}...", "batchIndex": batch_number, "totalBatches": total_batches}
            yield "progress", progress
            batch_prompt = self._prompts.build_batch_prompt(
                card_data, criteria_list, rules, batch_plan, generation_settings, user_focus, technical_detail,
                already_generated=generated_tests, image_analysis=image_analysis,
            )
            try:
                batch_result = yield from self._await_ai(
                    lambda: self._ai.json_prompt(selected_ai, ai_settings, batch_prompt, 0.2, github_token), progress
                )
            except Exception as error:
                # Um lote com falha (limite do provedor, timeout, JSON cortado) nao derruba os ja gerados; ele volta
                # na fase de reenvio abaixo, em CTs individuais.
                log("geracao", f"{label} FALHOU", erro=f"{type(error).__name__}: {error}")
                return error
            batch_cases = batch_result.get("test_cases") if isinstance(batch_result, dict) else None
            batch_cases = batch_cases if isinstance(batch_cases, list) else []
            batch_cases = attach_existing_ids(batch_cases, update_map, batch_plan)
            # Remove na hora o que o modelo repetiu em relacao aos lotes anteriores (e dentro do proprio lote), para
            # que os proximos lotes ja recebam a lista sem repeticoes em `already_generated`.
            unique_cases, duplicates = remove_duplicate_scenarios([*generated_tests, *batch_cases])
            added = len(unique_cases) - len(generated_tests)
            generated_tests = unique_cases
            log("geracao", f"{label} ok", cts=added, repetidos_removidos=len(duplicates) or None)
            return None

        for batch_index, batch_plan in enumerate(batches):
            error = yield from run_batch(f"lote {batch_index + 1} de {total_batches}", batch_plan, batch_index + 1)
            if error is None:
                continue
            failed.append((batch_plan, error))
            rate_limited = rate_limited or is_rate_limit_error(error)
            if is_daily_limit_error(error):
                daily_limit = True
                break  # cota do dia acabou: os proximos lotes falhariam igual

        # Reenvio dos lotes que falharam, um CT por chamada (resposta curta: cabe no limite de saida e de tokens por
        # minuto dos planos gratuitos). No maximo MAX_RETRY_CALLS chamadas para nao queimar a cota do usuario.
        pending = [item for plan, _error in failed for item in plan] if not daily_limit else []
        retried_calls = 0
        recovered_before = len(generated_tests)
        for item in pending:
            if retried_calls >= MAX_RETRY_CALLS:
                break
            retried_calls += 1
            error = yield from run_batch(f"reenvio do cenario {retried_calls} de {min(len(pending), MAX_RETRY_CALLS)}", [item], total_batches)
            if error is not None:
                rate_limited = rate_limited or is_rate_limit_error(error)
                if is_daily_limit_error(error):
                    daily_limit = True
                    break
        recovered = len(generated_tests) - recovered_before
        if failed:
            log("geracao", "reenvio dos lotes que falharam", cenarios_pendentes=len(pending), recuperados=recovered)

        planned = len(test_plan)
        missing = max(0, planned - len([t for t in generated_tests if isinstance(t, dict)]))
        if missing and (failed or daily_limit):
            if daily_limit:
                reason = "a cota diaria do plano gratuito do provedor acabou"
            elif rate_limited:
                reason = "o provedor atingiu o limite de uso por minuto (plano gratuito)"
            else:
                reason = "o modelo nao devolveu uma resposta valida"
            notices.append(
                f"Foram gerados {len(generated_tests)} de {planned} cenarios planejados: {reason}. "
                "Aguarde um pouco e gere de novo para completar, ou escolha um modelo mais leve."
            )

        if not generated_tests and reused_tests and not test_plan:
            # Tudo ja estava coberto pelos CTs existentes: nada a criar, o resultado so informa quais CTs cobrem.
            yield "progress", {"stage": "done", "message": "Os CTs existentes ja cobrem o pedido."}
            yield "result", {
                "total_criterios": len(criteria_list),
                "total_tests": 0,
                "coverage_analysis": {"rtm_matrix": [], "insights": "Os CTs existentes do card ja cobrem o que foi pedido.", "coverage_score": "100%"},
                "test_cases": [],
                "reused_tests": reused_tests,
                **({"notices": notices} if notices else {}),
            }
            return
        if not generated_tests:
            if rate_limited and failed:
                raise failed[-1][1]  # mantem a causa real (limite de uso) para a UI explicar, em vez de um erro generico
            raise RuntimeError("Nao foi possivel gerar casos de teste no lote.")

        yield "progress", {"stage": "rtm", "message": "Montando matriz RTM e analise de cobertura..."}
        if rate_limited:
            # Provedor no limite: poupa a chamada extra da RTM (ela so melhora o texto) e usa a cobertura calculada local.
            final_coverage = select_coverage(None, criteria_list, generated_tests)
        else:
            final_coverage = yield from self._build_coverage(
                selected_ai, ai_settings, criteria_list, generated_tests, github_token
            )

        log("geracao", "RTM montada", cobertura=(final_coverage or {}).get("coverage_score"), total_cts=len(generated_tests))
        yield "progress", {"stage": "done", "message": "Geracao concluida com sucesso."}

        yield "result", {
            "total_criterios": len(criteria_list) or len(final_coverage["rtm_matrix"]),
            "total_tests": len(generated_tests),
            "coverage_analysis": final_coverage,
            "test_cases": generated_tests,
            **({"reused_tests": reused_tests} if reused_tests else {}),
            **({"notices": notices} if notices else {}),
        }

    def orchestrate_scenario_adaptation(
        self,
        selected_ai,
        ai_settings,
        target_card_data,
        source_work_item,
        copied_scenarios,
        user_focus,
        technical_detail,
        generation_settings,
        github_token=None,
    ):
        criteria_list = parse_acceptance_criteria((target_card_data or {}).get("acceptance_criteria") or "")
        log(
            "adaptacao",
            "iniciada",
            ia=selected_ai,
            card_alvo=_card_label(target_card_data),
            origem=(source_work_item or {}).get("id"),
            cts_copiados=len(copied_scenarios) if isinstance(copied_scenarios, list) else 0,
        )
        normalized_copied = copied_scenarios if isinstance(copied_scenarios, list) else []

        if not normalized_copied:
            raise RuntimeError("Nao ha cenarios copiados para ajustar.")

        yield "progress", {"stage": "analyzing", "message": "Analisando CTs copiados e criterios do card alvo..."}

        adaptation_prompt = self._prompts.build_adaptation_prompt(
            target_card_data,
            source_work_item,
            normalized_copied,
            criteria_list,
            generation_settings,
            user_focus,
            technical_detail,
        )

        adaptation_result = yield from self._await_ai(
            lambda: self._ai.json_prompt(selected_ai, ai_settings, adaptation_prompt, 0.2, github_token),
            {"stage": "analyzing", "message": "Analisando CTs copiados e criterios do card alvo..."},
        )
        adapted_cases = adaptation_result.get("test_cases") if isinstance(adaptation_result, dict) else None
        adapted_cases = adapted_cases if isinstance(adapted_cases, list) else []

        if not adapted_cases:
            raise RuntimeError("A IA nao retornou cenarios ajustados para o card alvo.")

        yield "progress", {"stage": "rtm", "message": "Montando matriz RTM para validar cobertura apos ajustes..."}

        final_coverage = yield from self._build_coverage(
            selected_ai, ai_settings, criteria_list, adapted_cases, github_token
        )

        log("adaptacao", "RTM atualizada", total_cts=len(adapted_cases))
        yield "progress", {"stage": "done", "message": "Ajuste concluido com RTM atualizado."}

        yield "result", {
            "total_criterios": len(criteria_list) or len(final_coverage["rtm_matrix"]),
            "total_tests": len(adapted_cases),
            "coverage_analysis": final_coverage,
            "test_cases": adapted_cases,
        }

    @staticmethod
    def _await_ai(call, progress):
        """Generator: executa `call` (chamada bloqueante ao modelo) em uma thread e, enquanto espera, emite um evento
        `progress` periodico (mesmo stage, com `waitingSeconds`). Assim o stream NDJSON nunca fica minutos em
        silencio durante uma chamada lenta de IA: a UI continua mostrando o andamento e a conexao se mantem ativa.
        Devolve o resultado de `call` (via `yield from`) ou relanca a excecao dele."""
        outcome = {}

        def run():
            try:
                outcome["value"] = call()
            except BaseException as error:  # repassada ao chamador abaixo
                outcome["error"] = error

        worker = threading.Thread(target=run_in_current_context(run), daemon=True, name="ai-call")
        worker.start()
        started_at = time.time()
        while True:
            worker.join(HEARTBEAT_SECONDS)
            if not worker.is_alive():
                break
            waited = round(time.time() - started_at)
            yield "progress", {
                **progress,
                "message": f"{progress['message']} (aguardando a IA ha {waited}s)",
                "waitingSeconds": waited,
            }
        if "error" in outcome:
            raise outcome["error"]
        return outcome.get("value")

    def _build_coverage(self, selected_ai, ai_settings, criteria_list, test_cases, github_token):
        """Generator: RTM via IA; se falhar ou vier mal formada, usa a cobertura heuristica de fallback."""
        coverage_analysis = None
        try:
            rtm_prompt = self._prompts.build_rtm_prompt(criteria_list, test_cases)
            rtm_result = yield from self._await_ai(
                lambda: self._ai.json_prompt(selected_ai, ai_settings, rtm_prompt, 0.1, github_token),
                {"stage": "rtm", "message": "Montando matriz RTM e analise de cobertura..."},
            )
            coverage_analysis = rtm_result.get("coverage_analysis") if isinstance(rtm_result, dict) else None
        except Exception as error:
            log("geracao", "RTM via IA FALHOU, usando cobertura heuristica", erro=f"{type(error).__name__}: {error}")
            coverage_analysis = None

        return select_coverage(coverage_analysis, criteria_list, test_cases)

    def legacy_generate_scenarios(
        self, selected_ai, ai_settings, card_data, user_focus, technical_detail, generation_settings, github_token=None
    ):
        """Fallback single-shot (sem decomposicao em lotes), usado quando a orquestracao completa falha.

        Reutiliza build_qa_generation_prompt (o mesmo prompt do endpoint dedicado do Copilot) para
        nao manter uma segunda copia divergente das regras de geracao de teste.
        """
        prompt = self._prompts.build_qa_generation_prompt(card_data, user_focus, technical_detail, generation_settings)
        return self._ai.json_prompt(selected_ai, ai_settings, prompt, 0.2, github_token)

    def draft_failure_report(self, selected_ai, ai_settings, kind, work_item, failures, github_token=None):
        """Rascunho (titulo, severidade, comportamentos e passos) de um bug/fix a partir de CTs reprovados.

        ValueError se a entrada for invalida. Uma lista com varios CTs vira um relatorio consolidado.
        """
        prepared = prepare_failures(failures)
        log("falha", "rascunho iniciado", ia=selected_ai, tipo=kind, cts=len(prepared))
        prompt = self._prompts.build_failure_report_prompt(
            kind, prepare_work_item(work_item), prepared, consolidated=len(prepared) > 1
        )
        parsed = self._ai.json_prompt(selected_ai, ai_settings, prompt, 0.2, github_token)
        report = normalize_report(self._prompts.validate_failure_report(parsed))
        log("falha", "rascunho concluido", tipo=kind)
        return report

    def suggest_story_points(self, selected_ai, ai_settings, cards, reference, github_token=None):
        """Sugestao de story points (e esforco de teste) para cards sem pontuacao. So le: nada vai para o board.

        ValueError se a entrada for invalida. Cards que a IA nao devolveu ficam fora da lista de retorno.
        """
        prepared = prepare_cards(cards)
        log("estimativa", "sugestao iniciada", ia=selected_ai, cards=len(prepared))
        prompt = self._prompts.build_sprint_estimate_prompt(prepared, prepare_reference(reference))
        parsed = self._ai.json_prompt(selected_ai, ai_settings, prompt, 0.2, github_token)
        estimates = normalize_estimates(self._prompts.validate_sprint_estimate(parsed), prepared)

        # Modelos pequenos (Gemini/Groq free) as vezes devolvem menos itens que cards: pede so os que faltaram, uma vez.
        done = {str(e["id"]) for e in estimates}
        missing = [c for c in prepared if str(c["id"]) not in done]
        if missing and estimates:
            try:
                retry_prompt = self._prompts.build_sprint_estimate_prompt(missing, prepare_reference(reference))
                retry = self._ai.json_prompt(selected_ai, ai_settings, retry_prompt, 0.2, github_token)
                estimates += normalize_estimates(self._prompts.validate_sprint_estimate(retry), missing)
            except Exception as error:  # a parte ja estimada nao pode ser perdida
                log("estimativa", "reenvio dos faltantes FALHOU", faltantes=len(missing), erro=str(error)[:200])
        log("estimativa", "sugestao concluida", sugeridos=len(estimates), pedidos=len(prepared))
        return estimates

    def plan_run_order(self, selected_ai, ai_settings, work_item, cases, notes=None, github_token=None):
        """Ordem produtiva dos CTs do runner, agrupados por modulo/tela. ValueError se a entrada for invalida."""
        prepared = run_plan.prepare_cases(cases)
        log("runner", "plano de execucao iniciado", ia=selected_ai, cts=len(prepared))
        prompt = self._prompts.build_run_plan_prompt(
            run_plan.prepare_work_item(work_item), prepared, str(notes or "").strip()[:2000])
        parsed = self._ai.json_prompt(selected_ai, ai_settings, prompt, 0.2, github_token)
        plan = run_plan.normalize_plan(self._prompts.validate_run_plan(parsed), prepared)
        log("runner", "plano de execucao concluido", grupos=len(plan["groups"]))
        return plan

    def plan_deploy_validation(self, selected_ai, ai_settings, environment, cards, notes, github_token=None):
        """Plano de validacao de deploy (verificacoes por card + smoke) para o ambiente. ValueError se a entrada for invalida."""
        env = deploy.normalize_environment(environment)
        prepared = deploy.prepare_cards(cards)
        log("deploy", "plano iniciado", ia=selected_ai, ambiente=env, cards=len(prepared))
        prompt = self._prompts.build_deploy_plan_prompt(env, prepared, str(notes or "").strip()[:2000])
        parsed = self._ai.json_prompt(selected_ai, ai_settings, prompt, 0.3, github_token)
        plan = deploy.normalize_plan(self._prompts.validate_deploy_plan(parsed), prepared)
        log("deploy", "plano concluido", verificacoes=len(plan["checks"]))
        return plan

    def report_deploy_validation(self, selected_ai, ai_settings, session, qa_verdict=None, github_token=None):
        """Relatorio final da validacao; o veredito da IA nunca e mais brando que o sugerido pelas regras."""
        prepared = deploy.prepare_session(session)
        if not prepared["checks"]:
            raise ValueError("A validacao nao tem verificacoes para relatar.")
        suggested, reasons = deploy.suggest_verdict(prepared["checks"])
        verdict = qa_verdict if qa_verdict in deploy.VERDICTS else ""
        log("deploy", "relatorio iniciado", ia=selected_ai, sugerido=suggested)
        prompt = self._prompts.build_deploy_report_prompt(
            prepared, deploy.summarize(prepared["checks"]), suggested, reasons, verdict)
        parsed = self._ai.json_prompt(selected_ai, ai_settings, prompt, 0.2, github_token)
        report = deploy.normalize_report(self._prompts.validate_deploy_report(parsed), prepared["checks"])
        log("deploy", "relatorio concluido", veredito=report["verdict"])
        return report

    def deploy_assistant_reply(self, selected_ai, ai_settings, context, messages, github_token=None):
        """Resposta do assistente na validacao de deploy (texto livre). O contexto vem sempre do cliente."""
        prepared = deploy.prepare_messages(messages)
        log("deploy", "assistente iniciado", ia=selected_ai, mensagens=len(prepared))
        prompt = self._prompts.build_deploy_assistant_prompt(deploy.prepare_chat_context(context), prepared)
        reply = str(self._ai.text_prompt(selected_ai, ai_settings, prompt, 0.4, github_token) or "").strip()
        if not reply:
            raise RuntimeError("O assistente devolveu uma resposta vazia.")
        return reply

    def assistant_reply(self, selected_ai, ai_settings, context, messages, github_token=None):
        """Resposta do assistente de QA do runner (texto livre) para a ultima mensagem do QA.

        ValueError se o historico for invalido. O contexto (card, CT atual, console) e sempre reenviado pelo
        cliente: o backend nao guarda conversa.
        """
        prepared = prepare_messages(messages)
        log("assistente", "resposta iniciada", ia=selected_ai, mensagens=len(prepared))
        prompt = self._prompts.build_runner_assistant_prompt(prepare_context(context), prepared)
        reply = str(self._ai.text_prompt(selected_ai, ai_settings, prompt, 0.4, github_token) or "").strip()
        if not reply:
            raise RuntimeError("O assistente devolveu uma resposta vazia.")
        log("assistente", "resposta concluida")
        return reply

    def evaluate_coverage(self, selected_ai, card_data, ai_settings, github_token=None):
        card_data = card_data or {}
        log("cobertura", "avaliacao iniciada", ia=selected_ai, card=_card_label(card_data))
        if not card_data.get("existing_tests"):
            log("cobertura", "sem testes existentes, nada a avaliar")
            return "Nao ha testes existentes para avaliar."

        prompt = self._prompts.build_qa_evaluation_prompt(card_data)
        result = self._ai.text_prompt(selected_ai, ai_settings, prompt, 0.3, github_token)
        log("cobertura", "avaliacao concluida")
        return result

    # --- Eventos de streaming (a interface serializa cada evento como uma linha NDJSON) ---

    def stream_generation(
        self, selected_ai, ai_settings, card_data, user_focus, technical_detail, generation_settings, github_token=None,
        images=None,
    ):
        """Generator de eventos: {"type": "progress", ...} | {"type": "result", "data": ...} |
        {"type": "error", "error": {code, message}, "cause": Exception}."""
        started_at = time.time()
        try:
            final_result = None
            for kind, payload in self.orchestrate_scenario_generation(
                selected_ai,
                ai_settings,
                card_data,
                user_focus,
                technical_detail,
                generation_settings,
                github_token=github_token,
                images=images,
            ):
                if kind == "progress":
                    yield {"type": "progress", **payload}
                else:
                    final_result = payload

            if final_result is None:
                raise RuntimeError("Orquestracao nao retornou resultado.")

            processed = post_process_generated_scenarios(
                final_result, card_data, prefix_for_type((generation_settings or {}).get("type"))
            )
            log("geracao", "CONCLUIDA", cts=len(processed.get("test_cases") or []), duracao=_elapsed(started_at))
            yield {"type": "result", "data": processed}
        except Exception as error:
            if is_rate_limit_error(error):
                # O fallback legado e mais uma chamada ao mesmo provedor no limite: so repetiria o erro.
                yield self._error_event(selected_ai, error)
                return
            try:
                log(
                    "geracao",
                    "orquestracao completa FALHOU, caindo para o fallback legado (single-shot)",
                    erro=f"{type(error).__name__}: {error}",
                )
                yield {"type": "progress", "stage": "fallback", "message": "Executando fluxo legado de geracao..."}
                raw = self.legacy_generate_scenarios(
                    selected_ai,
                    ai_settings,
                    card_data,
                    user_focus,
                    technical_detail,
                    generation_settings,
                    github_token=github_token,
                )
                processed = post_process_generated_scenarios(
                    raw, card_data, prefix_for_type((generation_settings or {}).get("type"))
                )
                log("geracao", "CONCLUIDA via fallback legado", cts=len(processed.get("test_cases") or []), duracao=_elapsed(started_at))
                yield {"type": "result", "data": processed}
            except Exception as fallback_error:
                yield self._error_event(selected_ai, fallback_error)

    def stream_adaptation(
        self,
        selected_ai,
        ai_settings,
        target_card_data,
        source_work_item,
        copied_scenarios,
        user_focus,
        technical_detail,
        generation_settings,
        github_token=None,
    ):
        """Mesmo formato de eventos de stream_generation, sem fallback legado."""
        started_at = time.time()
        try:
            final_result = None
            for kind, payload in self.orchestrate_scenario_adaptation(
                selected_ai,
                ai_settings,
                target_card_data,
                source_work_item,
                copied_scenarios,
                user_focus,
                technical_detail,
                generation_settings,
                github_token=github_token,
            ):
                if kind == "progress":
                    yield {"type": "progress", **payload}
                else:
                    final_result = payload

            if final_result is None:
                raise RuntimeError("Orquestracao de adaptacao nao retornou resultado.")

            processed = post_process_generated_scenarios(final_result, target_card_data)
            log("adaptacao", "CONCLUIDA", cts=len(processed.get("test_cases") or []), duracao=_elapsed(started_at))
            yield {"type": "result", "data": processed}
        except Exception as error:
            yield self._error_event(selected_ai, error)

    @staticmethod
    def _error_event(selected_ai, error):
        classified = classify_ai_error(selected_ai, error)
        log(
            "erro",
            "operacao de IA falhou",
            ia=selected_ai,
            codigo=classified["code"],
            http=classified["httpStatus"],
            detalhe=f"{type(error).__name__}: {error}",
        )
        return {"type": "error", "error": classify_ai_error(selected_ai, error), "cause": error}
