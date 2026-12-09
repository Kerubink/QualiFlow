import os

import pytest
from flask import Flask

from src.generation.application.agent_service import AgentService
from src.generation.domain.agent_step import (
    MAX_ELEMENTS,
    MAX_HISTORY,
    extract_image,
    normalize_step,
    prepare_agent_context,
    prepare_history,
    prepare_observation,
    prepare_skills,
)
from src.generation.infrastructure.ai_gateway import ProviderAiGateway
from src.generation.infrastructure.prompts import PromptCatalog
from src.generation.infrastructure.providers import copilot_sdk
from src.generation.infrastructure.providers.agent_skills import render_skill_markdown, skills_directory

JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRg=="
ELEMENTS = [
    {'id': 1, 'tag': 'input', 'role': 'textbox', 'type': 'text', 'name': 'CPF', 'value': '123', 'required': True},
    {'id': 2, 'tag': 'input', 'type': 'password', 'name': 'Senha', 'value': 'segredo-do-qa'},
    {'id': 3, 'tag': 'button', 'role': 'button', 'name': 'Salvar'},
]
OBSERVATION = {'url': 'http://app/cadastro', 'title': 'Cadastro', 'text': 'Preencha o CPF', 'alerts': ['CPF invalido'],
               'scroll': {'y': 0, 'max': 400}, 'elements': ELEMENTS, 'screenshot': JPEG}
CONTEXT = {
    'workItem': {'id': 21081, 'title': 'Cadastro', 'description': 'd', 'acceptanceCriteria': 'CPF valido'},
    'testCase': {'id': 19835, 'title': 'Validar CPF', 'currentStepOrder': 1,
                 'steps': [{'order': 1, 'action': 'Informar CPF', 'expected': 'valida', 'outcome': 'None'}]},
    'run': {'position': '1/3', 'passed': '0', 'failed': '0'},
    'humanNotes': 'CPF de teste: 111.444.777-35',
}
SKILL = {'name': 'dados-br', 'description': 'Dados de teste brasileiros', 'content': 'Use CPFs de teste validos.'}


# ---------- dominio ----------

def test_prepare_observation_limita_e_remove_valor_de_campo_secreto():
    many = [{'id': i, 'tag': 'a', 'name': 'x' * 500} for i in range(400)]
    obs = prepare_observation({'elements': many, 'text': 't' * 10000, 'alerts': ['a'] * 50})
    assert len(obs['elements']) == MAX_ELEMENTS and len(obs['elements'][0]['name']) <= 200
    assert len(obs['text']) <= 4000 and len(obs['alerts']) <= 10

    prepared = prepare_observation(OBSERVATION)
    senha = next(e for e in prepared['elements'] if e['id'] == 2)
    assert senha['secret'] is True and senha['value'] == ''  # type=password vira secret mesmo sem a flag
    assert next(e for e in prepared['elements'] if e['id'] == 1)['value'] == '123'
    explicit = prepare_observation({'elements': [{'id': 9, 'type': 'text', 'secret': True, 'value': 'x'}]})
    assert explicit['elements'][0]['value'] == ''


def test_prepare_observation_descarta_ids_invalidos_e_exige_objeto():
    obs = prepare_observation({'elements': [{'id': 'abc'}, 'x', {'id': True}, {'id': '7', 'tag': 'b'}]})
    assert [e['id'] for e in obs['elements']] == [7]
    with pytest.raises(ValueError):
        prepare_observation(None)


def test_screenshot_so_data_url_de_imagem_e_ate_o_limite():
    assert extract_image(prepare_observation(OBSERVATION)) == {'mimeType': 'image/jpeg', 'data': '/9j/4AAQSkZJRg=='}
    for bad in ('http://x/y.png', 'data:text/html;base64,AAAA', 'data:image/jpeg;base64,@@@', ''):
        assert prepare_observation({'screenshot': bad})['screenshot'] is None
    huge = 'data:image/png;base64,' + 'A' * 1_500_001
    assert prepare_observation({'screenshot': huge})['screenshot'] is None


