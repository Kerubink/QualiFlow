import pytest
from flask import Flask

from src.generation.application.generation_service import GenerationService
from src.generation.domain import deploy_validation as dv
from src.generation.infrastructure import prompt_registry
from src.generation.infrastructure.prompts import PromptCatalog

CARD = {'id': 123, 'title': 'Filtro de pedidos', 'type': 'PBI', 'description': 'desc', 'acceptance_criteria': 'CA1'}


def _check(status='pending', priority='medium', **extra):
    return {'id': 'c1', 'card_ref': '123', 'title': 't', 'category': 'funcional', 'priority': priority,
            'expected': 'e', 'status': status, 'notes': '', 'evidence_count': 0, 'bug_ids': [], **extra}


def test_prepare_cards_aceita_card_sem_id_e_valida_entrada():
    out = dv.prepare_cards([CARD, {'title': 'So texto'}])
    assert out[0]['ref'] == '123' and out[1]['ref'] == 'T2' and out[1]['description'] == '(vazio)'
    for ruim in ([], ['x'], [{'id': 1}], [dict(CARD)] * (dv.MAX_CARDS + 1)):
        with pytest.raises(ValueError):
            dv.prepare_cards(ruim)


def test_normalize_environment():
    assert dv.normalize_environment(' HML ') == 'hml'
    with pytest.raises(ValueError):
        dv.normalize_environment('staging')


def test_normalize_plan_corrige_enums_ids_e_card_desconhecido():
    cards = dv.prepare_cards([CARD])
    parsed = {'summary': 's', 'preconditions': ['p', ' '], 'risks': [], 'checks': [
        {'card_id': 123, 'title': 'a', 'category': 'xpto', 'priority': 'URGENT', 'steps': ['1', ''], 'expected': 'ok'},
        {'card_id': 'zzz', 'title': 'b', 'category': 'smoke', 'priority': 'critical', 'steps': [], 'expected': 'ok'},
        {'card_id': None, 'title': '', 'expected': 'x'},
    ]}
    plan = dv.normalize_plan(parsed, cards)
    assert [c['id'] for c in plan['checks']] == ['c1', 'c2']
    assert plan['checks'][0]['cardRef'] == '123' and plan['checks'][0]['category'] == 'funcional'
    assert plan['checks'][0]['priority'] == 'medium' and plan['checks'][0]['steps'] == ['1']
    assert plan['checks'][1]['cardRef'] == 'geral' and plan['preconditions'] == ['p']
    with pytest.raises(ValueError):
        dv.normalize_plan({'checks': []}, cards)


@pytest.mark.parametrize('checks,verdict', [
    ([_check()], 'inconclusive'),
    ([_check('passed'), _check('skipped')], 'approved'),
    ([_check('passed'), _check('failed', 'low')], 'approved_with_caveats'),
    ([_check('passed'), _check('pending')], 'approved_with_caveats'),
    ([_check('passed'), _check('blocked', 'medium')], 'approved_with_caveats'),
    ([_check('passed'), _check('failed', 'high')], 'rejected'),
    ([_check('blocked', 'critical')], 'rejected'),
])
def test_suggest_verdict(checks, verdict):
    assert dv.suggest_verdict(checks)[0] == verdict


def test_normalize_report_nunca_e_mais_brando_que_as_regras():
    checks = [_check('passed'), _check('failed', 'critical')]
    brando = {'verdict': 'approved', 'executive_summary': 's', 'findings': [], 'risks': [], 'recommendations': [],
              'rollback_advice': ''}
    assert dv.normalize_report(brando, checks)['verdict'] == 'rejected'
    rigido = dict(brando, verdict='rejected')
    assert dv.normalize_report(rigido, [_check('passed')])['verdict'] == 'rejected'  # IA pode ser mais rigida
    invalido = dv.normalize_report(dict(brando, verdict='??'), [_check('passed')])
    assert invalido['verdict'] == 'approved'


def test_prepare_messages_exige_ultima_do_qa():
    with pytest.raises(ValueError):
        dv.prepare_messages([])
    with pytest.raises(ValueError):
        dv.prepare_messages([{'role': 'assistant', 'text': 'oi'}])
    assert dv.prepare_messages([{'role': 'user', 'text': 'oi'}]) == [{'role': 'user', 'text': 'oi'}]


