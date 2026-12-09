"""Regras puras do assistente de QA do runner: saneamento do contexto e do historico vindos do cliente."""

from .failure_report import MAX_BLOCK, MAX_STEPS, MAX_TEXT, _clip, prepare_work_item

ROLES = ("user", "assistant")
MAX_MESSAGES = 14
MAX_MESSAGE_CHARS = 2000


def prepare_messages(messages):
    """Valida o historico do chat e mantem so as ultimas mensagens. ValueError (mensagem ao usuario) se invalido.

    A ultima mensagem precisa ser do QA (role "user"): e a pergunta a responder.
    """
    if not isinstance(messages, list) or not messages:
        raise ValueError("Envie ao menos uma mensagem em 'messages'.")

    prepared = []
    for item in messages:
        if not isinstance(item, dict):
            raise ValueError("Mensagem invalida em 'messages'.")
        role = str(item.get("role") or "").strip().lower()
        text = _clip(item.get("text"), MAX_MESSAGE_CHARS)
        if role not in ROLES:
            raise ValueError("Cada mensagem precisa ter role 'user' ou 'assistant'.")
        if text:
            prepared.append({"role": role, "text": text})

    if not prepared or prepared[-1]["role"] != "user":
        raise ValueError("A ultima mensagem precisa ser do QA (role 'user') e nao pode estar vazia.")
    return prepared[-MAX_MESSAGES:]


def _prepare_steps(steps):
    prepared = []
    for step in (steps or [])[:MAX_STEPS]:
        if not isinstance(step, dict):
            continue
        prepared.append({
            "order": step.get("order"),
            "action": _clip(step.get("action"), MAX_TEXT),
            "expected": _clip(step.get("expected"), MAX_TEXT) or "(nao informado)",
            "outcome": _clip(step.get("outcome"), 40) or "None",
            "comment": _clip(step.get("comment"), MAX_TEXT),
        })
    return prepared


def prepare_context(context):
    """Contexto da execucao (card, caso de teste atual, ambiente, console) limitado e com todos os campos presentes."""
    context = context if isinstance(context, dict) else {}
    test_case = context.get("testCase") if isinstance(context.get("testCase"), dict) else {}
    run = context.get("run") if isinstance(context.get("run"), dict) else {}
    current_step = test_case.get("currentStepOrder")
    return {
        "work_item": prepare_work_item(context.get("workItem")),
        "test_case": {
            "id": _clip(test_case.get("id"), 40),
            "title": _clip(test_case.get("title"), 300),
            "steps": _prepare_steps(test_case.get("steps")),
            "current_step_order": current_step if current_step is not None else "?",
        },
        "run": {
            "position": _clip(run.get("position"), 40),
            "passed": _clip(run.get("passed"), 10) or "0",
            "failed": _clip(run.get("failed"), 10) or "0",
        },
        "environment": _clip(context.get("environment"), MAX_BLOCK),
        "console": _clip(context.get("console"), MAX_BLOCK),
        "notes": _clip(context.get("notes"), MAX_BLOCK),
    }
