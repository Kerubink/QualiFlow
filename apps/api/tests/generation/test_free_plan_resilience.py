"""Planos gratuitos (Gemini/Groq): espera em 429, reenvio de lotes que falharam e aviso do que faltou."""
import json

from src.generation.application.generation_service import GenerationService
from src.generation.domain.errors import classify_ai_error, is_daily_limit_error, is_rate_limit_error
from src.generation.infrastructure.providers import common, gemini, groq


class _Resp:
    def __init__(self, status, body="", headers=None, payload=None):
        self.status_code = status
        self.ok = status < 400
        self.text = body
        self.headers = headers or {}
        self._payload = payload or {}

    def json(self):
        return self._payload


GEMINI_429 = json.dumps({"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "details": [{"retryDelay": "21s"}]}})


def test_waits_for_retry_delay_then_succeeds(monkeypatch):
    waits, answers = [], [_Resp(429, GEMINI_429), _Resp(200, payload={"ok": 1})]
    monkeypatch.setattr(common.requests, "post", lambda *a, **k: answers.pop(0))
    response = common.post_with_retry("Gemini", "http://x", sleep=waits.append)
    assert response.ok and waits == [22]


def test_groq_try_again_text_and_retry_after_header():
    assert common.retry_wait_seconds(_Resp(429, "Please try again in 7.2s."), 0) == 8.2
    assert common.retry_wait_seconds(_Resp(429, "try again in 1m3.5s"), 0) == 64.5
    assert common.retry_wait_seconds(_Resp(429, "", headers={"Retry-After": "5"}), 0) == 6
    assert common.retry_wait_seconds(_Resp(429, "sem dica"), 1) == 9  # espera padrao crescente


def test_daily_quota_and_long_waits_are_not_retried(monkeypatch):
    calls = []
    monkeypatch.setattr(common.requests, "post", lambda *a, **k: calls.append(1) or _Resp(429, "Limit reached for requests per day (RPD). try again in 10s"))
    assert not common.post_with_retry("Groq", "http://x", sleep=lambda s: None).ok and len(calls) == 1
    calls.clear()
    monkeypatch.setattr(common.requests, "post", lambda *a, **k: calls.append(1) or _Resp(429, "try again in 14m"))
    common.post_with_retry("Groq", "http://x", sleep=lambda s: None)
    assert len(calls) == 1


def test_gives_up_after_max_attempts(monkeypatch):
    calls = []
    monkeypatch.setattr(common.requests, "post", lambda *a, **k: calls.append(1) or _Resp(503, "busy"))
    assert common.post_with_retry("Gemini", "http://x", sleep=lambda s: None).status_code == 503
    assert len(calls) == common.MAX_ATTEMPTS


def test_gemini_25_flash_disables_thinking_but_pro_and_old_models_do_not(monkeypatch):
    sent = []
    monkeypatch.setattr(common.requests, "post", lambda *a, **k: sent.append(k["json"]["generationConfig"]) or _Resp(200, payload={"candidates": [{"content": {"parts": [{"text": "{}"}]}}]}))
    for model in ("gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro", "gemini-2.0-flash"):
        gemini.gemini_json_prompt("oi", "chave-ficticia-de-teste", model)
    assert ["thinkingConfig" in config for config in sent] == [True, True, False, False]


def test_rate_limit_is_classified_with_a_clear_message():
    per_minute = RuntimeError("Gemini Error: " + GEMINI_429)
    assert is_rate_limit_error(per_minute) and not is_daily_limit_error(per_minute)
    assert classify_ai_error("gemini", per_minute)["code"] == "AI_RATE_LIMIT"
    assert classify_ai_error("gemini", per_minute)["httpStatus"] == 429
    daily = RuntimeError("Groq Error: 429: Rate limit reached for requests per day (RPD)")
    assert is_daily_limit_error(daily) and "diaria" in classify_ai_error("groq", daily)["message"]
    assert not is_rate_limit_error(RuntimeError("Gemini Error: API key not valid"))
    assert not is_rate_limit_error(RuntimeError("COPILOT 429"))


# --- orquestracao ---
class _Prompts:
    def build_decomposition_prompt(self, *a, **k):
        return "decomp"

    def build_batch_prompt(self, card, criteria, rules, batch_plan, *a, **k):
        return json.dumps([item["id"] for item in batch_plan])

    def build_rtm_prompt(self, *a, **k):
        return "rtm"


class _Ai:
    def __init__(self, plan_size, fail):
        self.plan = [{"id": f"CT{i}", "title": f"FUNC - X - caso {i}", "type": "Functional", "prefix": "FUNC", "objective": f"o{i}", "acceptance_refs": ["CA1"]} for i in range(plan_size)]
        self.fail = fail  # funcao(ids) -> excecao ou None
        self.calls = []

    def json_prompt(self, selected_ai, settings, prompt, temperature=0.2, token=None):
        if prompt == "decomp":
            return {"rules": [], "test_plan": self.plan}
        if prompt == "rtm":
            self.calls.append("rtm")
            return {}
        ids = json.loads(prompt)
        self.calls.append(ids)
        error = self.fail(ids)
        if error:
            raise error
        return {"test_cases": [{"id": i, "title": f"FUNC - Tela - {i} unico", "steps": [{"action": f"QUANDO {i}", "expected": "ok"}]} for i in ids]}


def _run(ai):
    service = GenerationService(ai, _Prompts())
    card = {"id": 1, "title": "Card", "acceptance_criteria": "<li>Deve fazer X</li>"}
    events = list(service.orchestrate_scenario_generation("gemini", {}, card, "", "", {}))
    return events[-1][1], ai.calls


def test_failed_batch_is_retried_one_case_at_a_time_and_recovered():
    failures = iter(["boom"])  # so o primeiro lote (3 CTs) falha; os reenvios individuais dao certo
    ai = _Ai(9, lambda ids: RuntimeError("Gemini Error: JSON cortado") if len(ids) == 3 and next(failures, None) else None)
    result, calls = _run(ai)
    assert result["total_tests"] == 9
    assert "notices" not in result
    assert ["CT0"] in calls and ["CT1"] in calls and ["CT2"] in calls


def test_user_is_told_when_cases_are_missing_after_rate_limit():
    limit = RuntimeError("Gemini Error: " + GEMINI_429)
    ai = _Ai(9, lambda ids: limit if "CT3" in ids or "CT4" in ids or "CT5" in ids or ids == ["CT4"] else None)
    result, calls = _run(ai)
    assert result["total_tests"] < 9
    assert "rtm" not in calls  # no limite, poupa a chamada da RTM
    notice = result["notices"][0]
    assert f"{result['total_tests']} de 9" in notice and "limite de uso por minuto" in notice


def test_daily_quota_stops_early_and_reports():
    daily = RuntimeError("Groq Error: 429: Rate limit reached for requests per day (RPD)")
    ai = _Ai(9, lambda ids: daily if "CT3" in ids else None)
    result, calls = _run(ai)
    assert result["total_tests"] == 3
    assert calls.count(["CT6", "CT7", "CT8"]) == 0  # nao insistiu depois da cota diaria
    assert "cota diaria" in result["notices"][0]


def test_all_batches_rate_limited_surfaces_the_real_error():
    limit = RuntimeError("Gemini Error: " + GEMINI_429)
    service = GenerationService(_Ai(3, lambda ids: limit), _Prompts())
    events = list(service.stream_generation("gemini", {}, {"id": 1, "title": "C", "acceptance_criteria": "<li>X</li>"}, "", "", {}))
    assert events[-1]["type"] == "error" and events[-1]["error"]["code"] == "AI_RATE_LIMIT"
    assert not any(e.get("stage") == "fallback" for e in events)


# --- skills nos planos gratuitos ---
from src.generation.infrastructure import ai_gateway
from src.generation.infrastructure.skills_prompt import FREE_PLAN_SKILLS_CHARS, fit_skills

BIG = [{"name": f"skill-{i}", "description": "d", "content": "x" * 50_000} for i in range(10)]


def test_fit_skills_caps_total_content_most_relevant_first():
    kept = fit_skills(BIG, 6000)
    assert [s["name"] for s in kept] == ["skill-0"]
    assert len(kept[0]["content"]) < 6200 and "resumida" in kept[0]["content"]
    small = [{"name": "a", "description": "d", "content": "abc"}, {"name": "b", "description": "d", "content": "def"}]
    assert fit_skills(small, 6000) == small  # cabendo, nao altera nada
    assert fit_skills(BIG, None) is BIG


def test_gemini_and_groq_get_capped_skills_but_copilot_keeps_them_whole(monkeypatch):
    sent = {}
    monkeypatch.setattr(gemini, "gemini_json_prompt", lambda prompt, *a, **k: sent.__setitem__("gemini", prompt) or {})
    monkeypatch.setattr(groq, "groq_json_prompt", lambda prompt, *a, **k: sent.__setitem__("groq", prompt) or {})

    class _Copilot:
        def send_prompt(self, prompt, **k):
            sent["copilot"] = prompt
            return "{}"

    gateway = ai_gateway.ProviderAiGateway(_Copilot())
    settings = {"skills": BIG, "geminiKey": "k", "groqKey": "k"}
    for ai in ("gemini", "groq", "copilot"):
        gateway.json_prompt(ai, settings, "PROMPT")
    assert len(sent["gemini"]) < FREE_PLAN_SKILLS_CHARS + 2000 and len(sent["groq"]) < FREE_PLAN_SKILLS_CHARS + 2000
    assert len(sent["copilot"]) > 400_000



class _EstimatePrompts:
    def build_sprint_estimate_prompt(self, cards, reference):
        return json.dumps([c["id"] for c in cards])

    def validate_sprint_estimate(self, parsed):
        return parsed


class _EstimateAi:
    def __init__(self, answers):
        self.answers = list(answers)  # ids que cada chamada devolve
        self.calls = []

    def json_prompt(self, selected_ai, settings, prompt, temperature=0.2, token=None):
        self.calls.append(json.loads(prompt))
        ids = self.answers.pop(0)
        if isinstance(ids, Exception):
            raise ids
        return {"estimates": [{"id": i, "story_points": 3, "confidence": "high"} for i in ids]}


def _estimate(ai):
    cards = [{"id": i, "title": f"c{i}"} for i in (1, 2, 3)]
    return GenerationService(ai, _EstimatePrompts()).suggest_story_points("gemini", {}, cards, [])


def test_estimate_asks_again_only_for_cards_the_model_skipped():
    ai = _EstimateAi([[1], [2, 3]])
    result = _estimate(ai)
    assert ai.calls == [[1, 2, 3], [2, 3]]
    assert sorted(e["id"] for e in result) == [1, 2, 3]


def test_estimate_keeps_what_it_has_when_the_second_call_fails():
    ai = _EstimateAi([[1, 2], RuntimeError("Gemini Error: 429")])
    result = _estimate(ai)
    assert [e["id"] for e in result] == [1, 2]
