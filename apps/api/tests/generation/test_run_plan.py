import pytest
from flask import Flask

from src.generation.application.agent_service import AgentService
from src.generation.application.generation_service import GenerationService
from src.generation.domain import run_plan as rp
from src.generation.domain.agent_step import normalize_step, prepare_agent_context, prepare_skill_index
from src.generation.infrastructure import prompt_registry
from src.generation.infrastructure.prompts import PromptCatalog

CASES = [
    {'id': 1, 'title': 'Excluir cliente', 'steps': [{'action': 'Clicar em excluir', 'expected': 'Cliente removido'}]},
    {'id': 2, 'title': 'Login valido', 'steps': [{'action': 'Entrar', 'expected': 'Home'}]},
    {'id': 3, 'title': 'Criar cliente', 'steps': []},
]


def test_prepare_cases_valida_entrada():
    out = rp.prepare_cases(CASES)
    assert [c['id'] for c in out] == ['1', '2', '3'] and out[0]['steps'][0]['action'] == 'Clicar em excluir'
    for ruim in (None, [], ['x'], [{'title': 'sem id'}], [{'id': 1}, {'id': 1}], [{'id': i} for i in range(rp.MAX_CASES + 1)]):
        with pytest.raises(ValueError):
            rp.prepare_cases(ruim)


def test_normalize_plan_nunca_perde_nem_duplica_ct_e_reune_grupos():
    cases = rp.prepare_cases(CASES)
    parsed = {'summary': 's', 'strategy': ['dica', ' '], 'order': [
        {'id': 2, 'group': 'Login', 'reason': 'acesso', 'risk': 'xx'},
        {'id': 'zzz', 'group': 'Fantasma'},
        {'id': 3, 'group': 'Clientes', 'route': '/clientes', 'reset_state': True},
        {'id': 2, 'group': 'Login'},
        {'id': 1, 'group': 'clientes', 'risk': 'destructive'},
    ]}
    plan = rp.normalize_plan(parsed, cases)
    assert [e['id'] for e in plan['order']] == ['2', '3', '1']
    assert plan['order'][0]['risk'] == 'none' and plan['order'][1]['resetState'] is True
    assert plan['order'][1]['route'] == '/clientes' and plan['order'][2]['risk'] == 'destructive'
    assert [g['name'] for g in plan['groups']] == ['Login', 'Clientes'] and plan['groups'][1]['ids'] == ['3', '1']
    assert plan['strategy'] == ['dica']


def test_normalize_plan_ct_esquecido_vai_para_outros_no_fim():
    plan = rp.normalize_plan({'summary': '', 'strategy': [], 'order': [{'id': 3, 'group': 'A'}]}, rp.prepare_cases(CASES))
    assert [e['id'] for e in plan['order']] == ['3', '1', '2']
    assert plan['order'][1]['group'] == rp.DEFAULT_GROUP


def test_schema_example_do_plano_e_valido():
    example = prompt_registry.schema_example('run_plan.schema.json')
    prompt_registry.validate_against_schema('run_plan.schema.json', example)


def test_prompt_do_plano_traz_cts_card_e_observacoes():
    prompt = PromptCatalog().build_run_plan_prompt(
        rp.prepare_work_item({'id': 9, 'title': 'Cadastro'}), rp.prepare_cases(CASES), 'usar perfil admin')
    for trecho in ('[1] Excluir cliente', 'Clicar em excluir => Cliente removido', 'ID: 9 - Cadastro', 'usar perfil admin', 'MODULO/TELA'.lower()):
        assert trecho.lower() in prompt.lower(), trecho


class _Ai:
    def __init__(self, reply):
        self.reply = reply

    def json_prompt(self, *args, **kwargs):
        return self.reply


def test_servico_plan_run_order_aplica_normalizacao():
    reply = {'summary': 's', 'strategy': [], 'order': [{'id': '2', 'group': 'Login', 'reason': 'r'}]}
    plan = GenerationService(_Ai(reply), PromptCatalog()).plan_run_order('gemini', {}, {'id': 1}, CASES)
    assert [e['id'] for e in plan['order']] == ['2', '1', '3']
    with pytest.raises(ValueError):
        GenerationService(_Ai(reply), PromptCatalog()).plan_run_order('gemini', {}, {}, [])


