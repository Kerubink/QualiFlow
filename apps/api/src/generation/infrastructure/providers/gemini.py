"""Chamadas HTTP diretas ao Google Gemini usando a key enviada pela extensao (nao persistida)."""
import requests

from ....shared.json_utils import parse_json_loosely
from ....shared.usage_meter import record_usage
from .common import post_with_retry, require_key

GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"


def fetch_gemini_models(gemini_key):
    key = require_key(gemini_key, "Gemini")

    response = requests.get(f"{GEMINI_BASE_URL}/models", params={"key": key}, timeout=15)
    if not response.ok:
        raise RuntimeError(f"Gemini Models Error: {response.status_code}: {response.text}")

    data = response.json()
    models = [
        item.get("name", "").replace("models/", "")
        for item in data.get("models", [])
    ]
    return sorted(
        name
        for name in models
        if "gemini-" in name and "t" in name and "gemini" in name
    )


def _is_thinking_optional(model):
    """2.5 Flash/Flash-Lite aceitam thinkingBudget=0; o Pro nao (e modelos antigos recusam o campo)."""
    name = (model or "").lower()
    return "2.5" in name and "flash" in name


def _record_gemini_usage(result, model):
    usage = result.get("usageMetadata") or {}
    # Tokens de "pensamento" tambem sao cobrados como saida.
    output = (usage.get("candidatesTokenCount") or 0) + (usage.get("thoughtsTokenCount") or 0)
    record_usage("gemini", model, usage.get("promptTokenCount"), output)


def gemini_json_prompt(prompt, gemini_key, model=None, temperature=0.2, response_schema=None, images=None):
    key = require_key(gemini_key, "Gemini")
    model = model or DEFAULT_GEMINI_MODEL

    generation_config = {"temperature": temperature, "responseMimeType": "application/json"}
    if _is_thinking_optional(model):
        # O "pensamento" do 2.5 Flash gasta saida e cota do plano gratuito e pode cortar o JSON; para gerar CTs nao compensa.
        generation_config["thinkingConfig"] = {"thinkingBudget": 0}
    if response_schema:
        generation_config["responseSchema"] = response_schema

    parts = [{"text": str(prompt or "")}]
    for image in images or []:
        parts.append({"inline_data": {"mime_type": image["mimeType"], "data": image["data"]}})
    payload = {"contents": [{"parts": parts}], "generationConfig": generation_config}

    response = post_with_retry(
        "Gemini",
        f"{GEMINI_BASE_URL}/models/{model}:generateContent",
        params={"key": key},
        json=payload,
        timeout=90,
    )

    if not response.ok:
        raise RuntimeError(f"Gemini Error: {response.text}")

    result = response.json()
    _record_gemini_usage(result, model)
    raw_text = (
        (result.get("candidates") or [{}])[0].get("content", {}).get("parts", [{}])[0].get("text", "")
    )
    return parse_json_loosely(raw_text)


def gemini_text_prompt(prompt, gemini_key, model=None, temperature=0.3):
    key = require_key(gemini_key, "Gemini")
    model = model or DEFAULT_GEMINI_MODEL

    payload = {"contents": [{"parts": [{"text": str(prompt or "")}]}], "generationConfig": {"temperature": temperature}}

    response = post_with_retry(
        "Gemini",
        f"{GEMINI_BASE_URL}/models/{model}:generateContent",
        params={"key": key},
        json=payload,
        timeout=90,
    )

    if not response.ok:
        raise RuntimeError(f"Gemini Error: {response.text}")

    result = response.json()
    _record_gemini_usage(result, model)
    return (result.get("candidates") or [{}])[0].get("content", {}).get("parts", [{}])[0].get("text", "")
