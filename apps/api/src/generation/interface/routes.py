"""Endpoints genericos de geracao/adaptacao/avaliacao de cenarios (Gemini/Groq/Copilot)."""
import json

from flask import Blueprint, Response, jsonify, request, stream_with_context

from ...auth.interface.middleware import github_session_or_error
from ...shared import progress_store
from ...shared.log import log
from ...shared.interface.responses import error_response, is_development
from ...shared.interface.usage_hooks import register_usage_meter
from ...shared.usage_meter import current_meter, use_meter
from ..container import agent_service, generation_service
from ..domain.ai_providers import normalize_selected_ai
from ..domain.agent_step import prepare_skills
from ..domain.images import prepare_images
from ..domain.errors import classify_ai_error
from ..domain.failure_report import normalize_kind

scenario_routes = Blueprint("scenario_routes", __name__)
register_usage_meter(scenario_routes)


def _resolve_github_token(selected_ai):
    """So exige sessao GitHub OAuth quando o provedor selecionado for o Copilot."""
    if selected_ai != "copilot":
        return None, None

    session, error = github_session_or_error()
    if error:
        return None, error

    return session["accessToken"], None


def _ai_settings_with_skills(body):
    """`aiSettings` da requisicao mais as skills do QA (`aiSettings.skills`, validadas). ValueError se malformadas."""
    ai_settings = body.get("aiSettings")
    ai_settings = dict(ai_settings) if isinstance(ai_settings, dict) else {}
    skills = prepare_skills(ai_settings.pop("skills", None))
    if skills:
        ai_settings["skills"] = skills
    return ai_settings


def _agent_ai_settings(body):
    """O agente recebe as skills em `skills` (nao em aiSettings): remove a copia para nao duplicar no prompt."""
    ai_settings = body.get("aiSettings")
    return {k: v for k, v in ai_settings.items() if k != "skills"} if isinstance(ai_settings, dict) else {}


def _ndjson_line(payload):
    return json.dumps(payload, ensure_ascii=False) + "\n"


def _to_ndjson(event):
    """Serializa um evento do servico de aplicacao (progress/result/error) como linha NDJSON."""
    if event["type"] != "error":
        return _ndjson_line(event)

    normalized = event["error"]
    return _ndjson_line(
        {
            "type": "error",
            "error": {
                "code": normalized["code"],
                "message": normalized["message"],
                "details": str(event["cause"]) if is_development() else None,
            },
        }
    )


# O Chrome segura o inicio de respostas "sem tipo conhecido" (como application/x-ndjson) ate juntar ~1 KB para
# detectar o tipo (MIME sniffing); como cada evento de progresso tem ~150 bytes, o front ficava parado e recebia tudo
# de uma vez no fim. `nosniff` desliga esse buffer e o preenchimento inicial cobre proxies/antivirus que tambem
# acumulam bytes. O cliente ignora eventos de tipo desconhecido.
_STREAM_PADDING = _ndjson_line({"type": "padding", "data": " " * 1100})


def _with_usage(event, meter):
    """Acrescenta `usage` (uso real das IAs medido na requisicao) ao evento `result`, ao lado de `data`."""
    if event.get("type") != "result" or meter is None:
        return event
    summary = meter.summary()
    return {**event, "usage": summary} if summary else event


def _ndjson_response(events, progress_id=None):
    meter = current_meter()

    def generate():
        if meter is not None:
            use_meter(meter)  # o gerador roda depois da view: reativa o medidor desta requisicao
        yield _STREAM_PADDING
        seq = 0
        try:
            for event in events:
                if event.get("type") == "progress":
                    # `seq` permite ao cliente juntar o stream e o polling (progress_store) sem repetir eventos.
                    seq += 1
                    event = {**event, "seq": seq}
                    if progress_id:
                        progress_store.append(progress_id, event)
                yield _to_ndjson(_with_usage(event, meter))
        finally:
            if progress_id:
                progress_store.finish(progress_id)

    return Response(
        stream_with_context(generate()),
        mimetype="application/x-ndjson",
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    )


