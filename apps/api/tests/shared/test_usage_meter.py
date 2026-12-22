import threading
from types import SimpleNamespace

from src.generation.application.generation_service import GenerationService
from src.shared import usage_meter
from src.shared.usage_meter import UsageMeter, record_usage, run_in_current_context, start_meter, use_meter


def test_summary_is_none_without_measured_calls():
    assert UsageMeter().summary() is None


def test_summary_totals_by_model_and_ignores_garbage():
    meter = UsageMeter()
    meter.add("gemini", "g-2", 100, 20)
    meter.add("gemini", "g-2", 50, 5)
    meter.add("copilot", "claude", "x", None, nano_aiu=2_000_000_000, quota={"used": 3})
    summary = meter.summary()
    assert summary["measured"] is True
    assert summary["requests"] == 3
    assert summary["inputTokens"] == 150 and summary["outputTokens"] == 25
    assert summary["nanoAiu"] == 2_000_000_000
    assert summary["copilotQuota"] == {"used": 3}
    gemini = next(row for row in summary["models"] if row["provider"] == "gemini")
    assert gemini["requests"] == 2 and gemini["inputTokens"] == 150
    copilot = next(row for row in summary["models"] if row["provider"] == "copilot")
    assert copilot["nanoAiu"] == 2_000_000_000


def test_record_usage_without_active_meter_is_silent():
    usage_meter._current.set(None)
    record_usage("gemini", "m", 1, 1)  # nao pode levantar


def test_meter_follows_worker_thread_with_run_in_current_context():
    meter = start_meter()
    worker = threading.Thread(target=run_in_current_context(lambda: record_usage("groq", "m", 10, 2)))
    worker.start()
    worker.join()
    assert meter.summary()["inputTokens"] == 10


def test_await_ai_propagates_meter_to_its_worker_thread():
    meter = start_meter()
    events = GenerationService._await_ai(lambda: record_usage("gemini", "m", 7, 3) or "ok", {"stage": "s", "message": "m"})
    try:
        while True:
            next(events)
    except StopIteration as stop:
        assert stop.value == "ok"
    assert meter.summary()["requests"] == 1


def test_use_meter_reactivates_a_meter():
    meter = UsageMeter()
    use_meter(meter)
    record_usage("copilot", "m", 1, 1)
    assert meter.summary()["requests"] == 1
