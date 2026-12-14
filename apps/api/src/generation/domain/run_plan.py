"""Plano de execucao do runner: ordem produtiva dos casos de teste (CTs) de um card, agrupados por modulo/tela.

Regras puras (sem I/O). A IA sugere a ordem; aqui o resultado e saneado para que TODO CT escolhido apareca exatamente
uma vez (a IA nunca pode derrubar ou duplicar um CT) e para que os grupos fiquem contiguos.
"""
from .failure_report import _clip

MAX_CASES = 60
MAX_STEPS = 8
MAX_GROUP = 60
DEFAULT_GROUP = "Outros"


def _text(value, limit):
    return _clip(" ".join(str(value if value is not None else "").split()), limit)


def prepare_cases(cases):
    """CTs saneados para o prompt. ValueError (mensagem ao usuario) se a lista for invalida."""
    if not isinstance(cases, list) or not cases:
        raise ValueError("Envie os casos de teste em 'cases'.")
    if len(cases) > MAX_CASES:
        raise ValueError(f"No maximo {MAX_CASES} casos de teste por plano.")
    prepared, seen = [], set()
    for item in cases:
        if not isinstance(item, dict):
            raise ValueError("Caso de teste invalido em 'cases'.")
        case_id = _text(item.get("id"), 40)
        if not case_id or case_id in seen:
            raise ValueError("Cada caso de teste precisa de um 'id' unico.")
        seen.add(case_id)
        steps = []
        for step in (item.get("steps") if isinstance(item.get("steps"), list) else [])[:MAX_STEPS]:
            if isinstance(step, dict) and _text(step.get("action"), 1):
                steps.append({"action": _text(step.get("action"), 200), "expected": _text(step.get("expected"), 160)})
        prepared.append({"id": case_id, "title": _text(item.get("title"), 200) or f"CT {case_id}", "steps": steps})
    return prepared


def prepare_work_item(work_item):
    work_item = work_item if isinstance(work_item, dict) else {}
    return {
        "id": _text(work_item.get("id"), 40),
        "title": _text(work_item.get("title"), 200),
        "description": _text(work_item.get("description"), 1200),
        "acceptance_criteria": _text(work_item.get("acceptanceCriteria"), 1200),
    }


def normalize_plan(parsed, cases):
    """Plano final: ordem completa (todo CT uma vez), grupos contiguos e campos limpos."""
    by_id = {c["id"]: c for c in cases}
    entries, used = [], set()
    for item in parsed.get("order") or []:
        if not isinstance(item, dict):
            continue
        case_id = _text(item.get("id"), 40)
        if case_id not in by_id or case_id in used:
            continue
        used.add(case_id)
        risk = item.get("risk") if item.get("risk") in ("none", "destructive", "sensitive") else "none"
        entries.append({
            "id": case_id,
            "group": _text(item.get("group"), MAX_GROUP) or DEFAULT_GROUP,
            "route": _text(item.get("route"), 200) or None,
            "reason": _text(item.get("reason"), 240),
            "risk": risk,
            "resetState": bool(item.get("reset_state")),
        })
    for case in cases:  # CT que a IA esqueceu entra no fim, na ordem original
        if case["id"] not in used:
            entries.append({"id": case["id"], "group": DEFAULT_GROUP, "route": None, "reason": "", "risk": "none", "resetState": False})

    entries = _keep_groups_together(entries)
    groups = []
    for entry in entries:
        if groups and groups[-1]["name"] == entry["group"]:
            groups[-1]["ids"].append(entry["id"])
        else:
            groups.append({"name": entry["group"], "ids": [entry["id"]]})
    return {
        "summary": _text(parsed.get("summary"), 400),
        "strategy": [s for s in (_text(i, 200) for i in (parsed.get("strategy") or [])[:6]) if s],
        "order": entries,
        "groups": groups,
    }


def _keep_groups_together(entries):
    """Reune CTs do mesmo grupo (mantendo a ordem em que cada grupo apareceu e a ordem dos CTs dentro dele)."""
    first_seen, buckets = [], {}
    for entry in entries:
        key = entry["group"].casefold()
        if key not in buckets:
            buckets[key] = []
            first_seen.append(key)
        buckets[key].append({**entry, "group": buckets[key][0]["group"] if buckets[key] else entry["group"]})
    return [entry for key in first_seen for entry in buckets[key]]