@scenario_routes.get("/api/scenarios/progress/<progress_id>")
def scenarios_progress(progress_id):
    """Polling do progresso de uma geracao/adaptacao em andamento (alternativa ao stream em redes que o acumulam)."""
    progress_id = progress_store.normalize_progress_id(progress_id)
    if not progress_id:
        return error_response("INVALID_PROGRESS_ID", "progressId invalido.", 400)
    try:
        after = max(0, int(request.args.get("after") or 0))
    except ValueError:
        after = 0
    events, finished = progress_store.read(progress_id, after)
    return jsonify({"success": True, "events": events, "finished": finished})


@scenario_routes.post("/api/gemini/models")
def gemini_models():
    body = request.get_json(silent=True) or {}
    try:
        models = generation_service.list_gemini_models(body.get("geminiKey"))
        return jsonify({"success": True, "models": models})
    except Exception as error:
        return error_response("GEMINI_MODELS_ERROR", str(error), 502)


@scenario_routes.post("/api/groq/models")
def groq_models():
    body = request.get_json(silent=True) or {}
    try:
        models = generation_service.list_groq_models(body.get("groqKey"))
        return jsonify({"success": True, "models": models})
    except Exception as error:
        return error_response("GROQ_MODELS_ERROR", str(error), 502)


@scenario_routes.post("/api/coverage/evaluate")
def coverage_evaluate():
    body = request.get_json(silent=True) or {}
    selected_ai = normalize_selected_ai(body.get("selectedAi"))
    card_data = body.get("cardData")

    if not card_data or not isinstance(card_data, dict):
        return error_response("INVALID_BODY", "Body invalido. Envie cardData no payload.", 400)

    try:
        ai_settings = _ai_settings_with_skills(body)
    except ValueError as error:
        return error_response("INVALID_BODY", str(error), 400)

    github_token, auth_error = _resolve_github_token(selected_ai)
    if auth_error:
        return auth_error

    try:
        result = generation_service.evaluate_coverage(selected_ai, card_data, ai_settings, github_token=github_token)
        return jsonify({"success": True, "result": result})
    except Exception as error:
        normalized = classify_ai_error(selected_ai, error)
        return (
            jsonify(
                {
                    "success": False,
                    "error": {
                        "code": normalized["code"],
                        "message": normalized["message"],
                        "details": str(error) if is_development() else None,
                    },
                }
            ),
            normalized["httpStatus"],
        )


@scenario_routes.post("/api/failures/draft")
def failure_draft():
    """Rascunho de bug/fix por IA a partir de um ou mais CTs reprovados (resposta JSON unica)."""
    body = request.get_json(silent=True) or {}
    selected_ai = normalize_selected_ai(body.get("selectedAi"))
    kind = normalize_kind(body.get("kind"))
    if not kind:
        return error_response("INVALID_BODY", "Informe kind: 'bug' ou 'fix'.", 400)

    github_token, auth_error = _resolve_github_token(selected_ai)
    if auth_error:
        return auth_error

    try:
        report = generation_service.draft_failure_report(
            selected_ai, _ai_settings_with_skills(body), kind, body.get("workItem"), body.get("failures"),
            github_token=github_token,
        )
        return jsonify({"success": True, "report": report})
    except ValueError as error:
        return error_response("INVALID_BODY", str(error), 400)
    except Exception as error:
        normalized = classify_ai_error(selected_ai, error)
        return (
            jsonify(
                {
                    "success": False,
                    "error": {
                        "code": normalized["code"],
                        "message": normalized["message"],
                        "details": str(error) if is_development() else None,
                    },
                }
            ),
            normalized["httpStatus"],
        )


