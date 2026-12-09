"""Regras puras da sugestao de story points: saneamento dos cards recebidos e normalizacao da resposta da IA."""

SCALE = (1, 2, 3, 5, 8, 13, 21)
CONFIDENCES = ("high", "medium", "low")
MAX_CARDS = 8
MAX_REFERENCE = 12
MAX_TEXT = 4000
MAX_RISKS = 5


def _clip(value, limit):
    text = str(value if value is not None else "").strip()
    return text if len(text) <= limit else text[: limit - 3] + "..."


def prepare_cards(cards):
    """Valida e limita os cards a estimar. ValueError (mensagem ao usuario) se a entrada for invalida."""
    if not isinstance(cards, list) or not cards:
        raise ValueError("Envie ao menos um card em 'cards'.")
    if len(cards) > MAX_CARDS:
        raise ValueError(f"No maximo {MAX_CARDS} cards por requisicao.")

    prepared = []
    for card in cards:
        if not isinstance(card, dict) or card.get("id") in (None, ""):
            raise ValueError("Card invalido em 'cards'.")
        prepared.append({
            "id": card["id"],
            "title": _clip(card.get("title"), 300),
            "type": _clip(card.get("type"), 40),
            "tags": _clip(card.get("tags"), 200),
            "description": _clip(card.get("description"), MAX_TEXT) or "(vazio)",
            "acceptance_criteria": _clip(card.get("acceptance_criteria"), MAX_TEXT) or "(vazio)",
            "technical_detail": _clip(card.get("technical_detail"), MAX_TEXT),
            "existing_test_count": int(card.get("existing_test_count") or 0),
            "original_estimate": card.get("original_estimate"),
        })
    return prepared


def prepare_reference(reference):
    """Cards ja pontuados da sprint (calibragem). Lista invalida ou vazia vira []."""
    out = []
    for item in (reference if isinstance(reference, list) else [])[:MAX_REFERENCE]:
        if isinstance(item, dict) and item.get("story_points"):
            out.append({
                "id": item.get("id"),
                "title": _clip(item.get("title"), 200),
                "type": _clip(item.get("type"), 40),
                "story_points": item.get("story_points"),
                "existing_test_count": int(item.get("existing_test_count") or 0),
            })
    return out


def snap_to_scale(value):
    """Valor da escala mais proximo (empate vai para o maior, mais conservador). None se nao for numerico."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return min(SCALE, key=lambda s: (abs(s - number), -s))


def _non_negative(value, cap):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number < 0:
        return None
    number = min(number, cap)
    return int(number) if number == int(number) else round(number, 1)


def normalize_estimates(parsed, prepared_cards):
    """Resposta ja validada no schema -> lista no formato do cliente, so com ids que foram pedidos (sem duplicar)."""
    wanted = {str(c["id"]) for c in prepared_cards}
    seen = set()
    out = []
    for item in parsed.get("estimates") or []:
        card_id = str(item.get("id"))
        points = snap_to_scale(item.get("story_points"))
        if card_id not in wanted or card_id in seen or points is None:
            continue
        seen.add(card_id)
        confidence = str(item.get("confidence") or "").strip().lower()
        out.append({
            "id": item.get("id"),
            "storyPoints": points,
            "confidence": confidence if confidence in CONFIDENCES else "low",
            "estimatedTestCases": _non_negative(item.get("estimated_test_cases"), 200),
            "testEffortHours": _non_negative(item.get("test_effort_hours"), 500),
            "rationale": _clip(item.get("rationale"), 1200),
            "risks": [_clip(r, 300) for r in (item.get("risks") or []) if str(r).strip()][:MAX_RISKS],
        })
    return out
