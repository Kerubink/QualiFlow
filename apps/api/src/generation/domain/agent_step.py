"""Regras puras do agente de execucao de testes: saneamento do que a extensao envia (observacao da pagina, historico,
skills do QA) e normalizacao da acao devolvida pelo modelo. Sem I/O."""
import re

from .assistant_chat import prepare_context
from .failure_report import MAX_BLOCK, MAX_TEXT, _clip

MAX_ELEMENTS = 150
MAX_HISTORY = 12
MAX_ALERTS = 10
MAX_HEADINGS = 8
MAX_TRAIL = 8
AREAS = ("dialogo", "menu", "cabecalho", "conteudo")
MAX_HUMAN_NOTES = 8000
MAX_SCREENSHOT_B64 = 1_500_000

MAX_SKILLS = 10
MAX_SKILL_DESCRIPTION = 300
MAX_SKILL_CONTENT = 200_000
MAX_SKILLS_TOTAL = 300_000
SKILL_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,40}$")

ACTIONS = (
    "click", "type", "select", "check", "press", "scroll", "wait", "navigate", "fill_form", "load_skill", "ask_human", "verdict", "done",
)
MAX_SKILL_INDEX = 40
MAX_PLAN_STRATEGY = 4
ELEMENT_ACTIONS = ("click", "type", "select", "check")
VERDICTS = ("passed", "failed", "blocked")
RISKS = ("none", "destructive", "sensitive")
DIRECTIONS = ("down", "up", "top", "bottom")
MAX_WAIT_MS = 5000
MAX_FORM_FIELDS = 40
FIELD_ACTIONS = ("type", "select", "check")
DEFAULT_WAIT_MS = 1000

_DATA_URL_RE = re.compile(r"^data:(image/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$")
_HISTORY_ACTION_KEYS = ("action", "target", "text", "value", "key", "direction", "ms", "url")
_HISTORY_RESULT_MAX = 1200


def _to_int(value):
    if isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _prepare_element(item):
    if not isinstance(item, dict):
        return None
    element_id = _to_int(item.get("id"))
    if element_id is None:
        return None
    secret = bool(item.get("secret")) or str(item.get("type") or "").strip().lower() == "password"
    checked = item.get("checked")
    return {
        "id": element_id,
        "tag": _clip(item.get("tag"), 20),
        "role": _clip(item.get("role"), 30),
        "type": _clip(item.get("type"), 20),
        "name": _clip(item.get("name"), 200),
        # Campo sensivel nunca leva o valor ao modelo.
        "value": "" if secret else _clip(item.get("value"), 200),
        "checked": checked if isinstance(checked, bool) else None,
        "disabled": bool(item.get("disabled")),
        "required": bool(item.get("required")),
        "secret": secret,
        "area": item.get("area") if item.get("area") in AREAS else "",
        "expanded": item.get("expanded") if isinstance(item.get("expanded"), bool) else None,
        "current": bool(item.get("current")),
        "href": _clip(item.get("href"), 200),
    }


def _valid_screenshot(value):
    text = str(value or "").strip()
    match = _DATA_URL_RE.match(text)
    if not match or len(match.group(2)) > MAX_SCREENSHOT_B64:
        return None
    return text


def _prepare_trail(trail):
    """Paginas visitadas antes da atual (mais antiga primeiro): ajuda o agente a nao se perder ao navegar."""
    out = []
    for page in (trail if isinstance(trail, list) else [])[-MAX_TRAIL:]:
        if isinstance(page, dict) and str(page.get("url") or "").strip():
            out.append({"url": _clip(page.get("url"), 300), "title": _clip(page.get("title"), 120)})
    return out


def prepare_observation(observation):
    """Observacao da pagina limitada e saneada. ValueError (mensagem ao usuario) se nao for um objeto."""
    if not isinstance(observation, dict):
        raise ValueError("Envie a observacao da pagina em 'observation'.")
    scroll = observation.get("scroll") if isinstance(observation.get("scroll"), dict) else {}
    elements = [e for e in (_prepare_element(i) for i in (observation.get("elements") or [])[:MAX_ELEMENTS]) if e]
    return {
        "url": _clip(observation.get("url"), 500),
        "title": _clip(observation.get("title"), 300),
        "text": _clip(observation.get("text"), MAX_BLOCK),
        "alerts": [_clip(a, 300) for a in (observation.get("alerts") or [])[:MAX_ALERTS] if str(a or "").strip()],
        "dialog": _clip(observation.get("dialog"), 120),
        "headings": [_clip(h, 100) for h in (observation.get("headings") or [])[:MAX_HEADINGS] if str(h or "").strip()],
        "trail": _prepare_trail(observation.get("trail")),
        "scroll": {"y": _to_int(scroll.get("y")) or 0, "max": _to_int(scroll.get("max")) or 0},
        "elements": elements,
        "screenshot": _valid_screenshot(observation.get("screenshot")),
    }