@scenario_routes.post("/api/estimates/suggest")
def estimates_suggest():
    """Sugestao de story points por IA para cards sem pontuacao (so le: nada e gravado no board)."""
    body = request.get_json(silent=True) or {}
    selected_ai = normalize_selected_ai(body.get("selectedAi"))

    github_token, auth_error = _resolve_github_token(selected_ai)
    if auth_error:
        return auth_error

    try:
        estimates = generation_service.suggest_story_points(
            selected_ai, _ai_settings_with_skills(body), body.get("cards"), body.get("reference"),
            github_token=github_token,
        )
        return jsonify({"success": True, "estimates": estimates})
    except ValueError as error:
        return error_response("INVALID_BODY", str(error), 400)
    except Exception as error:
        normalized = classify_ai_error(selected_ai, error)
        return (
            jsonify(
                {
                    "success": False,
                    "error": {
                        "code": normalized["code"],
                        "message": normalized["message"],
                        "details": str(error) if is_development() else None,
                    },
                }
            ),
            normalized["httpStatus"],
        )


@scenario_routes.post("/api/assistant/chat")
def assistant_chat():
    """Assistente de QA do runner: responde a ultima mensagem do QA com o contexto da execucao (JSON unico)."""
    body = request.get_json(silent=True) or {}
    selected_ai = normalize_selected_ai(body.get("selectedAi"))

    github_token, auth_error = _resolve_github_token(selected_ai)
    if auth_error:
        return auth_error

    try:
        reply = generation_service.assistant_reply(
            selected_ai, _ai_settings_with_skills(body), body.get("context"), body.get("messages"),
            github_token=github_token,
        )
        return jsonify({"success": True, "reply": reply})
    except ValueError as error:
        return error_response("INVALID_BODY", str(error), 400)
    except Exception as error:
        normalized = classify_ai_error(selected_ai, error)
        return (
            jsonify(
                {
                    "success": False,
                    "error": {
                        "code": normalized["code"],
                        "message": normalized["message"],
                        "details": str(error) if is_development() else None,
                    },
                }
            ),
            normalized["httpStatus"],
        )


def _deploy_route(call):
    """Padrao das rotas de validacao de deploy: autentica o provedor, chama o caso de uso e mapeia os erros."""
    body = request.get_json(silent=True) or {}
    selected_ai = normalize_selected_ai(body.get("selectedAi"))

    github_token, auth_error = _resolve_github_token(selected_ai)
    if auth_error:
        return auth_error

    try:
        return jsonify({"success": True, **call(selected_ai, _ai_settings_with_skills(body), body, github_token)})
    except ValueError as error:
        return error_response("INVALID_BODY", str(error), 400)
    except Exception as error:
        normalized = classify_ai_error(selected_ai, error)
        return (
            jsonify(
                {
                    "success": False,
                    "error": {
                        "code": normalized["code"],
                        "message": normalized["message"],
                        "details": str(error) if is_development() else None,
                    },
                }
            ),
            normalized["httpStatus"],
        )


@scenario_routes.post("/api/deploy/plan")
def deploy_plan():
    """Plano de validacao de deploy por IA (so gera o plano: nada e gravado no board)."""
    return _deploy_route(lambda ai, settings, body, token: {"plan": generation_service.plan_deploy_validation(
        ai, settings, body.get("environment"), body.get("cards"), body.get("notes"), github_token=token)})


@scenario_routes.post("/api/deploy/report")
def deploy_report():
    """Relatorio final e veredito da validacao de deploy."""
    return _deploy_route(lambda ai, settings, body, token: {"report": generation_service.report_deploy_validation(
        ai, settings, body.get("session"), body.get("qaVerdict"), github_token=token)})


@scenario_routes.post("/api/deploy/assistant")
def deploy_assistant():
    """Assistente de QA da validacao de deploy (resposta em texto, JSON unico)."""
    return _deploy_route(lambda ai, settings, body, token: {"reply": generation_service.deploy_assistant_reply(
        ai, settings, body.get("context"), body.get("messages"), github_token=token)})


@scenario_routes.post("/api/run/plan")
def run_plan_route():
    """Ordem produtiva dos CTs do runner, agrupados por modulo/tela (so sugere: nada e gravado no board)."""
    return _deploy_route(lambda ai, settings, body, token: {"plan": generation_service.plan_run_order(
        ai, settings, body.get("workItem"), body.get("cases"), body.get("notes"), github_token=token)})


