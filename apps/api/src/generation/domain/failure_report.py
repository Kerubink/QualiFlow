"""Regras puras do relatorio de falha (bug/fix) gerado por IA: saneamento da entrada e normalizacao da saida."""

KINDS = ("bug", "fix")
SEVERITIES = ("critical", "high", "medium", "low")

MAX_FAILURES = 30
MAX_STEPS = 40
MAX_TEXT = 1500
MAX_BLOCK = 4000


def normalize_kind(value):
    kind = str(value or "").strip().lower()
    return kind if kind in KINDS else None


def _clip(value, limit):
    text = str(value if value is not None else "").strip()
    return text if len(text) <= limit else text[: limit - 3] + "..."


def prepare_failures(failures):
    """Valida e limita a lista de falhas vinda do cliente. ValueError (mensagem ao usuario) se for invalida."""
    if not isinstance(failures, list) or not failures:
        raise ValueError("Envie ao menos uma falha em 'failures'.")
    if len(failures) > MAX_FAILURES:
        raise ValueError(f"No maximo {MAX_FAILURES} casos reprovados por relatorio.")

    prepared = []
    for item in failures:
        if not isinstance(item, dict):
            raise ValueError("Falha invalida em 'failures'.")
        steps = []
        for step in (item.get("steps") or [])[:MAX_STEPS]:
            if not isinstance(step, dict):
                continue
            steps.append({
                "order": step.get("order"),
                "action": _clip(step.get("action"), MAX_TEXT),
                "expected": _clip(step.get("expected"), MAX_TEXT) or "(nao informado)",
                "outcome": _clip(step.get("outcome"), 40) or "None",
            })
        prepared.append({
            "test_case_id": _clip(item.get("testCaseId"), 40),
            "title": _clip(item.get("title"), 300),
            "steps": steps,
            "failed_step_order": item.get("failedStepOrder") if item.get("failedStepOrder") is not None else "?",
            "actual": _clip(item.get("actual"), MAX_TEXT) or "(nao informado)",
            "environment": _clip(item.get("environment"), MAX_BLOCK),
            "console": _clip(item.get("console"), MAX_BLOCK),
        })
    return prepared


def prepare_work_item(work_item):
    work_item = work_item if isinstance(work_item, dict) else {}
    return {
        "id": _clip(work_item.get("id"), 40),
        "title": _clip(work_item.get("title"), 300),
        "description": _clip(work_item.get("description"), MAX_BLOCK),
        "acceptance_criteria": _clip(work_item.get("acceptanceCriteria"), MAX_BLOCK),
    }


def normalize_report(parsed):
    """Converte a resposta (ja validada no schema) no payload devolvido ao cliente."""
    severity = str(parsed.get("severity") or "").strip().lower()
    steps = [str(s).strip() for s in (parsed.get("repro_steps") or []) if str(s).strip()]
    return {
        "title": _clip(parsed.get("title"), 120),
        "severity": severity if severity in SEVERITIES else "medium",
        "foundBehavior": _clip(parsed.get("found_behavior"), MAX_BLOCK),
        "expectedBehavior": _clip(parsed.get("expected_behavior"), MAX_BLOCK),
        "technicalDetails": _clip(parsed.get("technical_details"), MAX_BLOCK),
        "reproSteps": steps[:MAX_STEPS],
    }