def extract_image(prepared_observation):
    """{"mimeType", "data"} (base64 puro) da captura de tela ja validada, ou None."""
    match = _DATA_URL_RE.match(prepared_observation.get("screenshot") or "")
    return {"mimeType": match.group(1), "data": match.group(2)} if match else None


def prepare_history(history):
    """Ultimas acoes executadas e seus resultados (o backend nao guarda estado: a extensao reenvia)."""
    prepared = []
    for item in (history or [])[-MAX_HISTORY:]:
        if not isinstance(item, dict) or not isinstance(item.get("action"), dict):
            continue
        action = {k: item["action"].get(k) for k in _HISTORY_ACTION_KEYS if item["action"].get(k) is not None}
        for key in ("text", "value", "key", "direction", "url"):
            if key in action:
                action[key] = _clip(action[key], 200)
        prepared.append({"action": action, "result": _clip(item.get("result"), _HISTORY_RESULT_MAX) or "(sem resultado)"})
    return prepared


def _prepare_run_plan(plan):
    """Plano da bateria para o CT atual (grupo/tela, rota, CTs vizinhos). Vazio (None) se nao houver plano."""
    if not isinstance(plan, dict) or not str(plan.get("group") or "").strip():
        return None
    risk = plan.get("risk") if plan.get("risk") in RISKS else "none"
    return {
        "group": _clip(plan.get("group"), 60),
        "route": _clip(plan.get("route"), 200),
        "reason": _clip(plan.get("reason"), 240),
        "risk": risk,
        "reset_state": bool(plan.get("resetState")),
        "previous_group": _clip(plan.get("previousGroup"), 60),
        "next_group": _clip(plan.get("nextGroup"), 60),
        "position_in_group": _clip(plan.get("positionInGroup"), 20),
        "strategy": [s for s in (_clip(i, 200) for i in (plan.get("strategy") or [])[:MAX_PLAN_STRATEGY]) if s],
    }


def prepare_agent_context(context):
    """Contexto do runner (card, CT, progresso, plano da bateria) mais as orientacoes que o QA passou ao agente."""
    context = context if isinstance(context, dict) else {}
    base = prepare_context(context)
    return {
        "work_item": base["work_item"],
        "test_case": base["test_case"],
        "run": base["run"],
        "human_notes": _clip(context.get("humanNotes"), MAX_HUMAN_NOTES),
        "run_plan": _prepare_run_plan(context.get("plan")),
    }


def prepare_skill_index(index):
    """Indice das skills ativas que NAO foram enviadas por inteiro (nome + quando usar): o agente pode pedir uma pelo nome."""
    out, seen = [], set()
    for item in (index if isinstance(index, list) else [])[:MAX_SKILL_INDEX]:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        description = " ".join(str(item.get("description") or "").split())[:MAX_SKILL_DESCRIPTION]
        if SKILL_NAME_RE.match(name) and name not in seen and description:
            seen.add(name)
            out.append({"name": name, "description": description})
    return out


def prepare_skills(skills):
    """Skills do QA (nome, descricao, conteudo). ValueError com mensagem clara se alguma for malformada."""
    if skills is None:
        return []
    if not isinstance(skills, list):
        raise ValueError("'skills' deve ser uma lista.")
    if len(skills) > MAX_SKILLS:
        raise ValueError(f"No maximo {MAX_SKILLS} skills por requisicao.")

    prepared, seen, total = [], set(), 0
    for item in skills:
        if not isinstance(item, dict):
            raise ValueError("Skill invalida em 'skills'.")
        name = str(item.get("name") or "").strip()
        description = " ".join(str(item.get("description") or "").split())
        content = str(item.get("content") or "").strip()
        if not SKILL_NAME_RE.match(name):
            raise ValueError(f"Nome de skill invalido '{name[:40]}': use letras minusculas, numeros e hifen (2 a 41).")
        if name in seen:
            raise ValueError(f"Skill repetida: '{name}'.")
        if not description or len(description) > MAX_SKILL_DESCRIPTION:
            raise ValueError(f"A descricao da skill '{name}' e obrigatoria e tem no maximo {MAX_SKILL_DESCRIPTION} caracteres.")
        if not content or len(content) > MAX_SKILL_CONTENT:
            raise ValueError(f"O conteudo da skill '{name}' e obrigatorio e tem no maximo {MAX_SKILL_CONTENT} caracteres.")
        total += len(content)
        if total > MAX_SKILLS_TOTAL:
            raise ValueError(f"As skills somam mais de {MAX_SKILLS_TOTAL} caracteres de conteudo.")
        seen.add(name)
        prepared.append({"name": name, "description": description, "content": content})
    return prepared


def _ask_human(thought, question, risk="none"):
    return _step(thought, "ask_human", question=question, risk=risk)


def _step(thought, action, **fields):
    step = {
        "thought": _clip(thought, 500),
        "action": action,
        "target": None,
        "text": None,
        "value": None,
        "key": None,
        "direction": None,
        "ms": None,
        "url": None,
        "fields": None,
        "question": None,
        "verdict": None,
        "evidence": None,
        "risk": "none",
    }
    step.update(fields)
    return step


