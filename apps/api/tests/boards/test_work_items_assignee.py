import pytest

from src.boards.infrastructure.azure import work_items


class _Resp:
    def __init__(self, ok):
        self.ok = ok


def test_troca_responsavel_e_reporta_falhas(monkeypatch):
    enviados = []

    def fake_patch(url, headers, json, timeout):
        enviados.append((url, json))
        return _Resp(ok='/10?' in url or '/30?' in url)

    monkeypatch.setattr(work_items.requests, 'patch', fake_patch)

    result = work_items.update_work_items_assignee('t', 'https://dev.azure.com/o', 'p', [10, 20, 30], ' isabel@x.com ')

    assert result == {'updated': 2, 'failed': [20]}
    assert enviados[0][1] == [{'op': 'add', 'path': '/fields/System.AssignedTo', 'value': 'isabel@x.com'}]


def test_responsavel_invalido_nao_chama_o_azure(monkeypatch):
    monkeypatch.setattr(work_items.requests, 'patch', lambda *a, **k: pytest.fail('nao deveria chamar'))
    with pytest.raises(ValueError):
        work_items.update_work_items_assignee('t', 'o', 'p', [1], 'sem-arroba')
