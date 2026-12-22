"""Medidor de uso real das IAs por requisicao HTTP.

Os provedores (Gemini, Groq, Copilot) registram aqui os tokens que cada chamada consumiu de fato; as rotas devolvem o
total em `usage` (campo ADITIVO: clientes antigos ignoram). Nada e persistido: o medidor vive so durante a requisicao.

O medidor ativo fica em um ContextVar. Chamadas de IA que rodam em outra thread (ex.: `_await_ai`) devem usar
`run_in_current_context`, e quem ouve eventos de forma assincrona (SDK do Copilot) deve capturar `current_meter()` antes.
Nunca guarda texto, chaves ou tokens de acesso: so numeros e o nome do modelo.
"""
import contextvars
import threading

_current = contextvars.ContextVar("qualiflow_usage_meter", default=None)

_MAX_CALLS = 200


class UsageMeter:
    def __init__(self):
        self._lock = threading.Lock()
        self._calls = []
        self._copilot_quota = None

    def add(self, provider, model, input_tokens=None, output_tokens=None, nano_aiu=None, quota=None):
        call = {
            "provider": str(provider or "")[:20],
            "model": str(model or "")[:80],
            "inputTokens": _int_or_none(input_tokens),
            "outputTokens": _int_or_none(output_tokens),
            "nanoAiu": _num_or_none(nano_aiu),
        }
        with self._lock:
            if len(self._calls) < _MAX_CALLS:
                self._calls.append(call)
            if quota:
                self._copilot_quota = quota

    def summary(self):
        """Totais da requisicao ou None quando nenhuma chamada de IA foi medida."""
        with self._lock:
            calls = list(self._calls)
            quota = self._copilot_quota
        if not calls:
            return None
        by_model = {}
        for call in calls:
            key = (call["provider"], call["model"])
            row = by_model.setdefault(key, {"provider": call["provider"], "model": call["model"], "requests": 0, "inputTokens": 0, "outputTokens": 0, "nanoAiu": 0})
            row["requests"] += 1
            row["nanoAiu"] += call["nanoAiu"] or 0
            row["inputTokens"] += call["inputTokens"] or 0
            row["outputTokens"] += call["outputTokens"] or 0
        nano = [c["nanoAiu"] for c in calls if c["nanoAiu"] is not None]
        result = {
            "measured": True,
            "requests": len(calls),
            "inputTokens": sum(c["inputTokens"] or 0 for c in calls),
            "outputTokens": sum(c["outputTokens"] or 0 for c in calls),
            "models": list(by_model.values()),
        }
        if nano:
            result["nanoAiu"] = sum(nano)
        if quota:
            result["copilotQuota"] = quota
        return result


def _int_or_none(value):
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return None


def _num_or_none(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number >= 0 else None


def start_meter():
    meter = UsageMeter()
    _current.set(meter)
    return meter


def use_meter(meter):
    """Reativa um medidor ja criado (ex.: no inicio de um gerador de streaming, que roda depois da view)."""
    _current.set(meter)


def current_meter():
    return _current.get()


def record_usage(provider, model, input_tokens=None, output_tokens=None, nano_aiu=None, quota=None):
    """Registra uma chamada de IA no medidor ativo. Silencioso: medir nunca pode quebrar a chamada."""
    try:
        meter = _current.get()
        if meter is not None:
            meter.add(provider, model, input_tokens, output_tokens, nano_aiu, quota)
    except Exception:
        pass


def run_in_current_context(function):
    """Embrulha `function` para rodar em outra thread com o mesmo medidor ativo."""
    context = contextvars.copy_context()
    return lambda *args, **kwargs: context.run(function, *args, **kwargs)