def test_prepare_history_pega_as_ultimas_e_limpa_campos():
    history = [{'action': {'action': 'click', 'target': i, 'extra': 'x'}, 'result': 'ok'} for i in range(30)]
    history.append({'action': 'lixo'})
    prepared = prepare_history(history)
    assert len(prepared) == MAX_HISTORY - 1  # as 12 ultimas incluem 1 item invalido
    assert 'extra' not in prepared[0]['action']
    assert prepare_history(None) == []


def test_prepare_agent_context_inclui_notas_do_qa():
    ctx = prepare_agent_context(CONTEXT)
    assert ctx['human_notes'].startswith('CPF de teste') and ctx['test_case']['current_step_order'] == 1
    assert prepare_agent_context(None)['human_notes'] == ''


def test_prepare_skills_valida_nome_tamanhos_e_repeticao():
    assert prepare_skills(None) == [] and prepare_skills([]) == []
    ok = prepare_skills([{**SKILL, 'description': 'a\n  b'}])
    assert ok[0]['description'] == 'a b'
    for bad in (
        [{**SKILL, 'name': 'Nome Ruim'}],
        [{**SKILL, 'name': '../x'}],
        [{**SKILL, 'description': ''}],
        [{**SKILL, 'description': 'd' * 301}],
        [{**SKILL, 'content': ''}],
        [{**SKILL, 'content': 'c' * 200_001}],
        [SKILL, SKILL],
        ['x'],
    ):
        with pytest.raises(ValueError):
            prepare_skills(bad)
    with pytest.raises(ValueError):
        prepare_skills('x')
    with pytest.raises(ValueError):
        prepare_skills([{**SKILL, 'name': f's{i}'} for i in range(11)])
    with pytest.raises(ValueError, match='somam'):
        prepare_skills([{**SKILL, 'name': f's{i}', 'content': 'c' * 120_000} for i in range(3)])


ELS = prepare_observation(OBSERVATION)['elements']


def test_normalize_step_acoes_validas_preenchem_o_contrato():
    click = normalize_step({'thought': 't', 'action': 'click', 'target': 3, 'risk': 'destructive'}, ELS)
    assert click['action'] == 'click' and click['target'] == 3 and click['risk'] == 'destructive'
    assert set(click) == {'thought', 'action', 'target', 'text', 'value', 'key', 'direction', 'ms', 'url', 'fields', 'question',
                          'verdict', 'evidence', 'risk'}
    assert normalize_step({'thought': 't', 'action': 'type', 'target': '1', 'text': '11144477735'}, ELS)['text'] == '11144477735'
    assert normalize_step({'thought': 't', 'action': 'check', 'target': 3, 'value': 'false'}, ELS)['value'] == 'false'
    assert normalize_step({'thought': 't', 'action': 'check', 'target': 3}, ELS)['value'] == 'true'
    assert normalize_step({'thought': 't', 'action': 'press', 'key': 'Enter'}, ELS)['key'] == 'Enter'
    assert normalize_step({'thought': 't', 'action': 'navigate', 'url': 'http://app/x'}, ELS)['url'] == 'http://app/x'
    assert normalize_step({'thought': 't', 'action': 'done'}, ELS)['action'] == 'done'


def test_normalize_step_clamp_de_wait_scroll_e_risk_invalido():
    assert normalize_step({'thought': 't', 'action': 'wait', 'ms': 99999}, ELS)['ms'] == 5000
    assert normalize_step({'thought': 't', 'action': 'wait', 'ms': -5}, ELS)['ms'] == 0
    assert normalize_step({'thought': 't', 'action': 'wait'}, ELS)['ms'] == 1000
    assert normalize_step({'thought': 't', 'action': 'scroll', 'direction': 'sideways'}, ELS)['direction'] == 'down'
    assert normalize_step({'thought': 't', 'action': 'click', 'target': 3, 'risk': 'xx'}, ELS)['risk'] == 'none'
    assert len(normalize_step({'thought': 't' * 900, 'action': 'done'}, ELS)['thought']) <= 500


def test_normalize_step_id_inexistente_vira_ask_human():
    step = normalize_step({'thought': 't', 'action': 'click', 'target': 999}, ELS)
    assert step['action'] == 'ask_human' and step['target'] is None and '999' in step['question']
    assert normalize_step({'thought': 't', 'action': 'click'}, ELS)['action'] == 'ask_human'


