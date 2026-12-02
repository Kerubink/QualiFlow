import pytest
from flask import Flask

from src.boards.domain import fix_payload
from src.boards.infrastructure.azure import work_items

FIELDS = [
    {'name': 'Comportamento encontrado', 'referenceName': 'Custom.Encontrado'},
    {'name': 'Comportamento esperado', 'referenceName': 'Custom.Esperado'},
    {'name': 'Detalhes Técnicos', 'referenceName': 'Custom.Tecnicos'},
    {'name': 'Correção', 'referenceName': 'Custom.Correcao'},
    {'name': 'Title', 'referenceName': 'System.Title'},
]


def test_map_fix_fields_ignora_acento_e_caixa():
    assert fix_payload.map_fix_fields(FIELDS) == {
        'found': 'Custom.Encontrado', 'expected': 'Custom.Esperado', 'technical': 'Custom.Tecnicos'
    }


def test_text_to_html_escapa_e_separa_paragrafos():
    assert fix_payload.text_to_html('a <b>\n\nc') == '<p>a &lt;b&gt;</p><p>c</p>'


def test_build_fix_ops_vincula_como_filho_do_pbi_e_preenche_campos():
    values = fix_payload.build_fix_values('quebra', 'ok', '', ['abre a tela', 'clica'])
    ops = fix_payload.build_fix_ops(
        'Titulo', values, fix_payload.map_fix_fields(FIELDS), 'https://o', 'P', 21081,
        inherited={'System.AreaPath': 'ECOS', 'System.IterationPath': 'ECOS\\Sprint 129'},
    )
    by_path = {op['path']: op['value'] for op in ops}
    assert by_path['/fields/System.Title'] == 'Titulo'
    assert '<li>abre a tela</li>' in by_path['/fields/Custom.Encontrado']
    assert by_path['/fields/Custom.Esperado'] == '<p>ok</p>'
    assert '/fields/Custom.Tecnicos' not in by_path  # vazio nao e enviado
    assert by_path['/fields/System.IterationPath'] == 'ECOS\\Sprint 129'
    link = by_path['/relations/-']
    assert link == {'rel': 'System.LinkTypes.Hierarchy-Reverse', 'url': 'https://o/P/_apis/wit/workItems/21081'}


def test_campos_ausentes_no_tipo_vao_para_a_descricao():
    values = fix_payload.build_fix_values('quebra', 'ok', '', [])
    ops = fix_payload.build_fix_ops('T', values, {}, 'https://o', 'P', 1)
    desc = next(op['value'] for op in ops if op['path'] == '/fields/System.Description')
    assert 'Comportamento encontrado' in desc and 'Comportamento esperado' in desc


class _Resp:
    def __init__(self, data, ok=True):
        self._data, self.ok, self.status_code, self.text = data, ok, 200, 'x'

    def json(self):
        return self._data


def test_create_fix_descobre_campos_e_posta_no_tipo_fix(monkeypatch):
    def fake_get(url, **k):
        if 'workitemtypes' in url:
            return _Resp({'value': FIELDS})
        return _Resp({'fields': {'System.AreaPath': 'ECOS'}})

    posted = {}

    def fake_post(url, headers=None, json=None, timeout=None):
        posted.update(url=url, ops=json)
        return _Resp({'id': 77})

    monkeypatch.setattr(work_items.requests, 'get', fake_get)
    monkeypatch.setattr(work_items.requests, 'post', fake_post)

    out = work_items.create_fix_from_failures('t', 'https://o', 'P', 'T', 21081, 'f', 'e', 'x', ['p'])

    assert out == {'id': 77, 'attachmentErrors': []}
    assert '/workitems/$Fix' in posted['url']
    assert any(op['path'] == '/fields/Custom.Encontrado' for op in posted['ops'])


def test_create_fix_valida_entrada_antes_de_chamar_o_azure(monkeypatch):
    monkeypatch.setattr(work_items.requests, 'get', lambda *a, **k: pytest.fail('nao deveria chamar o Azure'))
    with pytest.raises(ValueError):
        work_items.create_fix_from_failures('t', 'o', 'p', '  ', 1)
    with pytest.raises(ValueError):
        work_items.create_fix_from_failures('t', 'o', 'p', 'T', None)


def test_rota_fix(monkeypatch):
    from src.boards.interface import azure_routes

    app = Flask(__name__)
    app.register_blueprint(azure_routes.azure_routes)
    monkeypatch.setattr(azure_routes, 'require_board_session', lambda provider: ({'accessToken': 'x'}, None))

    class Svc:
        def create_fix(self, *args):
            if not args[3]:
                raise ValueError('Informe o titulo do fix.')
            return {'id': 5, 'attachmentErrors': []}

    monkeypatch.setattr(azure_routes, 'azure_service', Svc())
    client = app.test_client()
    ok = client.post('/api/board/azure/fix', json={'title': 't', 'workItemId': 1})
    assert ok.get_json() == {'success': True, 'fixId': 5, 'attachmentErrors': []}
    assert client.post('/api/board/azure/fix', json={'workItemId': 1}).status_code == 400