def test_prompts_renderizam_com_ambiente_e_dados():
    cat = PromptCatalog()
    prd = cat.build_deploy_plan_prompt('prd', dv.prepare_cards([CARD]), 'foco no filtro')
    assert 'PRODUCAO' in prd and '[123]' in prd and 'foco no filtro' in prd and 'CA1' in prd
    hml = cat.build_deploy_plan_prompt('hml', dv.prepare_cards([CARD]), '')
    assert 'HOMOLOGACAO' in hml and 'PRODUCAO: validacao' not in hml
    session = dv.prepare_session({'environment': 'hml', 'cards': [{'ref': '123', 'title': 'Filtro'}],
                                  'checks': [{'id': 'c1', 'title': 'Filtrar', 'status': 'failed', 'priority': 'high',
                                              'notes': 'quebrou', 'bugIds': [77]}]})
    rep = cat.build_deploy_report_prompt(session, dv.summarize(session['checks']), 'rejected', ['motivo'], '')
    assert 'rejected' in rep and 'quebrou' in rep and 'Bugs: 77' in rep
    ctx = dv.prepare_chat_context({'session': {'environment': 'prd', 'checks': [{'id': 'c1', 'title': 'X'}]},
                                   'focusCheckId': 'c1'})
    chat = cat.build_deploy_assistant_prompt(ctx, [{'role': 'user', 'text': 'isso e bug?'}])
    assert 'ITEM EM FOCO' in chat and 'PRODUCAO' in chat and 'isso e bug?' in chat


class _Ai:
    def __init__(self, response):
        self.response = response

    def json_prompt(self, *args):
        return self.response

    def text_prompt(self, *args):
        return self.response


def test_servico_plano_e_relatorio():
    plan = prompt_registry.schema_example('deploy_plan.schema.json')
    plan['checks'][0]['card_id'] = '123'
    out = GenerationService(_Ai(plan), PromptCatalog()).plan_deploy_validation('gemini', {}, 'hml', [CARD], '')
    assert out['checks'][0]['cardRef'] == '123' and out['checks'][1]['cardRef'] == 'geral'

    with pytest.raises(RuntimeError, match='invalid_json_response'):
        GenerationService(_Ai({'checks': []}), PromptCatalog()).plan_deploy_validation('gemini', {}, 'hml', [CARD], '')

    report = prompt_registry.schema_example('deploy_report.schema.json')
    session = {'environment': 'hml', 'checks': [{'id': 'c1', 'title': 't', 'status': 'failed', 'priority': 'critical'}]}
    final = GenerationService(_Ai(report), PromptCatalog()).report_deploy_validation('gemini', {}, session)
    assert final['verdict'] == 'rejected' and final['suggestedVerdict'] == 'rejected'
    with pytest.raises(ValueError):
        GenerationService(_Ai(report), PromptCatalog()).report_deploy_validation('gemini', {}, {})


def test_servico_assistente():
    svc = GenerationService(_Ai(' use o console '), PromptCatalog())
    reply = svc.deploy_assistant_reply('gemini', {}, {'session': {'checks': []}}, [{'role': 'user', 'text': 'oi'}])
    assert reply == 'use o console'
    with pytest.raises(RuntimeError):
        GenerationService(_Ai(''), PromptCatalog()).deploy_assistant_reply('gemini', {}, {}, [{'role': 'user', 'text': 'oi'}])


def test_rotas_deploy(monkeypatch):
    from src.generation.interface import routes

    class Svc:
        def plan_deploy_validation(self, ai, settings, environment, cards, notes, github_token=None):
            if not cards:
                raise ValueError('sem cards')
            return {'checks': []}

        def report_deploy_validation(self, ai, settings, session, qa_verdict=None, github_token=None):
            return {'verdict': 'approved'}

        def deploy_assistant_reply(self, ai, settings, context, messages, github_token=None):
            return 'ok'

    monkeypatch.setattr(routes, 'generation_service', Svc())
    app = Flask(__name__)
    app.register_blueprint(routes.scenario_routes)
    c = app.test_client()
    assert c.post('/api/deploy/plan', json={'selectedAi': 'gemini'}).status_code == 400
    assert c.post('/api/deploy/plan', json={'selectedAi': 'gemini', 'cards': [{}]}).get_json()['plan'] == {'checks': []}
    assert c.post('/api/deploy/report', json={'selectedAi': 'gemini'}).get_json()['report']['verdict'] == 'approved'
    assert c.post('/api/deploy/assistant', json={'selectedAi': 'gemini'}).get_json()['reply'] == 'ok'