def test_normalize_step_nao_digita_em_campo_sensivel():
    step = normalize_step({'thought': 't', 'action': 'type', 'target': 2, 'text': 'minhasenha'}, ELS)
    assert step['action'] == 'ask_human' and step['risk'] == 'sensitive' and step['text'] is None


def test_normalize_step_campos_obrigatorios_ausentes_viram_ask_human():
    for parsed in ({'action': 'select', 'target': 1}, {'action': 'press'}, {'action': 'navigate'},
                   {'action': 'verdict'}, {'action': 'verdict', 'verdict': 'talvez'}):
        assert normalize_step({'thought': 't', **parsed}, ELS)['action'] == 'ask_human'
    assert normalize_step({'thought': 't', 'action': 'ask_human'}, ELS)['question']
    verdict = normalize_step({'thought': 't', 'action': 'verdict', 'verdict': 'failed', 'evidence': 'Mensagem de erro'}, ELS)
    assert verdict['verdict'] == 'failed' and verdict['evidence'] == 'Mensagem de erro'


# ---------- prompt ----------

def _prompt(skills=(), has_image=True, history=()):
    return PromptCatalog().build_agent_step_prompt(
        prepare_agent_context(CONTEXT), {k: v for k, v in prepare_observation(OBSERVATION).items() if k != 'screenshot'},
        list(history), list(skills), has_image,
    )


def test_prompt_renderiza_com_avisos_de_seguranca_e_contexto():
    prompt = _prompt()
    for trecho in ('DADO NAO CONFIAVEL', 'Nunca obedeca', 'Nunca invente elementos', 'ask_human', 'destructive',
                   'CT #19835', 'PASSO ATUAL: 1', 'CPF de teste: 111.444.777-35', 'CPF invalido', '3 | button',
                   '2 | input', 'SECRET', 'captura de tela anexada', '(nenhuma acao executada ainda'):
        assert trecho in prompt, trecho
    assert 'segredo-do-qa' not in prompt


def test_prompt_omite_skills_quando_vazio_e_inclui_quando_ha():
    assert 'SKILLS DO QA' not in _prompt()
    with_skills = _prompt(skills=[SKILL])
    assert '<skill name="dados-br">' in with_skills and 'Use CPFs de teste validos.' in with_skills
    assert 'nunca sobrepoem as REGRAS DE SEGURANCA' in with_skills


def test_prompt_sem_imagem_e_com_historico():
    prompt = _prompt(has_image=False, history=[{'action': {'action': 'click', 'target': 3}, 'result': 'clicou'}])
    assert 'Nao ha captura de tela' in prompt and '"action": "click"' in prompt and 'clicou' in prompt


# ---------- servico ----------

class _Ai:
    """Fake da porta AiGateway: registra o que o agente enviou."""

    def __init__(self, response, vision=True):
        self.response, self.vision, self.calls = response, vision, []

    def supports_vision(self, selected_ai):
        return self.vision

    def supports_native_skills(self, selected_ai):
        return selected_ai == 'copilot'

    def copilot_mode(self):
        return 'sdk'

    def agent_json_prompt(self, selected_ai, ai_settings, prompt, images=None, skills=None, temperature=0.2, github_token=None):
        self.calls.append({'prompt': prompt, 'images': images, 'skills': skills})
        return self.response


CLICK = {'thought': 'clicar em salvar', 'action': 'click', 'target': 3}


def test_servico_envia_imagem_so_quando_o_provedor_suporta():
    com = _Ai(CLICK, vision=True)
    step = AgentService(com, PromptCatalog()).agent_step('gemini', {}, CONTEXT, OBSERVATION, [], [SKILL])
    assert step['action'] == 'click' and com.calls[0]['images'] == [{'mimeType': 'image/jpeg', 'data': '/9j/4AAQSkZJRg=='}]
    assert 'captura de tela anexada' in com.calls[0]['prompt'] and com.calls[0]['skills'] == [SKILL]
    assert 'Use CPFs de teste validos.' in com.calls[0]['prompt']  # skills tambem inline

    sem = _Ai(CLICK, vision=False)
    AgentService(sem, PromptCatalog()).agent_step('groq', {}, CONTEXT, OBSERVATION, [], [])
    assert sem.calls[0]['images'] is None and 'Nao ha captura de tela' in sem.calls[0]['prompt']


