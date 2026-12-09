"""Estimativa de sprint: separa os cards sem story point dos ja pontuados (referencia de calibragem).

Puro (sem I/O): recebe work items crus do Azure DevOps e devolve estruturas simples.
"""
import re

# Campos de pontuacao conforme o processo: Agile/CMMI (StoryPoints), Scrum (Effort) e Size (CMMI).
POINT_FIELDS = (
    "Microsoft.VSTS.Scheduling.StoryPoints",
    "Microsoft.VSTS.Scheduling.Effort",
    "Microsoft.VSTS.Scheduling.Size",
)
ESTIMABLE_TYPES = {"pbi", "product backlog item", "user story", "bug"}
MAX_REFERENCE_CARDS = 12
MAX_FIELD_CHARS = 4000


def is_estimable_type(work_type):
    return str(work_type or "").strip().lower() in ESTIMABLE_TYPES


def read_points(fields):
    """Primeiro campo de pontuacao com valor numerico (>0). None se o card nao tem pontuacao."""
    for name in POINT_FIELDS:
        value = (fields or {}).get(name)
        if isinstance(value, (int, float)) and value > 0:
            return value
    return None


def _plain(html, limit=MAX_FIELD_CHARS):
    text = re.sub(r"<(br|/p|/div|/li|/tr)\s*/?>", "\n", str(html or ""), flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n", text).strip()
    return text if len(text) <= limit else text[: limit - 3] + "..."


def _count_tests(relations):
    return sum(1 for rel in relations or [] if "TestedBy" in str(rel.get("rel", "")))


def _technical_detail(fields):
    """Campos customizados de detalhamento tecnico (nome do campo contem 'tecnic' ou 'technical')."""
    parts = []
    for name, value in (fields or {}).items():
        lowered = name.lower()
        if isinstance(value, str) and value.strip() and ("tecnic" in lowered or "technical" in lowered):
            parts.append(_plain(value))
    return "\n".join(parts)[:MAX_FIELD_CHARS]


def map_estimation_item(wi, org_url, project):
    fields = wi.get("fields", {})
    return {
        "id": wi["id"],
        "title": fields.get("System.Title", ""),
        "type": fields.get("System.WorkItemType", ""),
        "state": fields.get("System.State", ""),
        "tags": fields.get("System.Tags", ""),
        "description": _plain(fields.get("System.Description")),
        "acceptance_criteria": _plain(fields.get("Microsoft.VSTS.Common.AcceptanceCriteria")),
        "technical_detail": _technical_detail(fields),
        "original_estimate": fields.get("Microsoft.VSTS.Scheduling.OriginalEstimate"),
        "story_points": read_points(fields),
        "existing_test_count": _count_tests(wi.get("relations")),
        "url": wi.get("_links", {}).get("html", {}).get("href") or f"{org_url}/{project}/_workitems/edit/{wi['id']}",
    }


def build_sprint_estimation(iteration_path, raw_items, org_url, project):
    """`unestimated`: cards sem pontuacao (a estimar). `reference`: cards ja pontuados da sprint, usados para
    calibrar a escala do time. Tipos que nao recebem pontos (Task, Test Case, Feature...) ficam de fora."""
    items = [map_estimation_item(wi, org_url, project) for wi in raw_items if is_estimable_type(wi.get("fields", {}).get("System.WorkItemType"))]
    unestimated = [i for i in items if i["story_points"] is None]
    reference = [i for i in items if i["story_points"] is not None][:MAX_REFERENCE_CARDS]
    return {
        "iterationPath": iteration_path,
        "unestimated": unestimated,
        "reference": [{k: r[k] for k in ("id", "title", "type", "story_points", "existing_test_count")} for r in reference],
        "total": len(items),
    }
