import pytest
from flask import Flask

from src.generation.application.generation_service import GenerationService
from src.generation.domain.estimation import (
    SCALE, normalize_estimates, prepare_cards, prepare_reference, snap_to_scale,
)
from src.generation.infrastructure import prompt_registry
from src.generation.infrastructure.prompts import PromptCatalog

CARD = {'id': 10, 'title': 'Cadastro', 'type': 'Product Backlog Item', 'description': 'desc',
        'acceptance_criteria': 'CA1', 'existing_test_count': 2, 'technical_detail': 'POST /x'}


def test_prepare_cards_valida_entrada_e_limites():
    with pytest.raises(ValueError):
        prepare_cards([])
    with pytest.raises(ValueError):
        prepare_cards(['x'])
    with pytest.raises(ValueError):
        prepare_cards([dict(CARD, id=i) for i in range(9)])
    vazio = prepare_cards([{'id': 1}])[0]
    assert vazio['description'] == '(vazio)' and vazio['acceptance_criteria'] == '(vazio)'


def test_snap_to_scale_usa_o_valor_mais_proximo_e_o_maior_no_empate():
    assert snap_to_scale(4) == 5      # 3 e 5 empatam: o maior
    assert snap_to_scale(6) == 5
    assert snap_to_scale(100) == 21 and snap_to_scale(0) == 1
    assert snap_to_scale('x') is None
    assert all(snap_to_scale(v) == v for v in SCALE)


def test_normalize_estimates_descarta_ids_nao_pedidos_e_duplicados():
    prepared = prepare_cards([CARD])
    parsed = {'estimates': [
        {'id': 10, 'story_points': 4, 'confidence': 'huge', 'estimated_test_cases': -1, 'test_effort_hours': 2.5,
         'rationale': 'r', 'risks': ['a', ' ']},
        {'id': 10, 'story_points': 8, 'confidence': 'high', 'estimated_test_cases': 1, 'test_effort_hours': 1,
         'rationale': 'r', 'risks': []},
        {'id': 99, 'story_points': 3, 'confidence': 'high', 'estimated_test_cases': 1, 'test_effort_hours': 1,
         'rationale': 'r', 'risks': []},
    ]}
    out = normalize_estimates(parsed, prepared)
    assert len(out) == 1
    assert out[0]['storyPoints'] == 5 and out[0]['confidence'] == 'low'
    assert out[0]['estimatedTestCases'] is None and out[0]['testEffortHours'] == 2.5 and out[0]['risks'] == ['a']


def test_prompt_renderiza_cards_referencia_e_escala():
    prompt = PromptCatalog().build_sprint_estimate_prompt(
        prepare_cards([CARD]), prepare_reference([{'id': 1, 'title': 'Ref', 'type': 'Bug', 'story_points': 3}])
    )
    assert '#10' in prompt and 'POST /x' in prompt and 'CA1' in prompt
    assert 'CARDS JA PONTUADOS' in prompt and '#1 [Bug] Ref -> 3 pts' in prompt
    assert '1, 2, 3, 5, 8, 13, 21' in prompt
    sem_ref = PromptCatalog().build_sprint_estimate_prompt(prepare_cards([CARD]), [])
    assert 'CARDS JA PONTUADOS' not in sem_ref and 'Nao ha cards ja pontuados' in sem_ref


class _Ai:
    def __init__(self, response):
        self.response = response

    def json_prompt(self, *args):
        return self.response


def test_servico_valida_o_schema_e_devolve_as_sugestoes():
    ok = prompt_registry.schema_example('sprint_estimate.schema.json')
    ok['estimates'][0]['id'] = 10
    service = GenerationService(_Ai(ok), PromptCatalog())
    out = service.suggest_story_points('gemini', {}, [CARD], [])
    assert out[0]['id'] == 10 and out[0]['storyPoints'] == 5

    ruim = GenerationService(_Ai({'estimates': [{'id': 10}]}), PromptCatalog())
    with pytest.raises(RuntimeError, match='invalid_json_response'):
        ruim.suggest_story_points('gemini', {}, [CARD], [])


def test_rota_suggest(monkeypatch):
    from src.generation.interface import routes

    class Svc:
        def suggest_story_points(self, selected_ai, ai_settings, cards, reference, github_token=None):
            if not cards:
                raise ValueError("Envie ao menos um card em 'cards'.")
            return [{'id': 1, 'storyPoints': 3}]

    monkeypatch.setattr(routes, 'generation_service', Svc())
    app = Flask(__name__)
    app.register_blueprint(routes.scenario_routes)
    client = app.test_client()

    assert client.post('/api/estimates/suggest', json={'selectedAi': 'gemini'}).status_code == 400
    ok = client.post('/api/estimates/suggest', json={'selectedAi': 'gemini', 'cards': [{'id': 1}]})
    assert ok.status_code == 200 and ok.get_json()['estimates'][0]['storyPoints'] == 3