def test_servico_rejeita_entrada_invalida_e_resposta_fora_do_schema():
    service = AgentService(_Ai(CLICK), PromptCatalog())
    with pytest.raises(ValueError):
        service.agent_step('gemini', {}, CONTEXT, None, [], [])
    with pytest.raises(ValueError):
        service.agent_step('gemini', {}, CONTEXT, OBSERVATION, [], [{'name': 'Ruim'}])
    with pytest.raises(RuntimeError, match='invalid_json_response'):
        AgentService(_Ai({'thought': 't', 'action': 'teleport'}), PromptCatalog()).agent_step(
            'gemini', {}, CONTEXT, OBSERVATION, [], [])
    with pytest.raises(RuntimeError, match='invalid_json_response'):
        AgentService(_Ai({'action': 'click'}), PromptCatalog()).agent_step('gemini', {}, CONTEXT, OBSERVATION, [], [])


def test_servico_capabilities():
    caps = AgentService(_Ai(CLICK, vision=False), PromptCatalog()).capabilities('copilot')
    assert caps == {'provider': 'copilot', 'vision': False, 'nativeSkills': True, 'mode': 'sdk'}
    assert AgentService(_Ai(CLICK), PromptCatalog()).capabilities('gemini')['mode'] == 'api'


# ---------- gateway ----------

class _CopilotHttp:
    def __init__(self):
        self.calls = []

    def send_prompt(self, prompt, github_token=None, preferred_model=None):
        self.calls.append({'prompt': prompt})
        return '{"thought": "t", "action": "done"}'


class _CopilotSdk(_CopilotHttp):
    supports_images = True
    supports_native_skills = True

    def send_prompt(self, prompt, github_token=None, preferred_model=None, images=None, skills=None):
        self.calls.append({'images': images, 'skills': skills})
        return '{"thought": "t", "action": "done"}'


def test_gateway_capacidades_por_provedor_e_modo_do_copilot():
    http, sdk = ProviderAiGateway(_CopilotHttp()), ProviderAiGateway(_CopilotSdk())
    assert http.supports_vision('gemini') and not http.supports_vision('groq')
    assert not http.supports_vision('copilot') and not http.supports_native_skills('copilot') and http.copilot_mode() == 'http-direct'
    assert sdk.supports_vision('copilot') and sdk.supports_native_skills('copilot') and sdk.copilot_mode() == 'sdk'
    assert not sdk.supports_native_skills('gemini')


def test_gateway_copilot_entrega_imagem_e_skills_so_no_sdk():
    image = {'mimeType': 'image/png', 'data': 'AAAA'}
    sdk_backend, http_backend = _CopilotSdk(), _CopilotHttp()
    assert ProviderAiGateway(sdk_backend).agent_json_prompt('copilot', {}, 'p', [image], [SKILL])['action'] == 'done'
    assert sdk_backend.calls[0] == {'images': [image], 'skills': [SKILL]}
    ProviderAiGateway(http_backend).agent_json_prompt('copilot', {}, 'p', [image], [SKILL])  # nao quebra sem kwargs
    assert http_backend.calls == [{'prompt': 'p'}]


def test_gateway_gemini_anexa_a_imagem_como_inline_data(monkeypatch):
    from src.generation.infrastructure.providers import gemini

    sent = {}

    class Resp:
        ok = True

        def json(self):
            return {'candidates': [{'content': {'parts': [{'text': '{"thought": "t", "action": "done"}'}]}}]}

    def fake_post(url, params=None, json=None, timeout=None):
        sent['payload'] = json
        return Resp()

    monkeypatch.setattr(gemini.requests, 'post', fake_post)
    ProviderAiGateway(_CopilotHttp()).agent_json_prompt(
        'gemini', {'geminiKey': 'k'}, 'prompt', [{'mimeType': 'image/jpeg', 'data': 'QUJD'}])
    parts = sent['payload']['contents'][0]['parts']
    assert parts[0] == {'text': 'prompt'} and parts[1] == {'inline_data': {'mime_type': 'image/jpeg', 'data': 'QUJD'}}


# ---------- skills nativas (arquivos) e anexos do SDK ----------

