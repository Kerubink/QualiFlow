from src.boards.application.azure_service import AzureBoardService
from src.boards.domain.estimation import build_sprint_estimation, read_points


def _wi(id, type_, title='T', points=None, field='Microsoft.VSTS.Scheduling.StoryPoints', relations=None, **extra):
    fields = {'System.Title': title, 'System.WorkItemType': type_, 'System.State': 'New',
              'System.Description': '<div>Descricao<br>com <b>html</b></div>',
              'Microsoft.VSTS.Common.AcceptanceCriteria': '<ul><li>Criterio 1</li></ul>'}
    if points is not None:
        fields[field] = points
    fields.update(extra)
    return {'id': id, 'fields': fields, 'relations': relations or []}


def test_separa_sem_pontos_dos_pontuados_e_ignora_tipos_sem_pontuacao():
    raw = [
        _wi(1, 'Product Backlog Item'),
        _wi(2, 'Product Backlog Item', points=5),
        _wi(3, 'Bug', points=3, field='Microsoft.VSTS.Scheduling.Effort'),
        _wi(4, 'Task'),
        _wi(5, 'Test Case'),
        _wi(6, 'User Story', points=0),
    ]
    out = build_sprint_estimation('P\\Sprint 1', raw, 'https://dev.azure.com/o', 'P')
    assert [i['id'] for i in out['unestimated']] == [1, 6]
    assert [r['id'] for r in out['reference']] == [2, 3]
    assert out['total'] == 4


def test_card_traz_texto_limpo_testes_vinculados_e_detalhe_tecnico():
    rel = [{'rel': 'Microsoft.VSTS.Common.TestedBy-Forward'}, {'rel': 'System.LinkTypes.Hierarchy-Reverse'}]
    raw = [_wi(1, 'Bug', relations=rel, **{'Custom.DetalhamentoTecnico': '<p>Endpoint /api/x</p>'})]
    item = build_sprint_estimation('S', raw, 'o', 'p')['unestimated'][0]
    assert item['description'] == 'Descricao\ncom html'
    assert item['acceptance_criteria'] == 'Criterio 1'
    assert item['existing_test_count'] == 1
    assert item['technical_detail'] == 'Endpoint /api/x'
    assert item['url'].endswith('/_workitems/edit/1')


def test_read_points_ignora_nao_numerico():
    assert read_points({'Microsoft.VSTS.Scheduling.StoryPoints': 'x'}) is None
    assert read_points({'Microsoft.VSTS.Scheduling.Effort': 8}) == 8


def test_servico_normaliza_a_sprint_e_exige_iteration():
    chamadas = []

    class Gw:
        def fetch_sprint_raw_items(self, token, org, project, path):
            chamadas.append(path)
            return [_wi(1, 'Bug')]

    service = AzureBoardService(Gw())
    out = service.get_sprint_estimation('t', 'o', 'Proj', '\\Proj\\Iteration\\Sprint 9')
    assert chamadas == ['Proj\\Sprint 9'] and len(out['unestimated']) == 1
    try:
        service.get_sprint_estimation('t', 'o', 'Proj', '')
    except RuntimeError as error:
        assert 'Sprint' in str(error)
    else:
        raise AssertionError('deveria falhar sem iteration')
