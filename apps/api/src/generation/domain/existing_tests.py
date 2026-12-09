"""CTs que o card ja tem: resumo para o prompt e decisao (cobrir / atualizar / criar) de cada item do plano. Puro (sem I/O)."""
import html
import re

from .failure_report import _clip

MAX_EXISTING = 60
MAX_STEPS = 12
DECISIONS = ("new", "update", "covered")

_STRING_RE = re.compile(r"<parameterizedString[^>]*>([\s\S]*?)</parameterizedString>", re.IGNORECASE)
_STEP_RE = re.compile(r"<step\b[^>]*>([\s\S]*?)</step>", re.IGNORECASE)
_EVIDENCE_RE = re.compile(r"^\s*(?:📸\s*)?\[\s*EVID[ÊE]NCIA\s+OBRIGAT[ÓO]RIA\s*\]\s*", re.IGNORECASE)


def _plain(text):
    return html.unescape(re.sub(r"<[^>]+>", " ", str(text or ""))).strip()


def _steps_from_xml(xml):
    steps = []
    for match in _STEP_RE.finditer(str(xml or "")):
        strings = [_plain(s) for s in _STRING_RE.findall(match.group(1))]
        action = _EVIDENCE_RE.sub("", strings[0] if strings else "", count=1).strip()
        if action:
            steps.append({"action": _clip(action, 220), "expected": _clip(strings[1] if len(strings) > 1 else "", 220)})
        if len(steps) >= MAX_STEPS:
            break
    return steps


def digest_existing_tests(existing_tests):
    """Resumo compacto (id, titulo, gherkin, passos) dos CTs existentes do card, sem o XML cru."""
    digest = []
    for test in (existing_tests or [])[:MAX_EXISTING] if isinstance(existing_tests, list) else []:
        if not isinstance(test, dict):
            continue
        try:
            test_id = int(test.get("id"))
        except (TypeError, ValueError):
            continue
        digest.append({
            "id": test_id,
            "title": _clip(_plain(test.get("title")), 200),
            "gherkin": _clip(_plain(test.get("description")), 600),
            "steps": _steps_from_xml(test.get("xmlStepsRaw")),
        })
    return digest


def apply_reuse_decisions(test_plan, digest):
    """Separa o plano em (a gerar, ja cobertos, mapa plano->id existente).

    Decisao invalida ou que aponta para um CT que nao existe vira 'new': na duvida, o QA recebe o caso e decide.
    - covered: um CT existente ja cobre o item -> nao gera nada, so informa qual CT cobre e por que.
    - update: o CT existente cobre o fluxo mas precisa dos dados/passos novos -> gera a versao atualizada ligada ao ID.
    """
    by_id = {t["id"]: t for t in digest}
    to_generate, reused, update_map = [], [], {}
    for item in test_plan:
        if not isinstance(item, dict):
            continue
        decision = item.get("decision") if item.get("decision") in DECISIONS else "new"
        try:
            existing_id = int(item.get("existing_test_id"))
        except (TypeError, ValueError):
            existing_id = None
        existing = by_id.get(existing_id)
        if decision != "new" and existing is None:
            decision = "new"
        clean = {k: v for k, v in item.items() if k not in ("decision", "existing_test_id", "reason")}
        if decision == "covered":
            reused.append({
                "id": existing["id"],
                "title": existing["title"],
                "reason": _clip(item.get("reason") or item.get("objective") or "", 400),
                "plan_title": _clip(item.get("title"), 200),
            })
        elif decision == "update":
            update_map[str(item.get("id"))] = existing["id"]
            to_generate.append({**clean, "existing_test": existing, "reason": _clip(item.get("reason"), 300)})
        else:
            to_generate.append(clean)
    return to_generate, reused, update_map


def attach_existing_ids(cases, update_map, batch_plan):
    """Liga cada CT atualizado ao ID do CT que ele substitui (por id do plano; senao, pela posicao no lote)."""
    if not update_map:
        return cases
    result = []
    for position, case in enumerate(cases):
        plan_id = str(case.get("id")) if isinstance(case, dict) else ""
        if plan_id not in update_map and position < len(batch_plan):
            plan_id = str(batch_plan[position].get("id"))
        existing_id = update_map.get(plan_id)
        result.append({**case, "id_original": existing_id} if existing_id and isinstance(case, dict) else case)
    return result