def _opt_text(value, limit):
    text = str(value if value is not None else "").strip()
    return _clip(text, limit) if text else None


def _normalize_fields(raw_fields, by_id):
    """Campos do preenchimento em lote: descarta os que apontam para elemento inexistente, desabilitado ou secreto."""
    fields = []
    for item in (raw_fields or [])[:MAX_FORM_FIELDS] if isinstance(raw_fields, list) else []:
        if not isinstance(item, dict):
            continue
        element = by_id.get(_to_int(item.get("target")))
        if element is None or element["disabled"] or element["secret"]:
            continue
        kind = item.get("action") if item.get("action") in FIELD_ACTIONS else "type"
        if kind == "type":
            fields.append({"target": element["id"], "action": "type", "text": _clip(item.get("text") or "", 1000)})
        elif kind == "select":
            value = _opt_text(item.get("value"), 200)
            if value:
                fields.append({"target": element["id"], "action": "select", "value": value})
        else:
            fields.append({
                "target": element["id"], "action": "check",
                "value": "false" if str(item.get("value")).lower() == "false" else "true",
            })
    return fields


def normalize_step(parsed, elements, skill_names=()):
    """Converte a resposta (ja validada no schema) na acao devolvida a extensao.

    Resposta inutilizavel (alvo inexistente, campo obrigatorio ausente, digitar em campo sensivel) NAO derruba o
    passo: vira `ask_human`, para o QA ajudar em vez de a execucao quebrar.
    """
    by_id = {e["id"]: e for e in elements}
    thought = _opt_text(parsed.get("thought"), 500) or ""
    action = parsed.get("action")
    risk = parsed.get("risk") if parsed.get("risk") in RISKS else "none"

    if action in ELEMENT_ACTIONS:
        target = _to_int(parsed.get("target"))
        element = by_id.get(target)
        if element is None:
            return _ask_human(
                thought,
                f"A IA indicou um elemento que nao existe na tela (id {parsed.get('target')}). "
                "Faca a acao manualmente ou diga o que ela deve fazer.",
            )
        if action == "type":
            if element["secret"]:
                return _ask_human(thought, f"O campo '{element['name'] or 'senha'}' e sensivel. Preencha voce mesmo.", "sensitive")
            return _step(thought, "type", target=target, text=_clip(parsed.get("text") or "", 1000), risk=risk)
        if action == "select":
            value = _opt_text(parsed.get("value"), 200)
            if not value:
                return _ask_human(thought, "A IA nao disse qual opcao selecionar. Escolha voce ou informe o valor.")
            return _step(thought, "select", target=target, value=value, risk=risk)
        if action == "check":
            return _step(thought, "check", target=target, value="false" if str(parsed.get("value")).lower() == "false" else "true", risk=risk)
        return _step(thought, "click", target=target, risk=risk)

    if action == "fill_form":
        fields = _normalize_fields(parsed.get("fields"), by_id)
        if not fields:
            return _ask_human(
                thought,
                "A IA tentou preencher o formulario, mas nenhum campo valido foi indicado "
                "(inexistente, desabilitado ou sensivel). Preencha voce ou diga o que ela deve fazer.",
            )
        return _step(thought, "fill_form", fields=fields, risk=risk)

    if action == "press":
        key = _opt_text(parsed.get("key"), 30)
        return _step(thought, "press", key=key, risk=risk) if key else _ask_human(thought, "A IA nao disse qual tecla pressionar.")

    if action == "scroll":
        direction = parsed.get("direction") if parsed.get("direction") in DIRECTIONS else "down"
        return _step(thought, "scroll", direction=direction)

    if action == "wait":
        ms = _to_int(parsed.get("ms"))
        ms = DEFAULT_WAIT_MS if ms is None else max(0, min(ms, MAX_WAIT_MS))
        return _step(thought, "wait", ms=ms)

    if action == "navigate":
        url = _opt_text(parsed.get("url"), 500)
        return _step(thought, "navigate", url=url, risk=risk) if url else _ask_human(thought, "A IA nao disse para qual endereco navegar.")

    if action == "load_skill":
        name = _opt_text(parsed.get("value"), 60)
        if name in skill_names:
            return _step(thought, "load_skill", value=name)
        return _ask_human(thought, "A IA pediu uma skill que nao existe na biblioteca. Diga como ela deve prosseguir.")

    if action == "ask_human":
        question = _opt_text(parsed.get("question"), MAX_TEXT) or "Preciso de ajuda para continuar este passo."
        return _ask_human(thought, question, risk)

    if action == "verdict":
        verdict = parsed.get("verdict")
        if verdict not in VERDICTS:
            return _ask_human(thought, "A IA nao conseguiu concluir o veredito deste passo. Confira a tela e decida.")
        return _step(thought, "verdict", verdict=verdict, evidence=_opt_text(parsed.get("evidence"), MAX_TEXT))

    return _step(thought, "done")
