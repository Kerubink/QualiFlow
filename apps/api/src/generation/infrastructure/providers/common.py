"""Utilidades comuns aos provedores de IA que usam API key enviada pela extensao.

A key NUNCA e persistida no backend: trafega apenas na requisicao e e usada para a
chamada ao provedor, descartada ao final do processamento.
"""


def require_key(key, provider_label):
    value = (key or "").strip()
    if not value:
        raise RuntimeError(f"API Key do {provider_label} nao configurada.")
    return value


# --- Planos gratuitos: limites por minuto (RPM/TPM) se resolvem esperando; limites por dia, nao. ---
import re
import time

import requests

from ....shared.log import log

RETRY_STATUS = {429, 500, 502, 503, 504}
MAX_ATTEMPTS = 4
MAX_WAIT_SECONDS = 60  # espera maxima por tentativa; acima disso o limite e do dia/hora e esperar nao adianta
_FALLBACK_WAITS = (3, 8, 20)
_DAILY_QUOTA_RE = re.compile(r"perday|per day|requests per day|\(rpd\)|tokens per day|\(tpd\)|daily", re.IGNORECASE)
_DURATION_RE = re.compile(r"(?:(\d+(?:\.\d+)?)h)?\s*(?:(\d+(?:\.\d+)?)m(?!s))?\s*(?:(\d+(?:\.\d+)?)s)?\s*(?:(\d+(?:\.\d+)?)ms)?")


def _seconds_from_text(text):
    """'21s', '7.2s', '1m3.5s' ou '340ms' -> segundos (None se nao reconhecer)."""
    match = _DURATION_RE.fullmatch((text or "").strip())
    if not match or not any(match.groups()):
        return None
    hours, minutes, seconds, millis = (float(group) if group else 0.0 for group in match.groups())
    return hours * 3600 + minutes * 60 + seconds + millis / 1000


def is_daily_quota(text):
    """True se o 429 e de cota diaria (Gemini 'PerDay', Groq RPD/TPD): esperar segundos nao resolve."""
    return bool(_DAILY_QUOTA_RE.search(text or ""))


def retry_wait_seconds(response, attempt):
    """Quanto esperar antes de tentar de novo: Retry-After, 'retryDelay' do Gemini ou 'try again in Xs' do Groq."""
    header = (getattr(response, "headers", None) or {}).get("Retry-After")
    seconds = _seconds_from_text(f"{header}s") if header and str(header).replace(".", "", 1).isdigit() else None
    if seconds is None:
        body = getattr(response, "text", "") or ""
        found = re.search(r'"retryDelay"\s*:\s*"([^"]+)"', body) or re.search(r"try again in ([0-9hms.]+)", body, re.IGNORECASE)
        seconds = _seconds_from_text(found.group(1).rstrip(".")) if found else None
    if seconds is None:
        seconds = _FALLBACK_WAITS[min(attempt, len(_FALLBACK_WAITS) - 1)]
    return seconds + 1  # folga para o contador do provedor virar


def post_with_retry(provider_label, url, sleep=None, **kwargs):
    """POST que espera e repete em limite de uso (429) e instabilidade (5xx) do provedor. Devolve a ultima resposta
    (ok ou nao): quem chama decide o erro. Nao repete cota diaria nem espera acima de MAX_WAIT_SECONDS."""
    sleep = sleep or time.sleep
    response = None
    for attempt in range(MAX_ATTEMPTS):
        response = requests.post(url, **kwargs)
        if response.ok or response.status_code not in RETRY_STATUS or attempt == MAX_ATTEMPTS - 1:
            return response
        if response.status_code == 429 and is_daily_quota(getattr(response, "text", "")):
            return response
        wait = retry_wait_seconds(response, attempt)
        if wait > MAX_WAIT_SECONDS:
            return response
        log("ia", f"{provider_label} pediu para esperar, tentando de novo", http=response.status_code, espera_s=round(wait), tentativa=attempt + 1)
        sleep(wait)
    return response