@scenario_routes.get("/api/agent/capabilities")
def agent_capabilities():
    """O que o provedor escolhido suporta no agente de testes (captura de tela, skills nativas, modo do Copilot)."""
    selected_ai = normalize_selected_ai(request.args.get("selectedAi"))
    return jsonify({"success": True, **agent_service.capabilities(selected_ai)})


@scenario_routes.post("/api/agent/step")
def agent_step():
    """Agente de execucao de testes: devolve a proxima acao do passo atual (JSON unico, sem estado no backend)."""
    body = request.get_json(silent=True) or {}
    selected_ai = normalize_selected_ai(body.get("selectedAi"))

    github_token, auth_error = _resolve_github_token(selected_ai)
    if auth_error:
        return auth_error

    try:
        step = agent_service.agent_step(
            selected_ai, _agent_ai_settings(body), body.get("context"), body.get("observation"),
            body.get("history"), body.get("skills"), github_token=github_token, skill_index=body.get("skillIndex"),
        )
        return jsonify({"success": True, "step": step})
    except ValueError as error:
        return error_response("INVALID_BODY", str(error), 400)
    except Exception as error:
        normalized = classify_ai_error(selected_ai, error)
        return (
            jsonify(
                {
                    "success": False,
                    "error": {
                        "code": normalized["code"],
                        "message": normalized["message"],
                        "details": str(error) if is_development() else None,
                    },
                }
            ),
            normalized["httpStatus"],
        )


@scenario_routes.post("/api/scenarios/generate")
def scenarios_generate():
    body = request.get_json(silent=True) or {}
    selected_ai = normalize_selected_ai(body.get("selectedAi"))
    card_data = body.get("cardData")

    if not card_data or not isinstance(card_data, dict):
        return error_response("INVALID_BODY", "Body invalido. Envie cardData no payload.", 400)

    try:
        ai_settings = _ai_settings_with_skills(body)
    except ValueError as error:
        return error_response("INVALID_BODY", str(error), 400)

    images, dropped_images = prepare_images(body.get("images"))
    if dropped_images:
        log("geracao", "imagens descartadas (formato invalido ou grandes demais)", descartadas=dropped_images)

    github_token, auth_error = _resolve_github_token(selected_ai)
    if auth_error:
        return auth_error

    return _ndjson_response(
        progress_id=progress_store.normalize_progress_id(body.get("progressId")),
        events=generation_service.stream_generation(
            selected_ai,
            ai_settings,
            card_data,
            body.get("userFocus"),
            body.get("technicalDetail"),
            body.get("generationSettings"),
            github_token=github_token,
            images=images,
        )
    )


@scenario_routes.post("/api/scenarios/adapt")
def scenarios_adapt():
    body = request.get_json(silent=True) or {}
    selected_ai = normalize_selected_ai(body.get("selectedAi"))
    target_card_data = body.get("targetCardData")
    copied_scenarios = body.get("copiedScenarios") or []
    copy_context = body.get("copyContext") or {}

    if not target_card_data or not isinstance(target_card_data, dict):
        return error_response("INVALID_BODY", "Body invalido. Envie targetCardData no payload.", 400)

    try:
        ai_settings = _ai_settings_with_skills(body)
    except ValueError as error:
        return error_response("INVALID_BODY", str(error), 400)

    github_token, auth_error = _resolve_github_token(selected_ai)
    if auth_error:
        return auth_error

    return _ndjson_response(
        progress_id=progress_store.normalize_progress_id(body.get("progressId")),
        events=generation_service.stream_adaptation(
            selected_ai,
            ai_settings,
            target_card_data,
            {"id": copy_context.get("sourceWorkItemId"), "title": copy_context.get("sourceWorkItemTitle")},
            copied_scenarios,
            body.get("userFocus"),
            body.get("technicalDetail"),
            body.get("generationSettings"),
            github_token=github_token,
        )
    )
