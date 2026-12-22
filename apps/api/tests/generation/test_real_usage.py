import json
from types import SimpleNamespace

from src.generation.infrastructure.providers import copilot_sdk, gemini, groq
from src.generation.interface import routes
from src.server import create_app
from src.shared.usage_meter import UsageMeter, start_meter


class _Response:
    ok = True
    status_code = 200

    def __init__(self, payload):
        self._payload = payload

    def json(self):
        return self._payload


def test_gemini_records_real_tokens_including_thinking(monkeypatch):
    payload = {"candidates": [{"content": {"parts": [{"text": '{"a": 1}'}]}}], "usageMetadata": {"promptTokenCount": 120, "candidatesTokenCount": 30, "thoughtsTokenCount": 10}}
    monkeypatch.setattr(gemini.requests, "post", lambda *a, **k: _Response(payload))
    meter = start_meter()
    gemini.gemini_json_prompt("oi", "chave-ficticia-de-teste", "gemini-x")
    summary = meter.summary()
    assert summary["inputTokens"] == 120 and summary["outputTokens"] == 40
    assert summary["models"][0]["model"] == "gemini-x"


def test_groq_records_real_tokens_for_json_and_text(monkeypatch):
    payload = {"model": "llama-x", "choices": [{"message": {"content": '{"a": 1}'}}], "usage": {"prompt_tokens": 50, "completion_tokens": 8}}
    monkeypatch.setattr(groq.requests, "post", lambda *a, **k: _Response(payload))
    meter = start_meter()
    groq.groq_json_prompt("oi", "chave-ficticia-de-teste", "m")
    groq.groq_text_prompt("oi", "chave-ficticia-de-teste", "m")
    summary = meter.summary()
    assert summary["requests"] == 2 and summary["inputTokens"] == 100 and summary["models"][0]["model"] == "llama-x"


def test_missing_usage_fields_do_not_break_the_call(monkeypatch):
    monkeypatch.setattr(groq.requests, "post", lambda *a, **k: _Response({"choices": [{"message": {"content": "texto"}}]}))
    meter = start_meter()
    assert groq.groq_text_prompt("oi", "chave-ficticia-de-teste", "m") == "texto"
    assert meter.summary()["inputTokens"] == 0


def _usage_event(model="claude-sonnet-4.5", kind="assistant.usage"):
    snapshot = SimpleNamespace(_entitlement_requests=300, _used_requests=42, _remaining_percentage=86.0, _is_unlimited_entitlement=False, _overage=0.0, _reset_date=None)
    data = SimpleNamespace(model=model, input_tokens=900, output_tokens=120, copilot_usage=SimpleNamespace(total_nano_aiu=3_500_000), _quota_snapshots={"premium_interactions": snapshot})
    return SimpleNamespace(type=SimpleNamespace(value=kind), data=data)


def test_copilot_sdk_listener_records_tokens_aiu_and_quota():
    meter = UsageMeter()
    handler = copilot_sdk._usage_listener(meter)
    handler(_usage_event())
    handler(_usage_event(kind="assistant.message"))  # outros eventos sao ignorados
    handler(SimpleNamespace(type=None, data=None))  # evento estranho nao quebra
    summary = meter.summary()
    assert summary["requests"] == 1 and summary["inputTokens"] == 900 and summary["outputTokens"] == 120
    assert summary["nanoAiu"] == 3_500_000
    assert summary["copilotQuota"] == {"name": "premium_interactions", "entitlement": 300, "used": 42, "remainingPercentage": 86.0, "unlimited": False, "overage": 0.0}


def test_quota_from_snapshots_tolerates_unknown_shapes():
    assert copilot_sdk._quota_from_snapshots(None) is None
    assert copilot_sdk._quota_from_snapshots({}) is None
    assert copilot_sdk._quota_from_snapshots({"x": SimpleNamespace()}) is None


def test_json_route_adds_usage_only_when_measured(monkeypatch):
    from src.shared.usage_meter import record_usage

    def fake_chat(*args, **kwargs):
        record_usage("gemini", "g", 10, 4)
        return "resposta"

    monkeypatch.setattr(routes.generation_service, "assistant_reply", fake_chat)
    client = create_app().test_client()
    body = {"selectedAi": "gemini", "messages": [{"role": "user", "text": "oi"}], "context": {}}
    data = client.post("/api/assistant/chat", json=body).get_json()
    assert data["success"] is True and data["reply"] == "resposta"
    assert data["usage"]["inputTokens"] == 10 and data["usage"]["measured"] is True

    monkeypatch.setattr(routes.generation_service, "assistant_reply", lambda *a, **k: "sem medicao")
    data = client.post("/api/assistant/chat", json=body).get_json()
    assert data["reply"] == "sem medicao" and "usage" not in data


def test_each_request_gets_its_own_meter(monkeypatch):
    from src.shared.usage_meter import record_usage

    monkeypatch.setattr(routes.generation_service, "assistant_reply", lambda *a, **k: record_usage("gemini", "g", 5, 1) or "ok")
    client = create_app().test_client()
    body = {"selectedAi": "gemini", "messages": [{"role": "user", "text": "oi"}], "context": {}}
    first = client.post("/api/assistant/chat", json=body).get_json()
    second = client.post("/api/assistant/chat", json=body).get_json()
    assert first["usage"]["requests"] == 1 and second["usage"]["requests"] == 1


def test_error_responses_never_carry_usage(monkeypatch):
    client = create_app().test_client()
    response = client.post("/api/assistant/chat", json={"selectedAi": "gemini", "messages": []})
    assert response.status_code == 400 and "usage" not in response.get_json()


def test_ndjson_result_event_carries_usage_next_to_data(monkeypatch):
    from src.shared.usage_meter import record_usage

    def fake_stream(*args, **kwargs):
        record_usage("gemini", "g", 300, 60)
        yield {"type": "progress", "stage": "analyzing", "message": "x"}
        record_usage("gemini", "g", 200, 40)
        yield {"type": "result", "data": {"ok": True}}

    monkeypatch.setattr(routes.generation_service, "stream_generation", fake_stream)
    response = create_app().test_client().post("/api/scenarios/generate", json={"selectedAi": "gemini", "cardData": {"id": 1}})
    lines = [json.loads(line) for line in response.get_data(as_text=True).splitlines() if line.strip()]
    result = next(line for line in lines if line["type"] == "result")
    assert result["data"] == {"ok": True}
    assert result["usage"]["requests"] == 2 and result["usage"]["inputTokens"] == 500
    assert all("usage" not in line for line in lines if line["type"] != "result")
