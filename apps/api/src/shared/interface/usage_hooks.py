"""Hooks HTTP do medidor de uso das IAs (shared/usage_meter.py).

`register_usage_meter(blueprint)` faz cada requisicao do blueprint comecar com um medidor novo e, nas respostas JSON de
sucesso, acrescenta `usage` (campo aditivo) quando alguma chamada de IA foi medida. Respostas NDJSON em streaming
recebem o `usage` no evento `result` (ver `_ndjson_response`).
"""
import json

from ..usage_meter import current_meter, start_meter


def register_usage_meter(blueprint):
    @blueprint.before_request
    def _begin_usage_meter():
        start_meter()

    @blueprint.after_request
    def _attach_usage(response):
        try:
            if response.status_code != 200 or response.mimetype != "application/json" or response.direct_passthrough:
                return response
            meter = current_meter()
            summary = meter.summary() if meter else None
            if not summary:
                return response
            body = json.loads(response.get_data(as_text=True))
            if isinstance(body, dict) and body.get("success") is True and "usage" not in body:
                body["usage"] = summary
                response.set_data(json.dumps(body, ensure_ascii=False))
        except Exception:
            pass  # o uso e informativo: nunca pode quebrar a resposta
        return response