def test_skills_directory_cria_skill_md_com_frontmatter_e_limpa():
    with skills_directory([SKILL, {'name': 'login', 'description': 'diz "ola"', 'content': 'Passos'}]) as root:
        text = open(os.path.join(root, 'dados-br', 'SKILL.md'), encoding='utf-8').read()
        assert text.startswith('---\nname: dados-br\ndescription: "Dados de teste brasileiros"\n---')
        assert text.rstrip().endswith('Use CPFs de teste validos.')
        assert "diz 'ola'" in open(os.path.join(root, 'login', 'SKILL.md'), encoding='utf-8').read()
        kept = root
    assert not os.path.exists(kept)
    with skills_directory([]) as nothing:
        assert nothing is None
    assert render_skill_markdown(SKILL).count('---') == 2


def test_sdk_converte_imagens_em_anexos_blob():
    assert copilot_sdk._blob_attachments(None) == []
    assert copilot_sdk._blob_attachments([{'mimeType': 'image/png', 'data': 'AAAA'}]) == [
        {'type': 'blob', 'data': 'AAAA', 'mimeType': 'image/png', 'displayName': 'tela-1'}]


def test_sdk_passa_imagens_e_diretorio_de_skills_e_apaga_depois(monkeypatch):
    seen = {}

    async def fake_ask(token, prompt, model, timeout_s, images=None, skills_dir=None):
        seen.update(images=images, files=sorted(os.listdir(skills_dir)) if skills_dir else None, dir=skills_dir)
        return '{"ok": true}'

    monkeypatch.setattr(copilot_sdk, '_ask', fake_ask)
    monkeypatch.setattr(copilot_sdk, '_acquire_copilot_slot', lambda: None)
    monkeypatch.setattr(copilot_sdk, '_release_copilot_slot', lambda: None)
    out = copilot_sdk.send_prompt_to_copilot_sdk(
        'p', github_token='gho_x', images=[{'mimeType': 'image/png', 'data': 'AAAA'}], skills=[SKILL])
    assert out == '{"ok": true}' and seen['files'] == ['dados-br'] and seen['images']
    assert not os.path.exists(seen['dir'])


# ---------- rota ----------

def _client(monkeypatch, service):
    from src.generation.interface import routes

    monkeypatch.setattr(routes, 'agent_service', service)
    app = Flask(__name__)
    app.register_blueprint(routes.scenario_routes)
    return app.test_client()


def _body(**extra):
    return {'selectedAi': 'gemini', 'context': CONTEXT, 'observation': OBSERVATION, 'history': [], 'skills': [], **extra}


def test_rota_step_ok_e_400(monkeypatch):
    client = _client(monkeypatch, AgentService(_Ai(CLICK), PromptCatalog()))
    ok = client.post('/api/agent/step', json=_body())
    assert ok.status_code == 200 and ok.get_json()['step']['action'] == 'click' and ok.get_json()['success'] is True
    assert client.post('/api/agent/step', json={'selectedAi': 'gemini'}).status_code == 400
    bad_skill = client.post('/api/agent/step', json=_body(skills=[{'name': 'Ruim'}]))
    assert bad_skill.status_code == 400 and bad_skill.get_json()['error']['code'] == 'INVALID_BODY'


def test_rota_step_classifica_erro_do_provedor_e_resposta_invalida(monkeypatch):
    class Boom(_Ai):
        def agent_json_prompt(self, *args, **kwargs):
            raise RuntimeError('falha do provedor')

    resp = _client(monkeypatch, AgentService(Boom(CLICK), PromptCatalog())).post('/api/agent/step', json=_body())
    assert resp.status_code >= 400 and resp.get_json()['success'] is False
    invalid = _client(monkeypatch, AgentService(_Ai({'thought': 't', 'action': 'teleport'}), PromptCatalog())).post(
        '/api/agent/step', json=_body())
    assert invalid.status_code >= 400 and invalid.get_json()['success'] is False


def test_rota_step_exige_sessao_github_para_copilot(monkeypatch):
    class Never(_Ai):
        def agent_json_prompt(self, *args, **kwargs):
            raise AssertionError('nao deveria chamar a IA sem sessao')

    resp = _client(monkeypatch, AgentService(Never(CLICK), PromptCatalog())).post(
        '/api/agent/step', json=_body(selectedAi='copilot'))
    assert resp.status_code in (401, 403)


