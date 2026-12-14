"""Regras puras da validacao de deploy: saneamento da entrada, normalizacao do plano da IA e veredito sugerido.

O veredito sugerido e deterministico (nao depende da IA): a IA so redige o relatorio em cima dele e nunca pode ser
mais branda do que as regras abaixo.
"""

ENVIRONMENTS = ("dev", "hml", "prd")
CATEGORIES = ("smoke", "funcional", "regressao", "negativo", "visual", "compatibilidade", "desempenho", "seguranca",
              "dados", "configuracao")
PRIORITIES = ("critical", "high", "medium", "low")
STATUSES = ("pending", "passed", "failed", "blocked", "skipped")
VERDICTS = ("approved", "approved_with_caveats", "rejected", "inconclusive")

MAX_CARDS = 25
MAX_CHECKS = 60
MAX_STEPS = 8
MAX_TEXT = 3000
MAX_NOTE = 1500
MAX_MESSAGES = 14
MAX_MESSAGE_CHARS = 2000


def _clip(value, limit):
    text = str(value if value is not None else "").strip()
    return text if len(text) <= limit else text[: limit - 3] + "..."


def normalize_environment(value):
    env = str(value or "").strip().lower()
    if env not in ENVIRONMENTS:
        raise ValueError("Ambiente invalido: use dev, hml ou prd.")
    return env


def prepare_cards(cards):
    """Cards da validacao (com ou sem id do board). ValueError (mensagem ao usuario) se a entrada for invalida."""
    if not isinstance(cards, list) or not cards:
        raise ValueError("Envie ao menos um card em 'cards'.")
    if len(cards) > MAX_CARDS:
        raise ValueError(f"No maximo {MAX_CARDS} cards por validacao.")
    prepared = []
    for index, card in enumerate(cards, start=1):
        if not isinstance(card, dict) or not str(card.get("title") or card.get("description") or "").strip():
            raise ValueError("Card invalido em 'cards': informe ao menos o titulo.")
        prepared.append({
            "ref": _clip(card.get("ref") or card.get("id") or f"T{index}", 40),
            "title": _clip(card.get("title"), 300) or "(sem titulo)",
            "type": _clip(card.get("type"), 40),
            "area": _clip(card.get("area"), 60),
            "description": _clip(card.get("description"), MAX_TEXT) or "(vazio)",
            "acceptance_criteria": _clip(card.get("acceptance_criteria"), MAX_TEXT) or "(vazio)",
        })
    return prepared


def _steps(raw):
    return [s for s in (_clip(x, 400) for x in (raw if isinstance(raw, list) else [])[:MAX_STEPS]) if s]


def _enum(value, allowed, default):
    value = str(value or "").strip().lower()
    return value if value in allowed else default


def normalize_plan(parsed, cards):
    """Plano devolvido ao cliente: checks com id estavel, enums validos e card_id so de cards enviados (ou 'geral')."""
    refs = {str(c["ref"]) for c in cards}
    checks = []
    for item in (parsed.get("checks") or [])[:MAX_CHECKS]:
        title = _clip(item.get("title"), 300)
        expected = _clip(item.get("expected"), 600)
        if not title or not expected:
            continue
        card_ref = str(item.get("card_id") if item.get("card_id") is not None else "geral").strip()
        checks.append({
            "id": f"c{len(checks) + 1}",
            "cardRef": card_ref if card_ref in refs else "geral",
            "title": title,
            "category": _enum(item.get("category"), CATEGORIES, "funcional"),
            "priority": _enum(item.get("priority"), PRIORITIES, "medium"),
            "steps": _steps(item.get("steps")),
            "expected": expected,
        })
    if not checks:
        raise ValueError("A IA nao devolveu nenhuma verificacao valida. Tente novamente.")
    return {
        "summary": _clip(parsed.get("summary"), 800),
        "preconditions": [s for s in (_clip(x, 300) for x in (parsed.get("preconditions") or [])[:8]) if s],
        "risks": [s for s in (_clip(x, 300) for x in (parsed.get("risks") or [])[:8]) if s],
        "checks": checks,
    }


