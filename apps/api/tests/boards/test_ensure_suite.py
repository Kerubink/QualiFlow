import pytest

from src.boards.infrastructure.azure import test_runs


def test_sem_pontos_cria_suite_de_requisito_e_resolve_de_novo(monkeypatch):
    chamadas = []
    respostas = iter([[], [{'testCaseId': 10, 'pointId': 1, 'planId': 5, 'suiteId': 9}]])
    monkeypatch.setattr(test_runs, '_find_test_points', lambda *a: next(respostas))
    monkeypatch.setattr(
        test_runs, 'ensure_requirement_suite', lambda *a: chamadas.append(a)
    )

    result = test_runs.get_test_points_for_test_cases('t', 'org', 'proj', [10], work_item_id=21081)

    assert chamadas == [('t', 'org', 'proj', 21081)]
    assert result[0]['pointId'] == 1


def test_com_pontos_ou_sem_work_item_nao_cria_suite(monkeypatch):
    monkeypatch.setattr(test_runs, '_find_test_points', lambda *a: [])
    monkeypatch.setattr(
        test_runs, 'ensure_requirement_suite', lambda *a: pytest.fail('nao deveria criar')
    )
    assert test_runs.get_test_points_for_test_cases('t', 'org', 'proj', [10]) == []

    monkeypatch.setattr(test_runs, '_find_test_points', lambda *a: [{'pointId': 1}])
    assert test_runs.get_test_points_for_test_cases('t', 'org', 'proj', [10], 21081) == [{'pointId': 1}]


class _Resp:
    def __init__(self, data, ok=True, status_code=200):
        self._data, self.ok, self.status_code, self.text = data, ok, status_code, 'x'

    def json(self):
        return self._data


def test_ensure_requirement_suite_usa_plano_mais_recente(monkeypatch):
    plans = {'value': [{'id': 3, 'rootSuite': {'id': 30}}, {'id': 7, 'rootSuite': {'id': 70}}]}
    monkeypatch.setattr(test_runs.requests, 'get', lambda *a, **k: _Resp(plans))
    enviado = {}

    def fake_post(url, headers=None, json=None, timeout=None):
        enviado.update(url=url, body=json)
        return _Resp({'id': 99})

    monkeypatch.setattr(test_runs.requests, 'post', fake_post)

    out = test_runs.ensure_requirement_suite('t', 'https://o', 'P', '21081')

    assert '/Plans/7/suites' in enviado['url']
    assert enviado['body'] == {
        'suiteType': 'requirementTestSuite', 'requirementId': 21081, 'parentSuite': {'id': 70}
    }
    assert out == {'planId': 7, 'suiteId': 99}