def test_rota_run_plan(monkeypatch):
    from src.generation.interface import routes

    monkeypatch.setattr(routes.generation_service, 'plan_run_order', lambda *a, **k: {'order': [], 'groups': []})
    monkeypatch.setattr(routes, '_resolve_github_token', lambda ai: (None, None))
    app = Flask(__name__)
    app.register_blueprint(routes.scenario_routes)
    ok = app.test_client().post('/api/run/plan', json={'selectedAi': 'gemini', 'cases': CASES})
    assert ok.status_code == 200 and ok.get_json()['plan'] == {'order': [], 'groups': []}

    def invalido(*a, **k):
        raise ValueError('lista vazia')

    monkeypatch.setattr(routes.generation_service, 'plan_run_order', invalido)
    ruim = app.test_client().post('/api/run/plan', json={'selectedAi': 'gemini'})
    assert ruim.status_code == 400 and ruim.get_json()['error']['code'] == 'INVALID_BODY'


# ---------- agente: plano da bateria e indice de skills ----------

PLAN = {'group': 'Clientes', 'route': '/clientes', 'reason': 'cria antes de consultar', 'risk': 'destructive',
        'resetState': True, 'previousGroup': 'Login', 'nextGroup': 'Pedidos', 'positionInGroup': '1/2', 'strategy': ['reuse o cliente']}
CTX = {'workItem': {'id': 1, 'title': 'Card'}, 'testCase': {'id': 5, 'title': 'CT', 'steps': [], 'currentStepOrder': 1}, 'plan': PLAN}
OBS = {'url': 'http://app/', 'title': 'Home', 'text': 't', 'elements': [{'id': 1, 'tag': 'button', 'name': 'Ok'}]}


def _prompt(context=CTX, index=()):
    from src.generation.domain.agent_step import prepare_observation
    return PromptCatalog().build_agent_step_prompt(
        prepare_agent_context(context), prepare_observation(OBS), [], [], False, list(index))


def test_contexto_do_agente_traz_plano_e_prompt_o_exibe():
    assert prepare_agent_context(CTX)['run_plan']['group'] == 'Clientes'
    prompt = _prompt()
    for trecho in ('PLANO DA BATERIA', 'Clientes', '/clientes', 'ESTADO LIMPO', 'Login', 'Pedidos', 'reuse o cliente', 'destructive'):
        assert trecho in prompt, trecho


def test_sem_plano_prompt_nao_tem_bloco():
    contexto = {k: v for k, v in CTX.items() if k != 'plan'}
    assert prepare_agent_context(contexto)['run_plan'] is None
    assert 'PLANO DA BATERIA' not in _prompt(contexto)


def test_indice_de_skills_so_valido_e_sem_repetidos():
    out = prepare_skill_index([{'name': 'login-ecos', 'description': 'Login'}, {'name': 'login-ecos', 'description': 'x'},
                               {'name': 'Ruim', 'description': 'x'}, {'name': 'sem-desc', 'description': ''}, 'x'])
    assert out == [{'name': 'login-ecos', 'description': 'Login'}]
    assert 'INDICE DE SKILLS (outras' not in _prompt()
    assert '- login-ecos: Login' in _prompt(index=out) and 'load_skill' in _prompt(index=out)


def test_load_skill_so_aceita_nome_do_indice():
    ok = normalize_step({'thought': 't', 'action': 'load_skill', 'value': 'login-ecos'}, [], {'login-ecos'})
    assert ok['action'] == 'load_skill' and ok['value'] == 'login-ecos'
    for parsed in ({'thought': 't', 'action': 'load_skill', 'value': 'outra'}, {'thought': 't', 'action': 'load_skill'}):
        assert normalize_step(parsed, [], {'login-ecos'})['action'] == 'ask_human'


def test_servico_do_agente_nao_repete_no_indice_skill_ja_enviada():
    visto = {}

    class Prompts(PromptCatalog):
        def build_agent_step_prompt(self, context, observation, history, skills, has_image, skill_index=None):
            visto['index'] = skill_index
            return super().build_agent_step_prompt(context, observation, history, skills, has_image, skill_index)

    class Ai:
        def supports_vision(self, _):
            return False

        def agent_json_prompt(self, *a, **k):
            return {'thought': 't', 'action': 'load_skill', 'value': 'outra-skill'}

    skill = {'name': 'enviada', 'description': 'd', 'content': 'c'}
    index = [{'name': 'enviada', 'description': 'd'}, {'name': 'outra-skill', 'description': 'd2'}]
    step = AgentService(Ai(), Prompts()).agent_step('gemini', {}, CTX, OBS, [], [skill], skill_index=index)
    assert visto['index'] == [{'name': 'outra-skill', 'description': 'd2'}]
    assert step['action'] == 'load_skill' and step['value'] == 'outra-skill'