def prepare_session(session):
    """Estado da validacao enviado pelo cliente (plano + resultados + bugs), limitado e com todos os campos."""
    session = session if isinstance(session, dict) else {}
    checks = []
    for item in (session.get("checks") if isinstance(session.get("checks"), list) else [])[:MAX_CHECKS]:
        if not isinstance(item, dict):
            continue
        checks.append({
            "id": _clip(item.get("id"), 20),
            "card_ref": _clip(item.get("cardRef"), 40) or "geral",
            "title": _clip(item.get("title"), 300),
            "category": _enum(item.get("category"), CATEGORIES, "funcional"),
            "priority": _enum(item.get("priority"), PRIORITIES, "medium"),
            "expected": _clip(item.get("expected"), 600),
            "status": _enum(item.get("status"), STATUSES, "pending"),
            "notes": _clip(item.get("notes"), MAX_NOTE),
            "evidence_count": int(item.get("evidenceCount") or 0),
            "bug_ids": [_clip(b, 20) for b in (item.get("bugIds") or [])[:10]],
        })
    cards = []
    for card in (session.get("cards") if isinstance(session.get("cards"), list) else [])[:MAX_CARDS]:
        if isinstance(card, dict):
            cards.append({"ref": _clip(card.get("ref"), 40), "title": _clip(card.get("title"), 300),
                          "acceptance_criteria": _clip(card.get("acceptance_criteria"), 1200)})
    env = str(session.get("environment") or "").strip().lower()
    return {
        "environment": env if env in ENVIRONMENTS else "hml",
        "url": _clip(session.get("url"), 300),
        "version": _clip(session.get("version"), 80),
        "cards": cards,
        "checks": checks,
        "general_notes": _clip(session.get("generalNotes"), 3000),
        "console": _clip(session.get("console"), 2000),
    }


def summarize(checks):
    counts = {s: 0 for s in STATUSES}
    for c in checks:
        counts[c["status"]] += 1
    counts["total"] = len(checks)
    counts["executed"] = counts["passed"] + counts["failed"] + counts["blocked"]
    return counts


def suggest_verdict(checks):
    """Veredito sugerido por regra: (verdict, [motivos]).

    - nada executado -> inconclusive;
    - falha ou bloqueio em item critico/alto -> rejected;
    - qualquer outra falha, bloqueio ou item nao executado -> approved_with_caveats;
    - tudo executado e aprovado (itens "skipped" contam como nao aplicaveis) -> approved.
    """
    counts = summarize(checks)
    if counts["executed"] == 0:
        return "inconclusive", ["Nenhuma verificacao foi executada."]
    reasons = []
    blocking = [c for c in checks if c["status"] in ("failed", "blocked") and c["priority"] in ("critical", "high")]
    if blocking:
        reasons.append(f"{len(blocking)} verificacao(oes) de prioridade critica/alta com falha ou bloqueio.")
        return "rejected", reasons
    if counts["failed"]:
        reasons.append(f"{counts['failed']} verificacao(oes) reprovada(s) de prioridade media/baixa.")
    if counts["blocked"]:
        reasons.append(f"{counts['blocked']} verificacao(oes) bloqueada(s).")
    if counts["pending"]:
        reasons.append(f"{counts['pending']} verificacao(oes) nao executada(s).")
    return ("approved_with_caveats" if reasons else "approved"), reasons or ["Todas as verificacoes aprovadas."]


_RANK = {"approved": 0, "approved_with_caveats": 1, "inconclusive": 2, "rejected": 3}


def normalize_report(parsed, checks):
    """Relatorio final: o veredito da IA nunca e mais brando que o sugerido pelas regras."""
    suggested, reasons = suggest_verdict(checks)
    verdict = _enum(parsed.get("verdict"), VERDICTS, suggested)
    if _RANK[verdict] < _RANK[suggested]:
        verdict = suggested
    return {
        "verdict": verdict,
        "suggestedVerdict": suggested,
        "verdictReasons": reasons,
        "executiveSummary": _clip(parsed.get("executive_summary"), 1500),
        "findings": [s for s in (_clip(x, 500) for x in (parsed.get("findings") or [])[:15]) if s],
        "risks": [s for s in (_clip(x, 500) for x in (parsed.get("risks") or [])[:10]) if s],
        "recommendations": [s for s in (_clip(x, 500) for x in (parsed.get("recommendations") or [])[:10]) if s],
        "rollbackAdvice": _clip(parsed.get("rollback_advice"), 600),
    }


def prepare_messages(messages):
    """Historico do chat da validacao: ValueError se invalido; a ultima mensagem e do QA."""
    if not isinstance(messages, list) or not messages:
        raise ValueError("Envie ao menos uma mensagem em 'messages'.")
    prepared = []
    for item in messages:
        if not isinstance(item, dict):
            raise ValueError("Mensagem invalida em 'messages'.")
        role = str(item.get("role") or "").strip().lower()
        text = _clip(item.get("text"), MAX_MESSAGE_CHARS)
        if role not in ("user", "assistant"):
            raise ValueError("Cada mensagem precisa ter role 'user' ou 'assistant'.")
        if text:
            prepared.append({"role": role, "text": text})
    if not prepared or prepared[-1]["role"] != "user":
        raise ValueError("A ultima mensagem precisa ser do QA (role 'user') e nao pode estar vazia.")
    return prepared[-MAX_MESSAGES:]


def prepare_chat_context(context):
    """Contexto do chat: sessao (resumida) + item em foco."""
    context = context if isinstance(context, dict) else {}
    session = prepare_session(context.get("session"))
    focus_id = _clip(context.get("focusCheckId"), 20)
    focus = next((c for c in session["checks"] if c["id"] == focus_id), None)
    return {"session": session, "focus": focus, "counts": summarize(session["checks"])}