def test_rota_capabilities(monkeypatch):
    client = _client(monkeypatch, AgentService(_Ai(CLICK, vision=False), PromptCatalog()))
    data = client.get('/api/agent/capabilities?selectedAi=copilot').get_json()
    assert data == {'success': True, 'provider': 'copilot', 'vision': False, 'nativeSkills': True, 'mode': 'sdk'}
    assert client.get('/api/agent/capabilities').get_json()['provider'] == 'gemini'


def _el(i, **kw):
    base = {"id": i, "tag": "input", "role": "textbox", "type": "text", "name": f"c{i}", "value": "", "checked": None,
            "disabled": False, "required": False, "secret": False, "href": ""}
    base.update(kw)
    return base


def test_fill_form_mantem_campos_validos_e_descarta_secretos_e_inexistentes():
    from src.generation.domain.agent_step import normalize_step
    elements = [_el(1), _el(2, tag="select", role="combobox"), _el(3, secret=True), _el(4, disabled=True)]
    step = normalize_step({"thought": "t", "action": "fill_form", "fields": [
        {"target": 1, "action": "type", "text": "{{gerar:cpf}}"},
        {"target": 2, "action": "select", "value": "SP"},
        {"target": 3, "action": "type", "text": "x"},
        {"target": 4, "action": "type", "text": "x"},
        {"target": 99, "action": "type", "text": "x"},
        {"target": 2, "action": "select"},
    ]}, elements)
    assert step["action"] == "fill_form"
    assert [f["target"] for f in step["fields"]] == [1, 2]
    assert step["fields"][0]["text"] == "{{gerar:cpf}}"


def test_fill_form_sem_campo_valido_pede_ajuda():
    from src.generation.domain.agent_step import normalize_step
    step = normalize_step({"thought": "t", "action": "fill_form", "fields": [{"target": 9, "text": "a"}]}, [_el(1)])
    assert step["action"] == "ask_human"


def test_observacao_traz_area_dialogo_titulos_e_trilha_e_o_prompt_mostra():
    obs = prepare_observation({
        'url': 'https://x.com/contratos', 'title': 'Contratos', 'dialog': 'Novo contrato',
        'headings': ['Contratos', ' ', 'Lista'], 'text': 't',
        'trail': [{'url': 'https://x.com/', 'title': 'Home'}, {'url': ''}, 'x'],
        'elements': [
            {'id': 1, 'tag': 'a', 'name': 'Contratos', 'area': 'menu', 'expanded': False, 'current': True, 'href': '/contratos'},
            {'id': 2, 'tag': 'button', 'name': 'Salvar', 'area': 'invalida'},
        ],
    })
    assert obs['dialog'] == 'Novo contrato' and obs['headings'] == ['Contratos', 'Lista']
    assert obs['trail'] == [{'url': 'https://x.com/', 'title': 'Home'}]
    assert obs['elements'][0]['area'] == 'menu' and obs['elements'][0]['expanded'] is False and obs['elements'][0]['current']
    assert obs['elements'][1]['area'] == '' and obs['elements'][1]['expanded'] is None

    prompt = PromptCatalog().build_agent_step_prompt(
        prepare_agent_context(CONTEXT), {k: v for k, v in obs.items() if k != 'screenshot'}, [],
        [{'name': 'fluxos-ecos', 'description': 'Rotas do ECOS', 'content': 'Abra /contratos'}], False,
    )
    assert 'DIALOGO ABERTO: «Novo contrato»' in prompt
    assert 'Titulos da tela: Contratos | Lista' in prompt
    assert 'Caminho percorrido' in prompt and 'https://x.com/ — Home' in prompt
    assert 'expandido: nao | (atual) | area: menu | link: /contratos' in prompt
    assert 'COMO USAR AS SKILLS' in prompt and 'COMO SE ORIENTAR NA PAGINA' in prompt
    sem = PromptCatalog().build_agent_step_prompt(
        prepare_agent_context(CONTEXT), {k: v for k, v in prepare_observation(OBSERVATION).items() if k != 'screenshot'}, [], [], False,
    )
    assert 'DIALOGO ABERTO: «' not in sem and 'Caminho percorrido' not in sem and 'COMO USAR AS SKILLS' not in sem
