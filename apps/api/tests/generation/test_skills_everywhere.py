"""As skills do QA entram em TODOS os prompts de IA (geracao, adaptacao, cobertura, assistente, bug/fix), via aiSettings."""
from flask import Flask

from src.generation.infrastructure.ai_gateway import ProviderAiGateway
from src.generation.infrastructure.providers import gemini
from src.generation.infrastructure.skills_prompt import with_skills

SKILL = {'name': 'crm', 'description': 'Rotas do CRM', 'content': 'Novo contrato: /contratos/novo'}


class _Copilot:
    supports_native_skills = False


def _fake_gemini(monkeypatch, sent):
    class Resp:
        ok = True

        def json(self):
            return {'candidates': [{'content': {'parts': [{'text': '{"ok": true}'}]}}]}

    def fake_post(url, params=None, json=None, timeout=None):
        sent['text'] = json['contents'][0]['parts'][0]['text']
        return Resp()

    monkeypatch.setattr(gemini.requests, 'post', fake_post)


def test_with_skills_so_acrescenta_quando_ha_skills():
    assert with_skills('prompt', []) == 'prompt'
    out = with_skills('prompt', [SKILL])
    assert out.startswith('prompt') and '<skill name="crm">' in out and '/contratos/novo' in out
    assert 'NUNCA sobrepoem' in out


def test_gateway_json_e_texto_incluem_as_skills(monkeypatch):
    sent = {}
    _fake_gemini(monkeypatch, sent)
    gateway = ProviderAiGateway(_Copilot())
    gateway.json_prompt('gemini', {'geminiKey': 'k', 'skills': [SKILL]}, 'gere casos')
    assert 'gere casos' in sent['text'] and '/contratos/novo' in sent['text']
    sent.clear()
    gateway.text_prompt('gemini', {'geminiKey': 'k', 'skills': [SKILL]}, 'avalie')
    assert '/contratos/novo' in sent['text']
    sent.clear()
    gateway.json_prompt('gemini', {'geminiKey': 'k'}, 'sem skills')
    assert sent['text'] == 'sem skills'


def _client(monkeypatch, captured):
    from src.generation.interface import routes

    class Service:
        def evaluate_coverage(self, selected_ai, card_data, ai_settings, github_token=None):
            captured['ai_settings'] = ai_settings
            return 'ok'

        def assistant_reply(self, selected_ai, ai_settings, context, messages, github_token=None):
            captured['ai_settings'] = ai_settings
            return 'oi'

        def draft_failure_report(self, selected_ai, ai_settings, kind, work_item, failures, github_token=None):
            captured['ai_settings'] = ai_settings
            return {}

    monkeypatch.setattr(routes, 'generation_service', Service())
    app = Flask(__name__)
    app.register_blueprint(routes.scenario_routes)
    return app.test_client()


def test_rotas_repassam_skills_validadas_e_rejeitam_malformadas(monkeypatch):
    captured = {}
    client = _client(monkeypatch, captured)
    body = {'selectedAi': 'gemini', 'cardData': {'title': 't'}, 'aiSettings': {'geminiKey': 'k', 'skills': [SKILL]}}
    assert client.post('/api/coverage/evaluate', json=body).status_code == 200
    assert captured['ai_settings']['skills'] == [SKILL] and captured['ai_settings']['geminiKey'] == 'k'

    assert client.post('/api/assistant/chat', json={**body, 'messages': [], 'context': {}}).status_code == 200
    assert captured['ai_settings']['skills'] == [SKILL]

    sem = client.post('/api/coverage/evaluate', json={**body, 'aiSettings': {'geminiKey': 'k'}})
    assert sem.status_code == 200 and 'skills' not in captured['ai_settings']

    bad = {**body, 'aiSettings': {'skills': [{'name': 'Ruim'}]}}
    for path in ('/api/coverage/evaluate', '/api/scenarios/generate'):
        resp = client.post(path, json=bad)
        assert resp.status_code == 400 and resp.get_json()['error']['code'] == 'INVALID_BODY'
    adapt = client.post('/api/scenarios/adapt', json={'selectedAi': 'gemini', 'targetCardData': {'title': 't'}, 'aiSettings': {'skills': 'x'}})
    assert adapt.status_code == 400
