import pytest
from flask import Flask

from src.generation.application.generation_service import GenerationService
from src.generation.domain.assistant_chat import MAX_MESSAGES, prepare_context, prepare_messages
from src.generation.infrastructure.prompts import PromptCatalog

CONTEXT = {
    'workItem': {'id': 21081, 'title': 'Cadastro de cliente', 'description': 'd', 'acceptanceCriteria': 'CPF valido'},
    'testCase': {
        'id': 19835, 'title': 'Validar CPF', 'currentStepOrder': 2,
        'steps': [{'order': 1, 'action': 'Abrir tela', 'expected': 'abre', 'outcome': 'Passed'},
                  {'order': 2, 'action': 'Informar CPF', 'expected': 'valida', 'outcome': 'None', 'comment': 'travou'}],
    },
    'run': {'position': '2/5', 'passed': '1', 'failed': '0'},
    'console': 'POST /api/cpf 500',
}
MESSAGES = [{'role': 'user', 'text': 'o que testar no passo 2?'}]


def test_prepare_messages_exige_ultima_do_qa_e_limita_historico():
    with pytest.raises(ValueError):
        prepare_messages([])
    with pytest.raises(ValueError):
        prepare_messages(['x'])
    with pytest.raises(ValueError):
        prepare_messages([{'role': 'system', 'text': 'x'}])
    with pytest.raises(ValueError):
        prepare_messages([{'role': 'user', 'text': 'oi'}, {'role': 'assistant', 'text': 'ola'}])
    with pytest.raises(ValueError):
        prepare_messages([{'role': 'user', 'text': '   '}])

    long_history = [{'role': 'user' if i % 2 == 0 else 'assistant', 'text': f'm{i}'} for i in range(40)] + [
        {'role': 'user', 'text': 'ultima'}
    ]
    kept = prepare_messages(long_history)
    assert len(kept) == MAX_MESSAGES and kept[-1]['text'] == 'ultima'


def test_prepare_context_preenche_defaults_e_limita_texto():
    empty = prepare_context(None)
    assert empty['test_case']['steps'] == [] and empty['console'] == '' and empty['run']['passed'] == '0'
    big = prepare_context({'console': 'x' * 10000})
    assert len(big['console']) <= 4000


def test_prompt_inclui_contexto_e_conversa():
    prompt = PromptCatalog().build_runner_assistant_prompt(prepare_context(CONTEXT), prepare_messages(MESSAGES))
    for trecho in ('CPF valido', 'CT #19835', 'Informar CPF', 'anotacao do QA: travou', 'POST /api/cpf 500',
                   'QA: o que testar no passo 2?', 'nunca diga que executou'):
        assert trecho in prompt


def test_prompt_omite_blocos_vazios():
    prompt = PromptCatalog().build_runner_assistant_prompt(prepare_context({}), prepare_messages(MESSAGES))
    assert 'ERROS DE CONSOLE' not in prompt and 'AMBIENTE:' not in prompt


class _Ai:
    def __init__(self, response):
        self.response, self.calls = response, []

    def text_prompt(self, *args):
        self.calls.append(args)
        return self.response


def test_servico_devolve_resposta_e_envia_prompt_com_contexto():
    ai = _Ai('  Teste CPF com 11 digitos iguais.  ')
    reply = GenerationService(ai, PromptCatalog()).assistant_reply('gemini', {}, CONTEXT, MESSAGES)
    assert reply == 'Teste CPF com 11 digitos iguais.'
    assert 'Validar CPF' in ai.calls[0][2]


def test_servico_rejeita_historico_invalido_e_resposta_vazia():
    service = GenerationService(_Ai('ok'), PromptCatalog())
    with pytest.raises(ValueError):
        service.assistant_reply('gemini', {}, CONTEXT, [])
    with pytest.raises(RuntimeError, match='vazia'):
        GenerationService(_Ai('   '), PromptCatalog()).assistant_reply('gemini', {}, CONTEXT, MESSAGES)


def _client(monkeypatch, service):
    from src.generation.interface import routes

    monkeypatch.setattr(routes, 'generation_service', service)
    app = Flask(__name__)
    app.register_blueprint(routes.scenario_routes)
    return app.test_client()


def test_rota_chat_ok_e_erros(monkeypatch):
    class Svc:
        def assistant_reply(self, selected_ai, ai_settings, context, messages, github_token=None):
            if not messages:
                raise ValueError("Envie ao menos uma mensagem em 'messages'.")
            return 'resposta'

    client = _client(monkeypatch, Svc())
    ok = client.post('/api/assistant/chat', json={'selectedAi': 'gemini', 'context': CONTEXT, 'messages': MESSAGES})
    assert ok.get_json() == {'success': True, 'reply': 'resposta'}
    assert client.post('/api/assistant/chat', json={'selectedAi': 'gemini'}).status_code == 400


def test_rota_chat_classifica_erro_do_provedor(monkeypatch):
    class Svc:
        def assistant_reply(self, *args, **kwargs):
            raise RuntimeError('falha do provedor')

    client = _client(monkeypatch, Svc())
    resp = client.post('/api/assistant/chat', json={'selectedAi': 'gemini', 'messages': MESSAGES})
    assert resp.status_code >= 400 and resp.get_json()['success'] is False


def test_rota_chat_exige_sessao_github_para_copilot(monkeypatch):
    class Svc:
        def assistant_reply(self, *args, **kwargs):
            raise AssertionError('nao deveria chamar o servico sem sessao')

    client = _client(monkeypatch, Svc())
    resp = client.post('/api/assistant/chat', json={'selectedAi': 'copilot', 'messages': MESSAGES})
    assert resp.status_code in (401, 403)
