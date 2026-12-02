import pytest
from flask import Flask

from src.generation.application.generation_service import GenerationService
from src.generation.domain.failure_report import normalize_report, prepare_failures
from src.generation.infrastructure import prompt_registry
from src.generation.infrastructure.prompts import PromptCatalog

FAILURE = {
    'testCaseId': 19835, 'title': 'INT - Validar API', 'failedStepOrder': 2, 'actual': 'erro 500',
    'steps': [{'order': 1, 'action': 'Abrir tela', 'expected': 'abre', 'outcome': 'Passed'},
              {'order': 2, 'action': 'Salvar', 'expected': 'salva', 'outcome': 'Failed'}],
    'console': 'POST /api 500',
}
WORK_ITEM = {'id': 21081, 'title': 'PBI', 'description': 'd', 'acceptanceCriteria': 'c'}


def _prompt(kind, failures):
    return PromptCatalog().build_failure_report_prompt(
        kind, {'id': 1, 'title': 't', 'description': 'd', 'acceptance_criteria': 'c'},
        prepare_failures(failures), consolidated=len(failures) > 1,
    )


def test_prompt_renderiza_bug_fix_e_consolidado():
    assert 'bugs' in _prompt('bug', [FAILURE])
    fix = _prompt('fix', [FAILURE])
    assert 'fixes' in fix and 'filha do PBI' in fix and 'CT #19835' in fix and 'POST /api 500' in fix
    assert 'UM unico fix' in _prompt('fix', [FAILURE, FAILURE])


def test_prepare_failures_valida_entrada():
    with pytest.raises(ValueError):
        prepare_failures([])
    with pytest.raises(ValueError):
        prepare_failures(['x'])
    assert prepare_failures([{'testCaseId': 1}])[0]['actual'] == '(nao informado)'


def test_normalize_report_corrige_severidade_invalida():
    out = normalize_report({'title': 'T', 'severity': 'xx', 'found_behavior': 'a', 'expected_behavior': 'b',
                            'technical_details': '', 'repro_steps': ['1', ' ', '2']})
    assert out['severity'] == 'medium' and out['reproSteps'] == ['1', '2']


class _Ai:
    def __init__(self, response):
        self.response, self.calls = response, []

    def json_prompt(self, *args):
        self.calls.append(args)
        return self.response


def test_servico_valida_o_schema_e_devolve_o_rascunho():
    ok = dict(prompt_registry.schema_example('failure_report.schema.json'), severity='high')
    service = GenerationService(_Ai(ok), PromptCatalog())
    report = service.draft_failure_report('gemini', {}, 'fix', WORK_ITEM, [FAILURE])
    assert report['severity'] == 'high' and report['reproSteps']

    ruim = GenerationService(_Ai({'title': 'x'}), PromptCatalog())
    with pytest.raises(RuntimeError, match='invalid_json_response'):
        ruim.draft_failure_report('gemini', {}, 'bug', WORK_ITEM, [FAILURE])


def test_rota_draft(monkeypatch):
    from src.generation.interface import routes

    class Svc:
        def draft_failure_report(self, selected_ai, ai_settings, kind, work_item, failures, github_token=None):
            if not failures:
                raise ValueError('Envie ao menos uma falha em \'failures\'.')
            return {'title': 'T'}

    monkeypatch.setattr(routes, 'generation_service', Svc())
    app = Flask(__name__)
    app.register_blueprint(routes.scenario_routes)
    client = app.test_client()

    assert client.post('/api/failures/draft', json={'kind': 'x'}).status_code == 400
    ok = client.post('/api/failures/draft', json={'kind': 'fix', 'selectedAi': 'gemini', 'failures': [FAILURE]})
    assert ok.get_json() == {'success': True, 'report': {'title': 'T'}}
    assert client.post('/api/failures/draft', json={'kind': 'bug', 'selectedAi': 'gemini'}).status_code == 400
