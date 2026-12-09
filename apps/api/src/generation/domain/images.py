"""Imagens de apoio da geracao (prints do QA e imagens do card): saneamento e resumo da analise. Puro (sem I/O)."""
import re

from .failure_report import _clip

MAX_IMAGES = 6
MAX_IMAGE_B64 = 1_500_000
MAX_ANALYSIS_CHARS = 6000

_DATA_URL_RE = re.compile(r"^data:(image/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$")
SOURCES = ("upload", "card")


def prepare_images(images):
    """Ate MAX_IMAGES imagens validas: [{index, name, source, mimeType, data}]. Invalidas ou grandes demais sao descartadas.

    Devolve (imagens, descartadas) para a interface poder avisar o QA.
    """
    prepared, dropped = [], 0
    for item in (images or [])[:MAX_IMAGES * 2] if isinstance(images, list) else []:
        if not isinstance(item, dict):
            dropped += 1
            continue
        match = _DATA_URL_RE.match(str(item.get("dataUrl") or "").strip())
        if not match or len(match.group(2)) > MAX_IMAGE_B64 or len(prepared) >= MAX_IMAGES:
            dropped += 1
            continue
        source = item.get("source") if item.get("source") in SOURCES else "upload"
        prepared.append({
            "index": len(prepared) + 1,
            "name": _clip(item.get("name") or f"imagem-{len(prepared) + 1}", 120),
            "source": source,
            "mimeType": match.group(1),
            "data": match.group(2),
        })
    return prepared, dropped


def image_refs(prepared):
    """O que vai no texto do prompt sobre cada imagem (sem os bytes)."""
    return [{"index": i["index"], "name": i["name"], "origin": "print enviado pelo QA" if i["source"] == "upload" else "imagem do card"}
            for i in prepared]


def analysis_to_text(parsed):
    """Analise estruturada das imagens -> texto compacto para os prompts de planejamento e geracao."""
    if not isinstance(parsed, dict):
        return ""
    lines = []
    overall = str(parsed.get("overall") or "").strip()
    if overall:
        lines.append(f"Resumo: {overall}")
    for item in parsed.get("images") or []:
        if not isinstance(item, dict):
            continue
        lines.append(f"Imagem {item.get('index', '?')} ({item.get('name') or 'sem nome'}): {str(item.get('summary') or '').strip()}")
        for label, key in (("Elementos e textos visiveis", "visible_elements"), ("Regras ou fluxos", "rules_or_flows"), ("Cenarios sugeridos", "test_ideas")):
            values = [str(v).strip() for v in (item.get(key) or []) if str(v).strip()]
            if values:
                lines.append(f"  - {label}: " + "; ".join(values))
    return _clip("\n".join(lines), MAX_ANALYSIS_CHARS)
