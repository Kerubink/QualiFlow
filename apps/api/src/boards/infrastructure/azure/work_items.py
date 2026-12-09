"""Work Items do Azure DevOps: leitura (com testes vinculados), listagens WIQL, estado em lote e criacao de Bug.
"""
from urllib.parse import quote

import requests

from ...domain.assignee import is_valid_assignee
from ...domain import bug_payload, fix_payload
from ...domain.deploy_validation import is_deploy_relevant_type, is_excluded_deploy_type
from .http import read_headers, write_headers


def get_work_item(access_token, org_url, project, work_item_id):
    """Busca um Work Item com todas suas relacoes e testes existentes."""
    headers = read_headers(access_token)
    url = f'{org_url}/{project}/_apis/wit/workitems/{work_item_id}?$expand=all&api-version=7.1'

    response = requests.get(url, headers=headers, timeout=30)
    if not response.ok:
        raise RuntimeError(f'Failed to fetch Work Item: {response.status_code} {response.text}')

    work_item = response.json()
    fields = work_item.get('fields', {})

    existing_tests = []
    if work_item.get('relations'):
        for rel in work_item['relations']:
            rel_type = rel.get('rel', '')
            if rel_type and ('TestedBy' in rel_type or 'Tests' in rel_type):
                try:
                    t_id = int(rel['url'].split('/')[-1])
                    tc_url = f'{org_url}/{project}/_apis/wit/workitems/{t_id}?api-version=7.1'
                    tc_response = requests.get(tc_url, headers=headers, timeout=30)
                    if tc_response.ok:
                        tc_data = tc_response.json()
                        tc_fields = tc_data.get('fields', {})
                        xml_steps = tc_fields.get('Microsoft.VSTS.TCM.Steps', '')
                        existing_tests.append({
                            'id': t_id,
                            'title': tc_fields.get('System.Title', ''),
                            'description': tc_fields.get('Custom.Gherkin') or tc_fields.get('System.Description', ''),
                            'xmlStepsRaw': xml_steps
                        })
                except (ValueError, KeyError):
                    pass

    return {
        'id': work_item.get('id'),
        'url': work_item.get('url'),
        'title': fields.get('System.Title', ''),
        'description': fields.get('System.Description', ''),
        'acceptance_criteria': fields.get('Microsoft.VSTS.Common.AcceptanceCriteria', ''),
        'type': fields.get('System.WorkItemType', ''),
        'tags': fields.get('System.Tags', ''),
        'areaPath': fields.get('System.AreaPath', ''),
        'iterationPath': fields.get('System.IterationPath', ''),
        'existing_tests': existing_tests,
        'org': org_url,
        'project': project
    }


def update_work_items_state(access_token, org_url, project, ids, new_state):
    """Atualiza estado de multiplos Work Items."""
    headers = write_headers(access_token, 'application/json-patch+json')

    patch = [{'op': 'add', 'path': '/fields/System.State', 'value': new_state}]

    failed = 0
    for work_item_id in ids:
        url = f'{org_url}/{project}/_apis/wit/workitems/{work_item_id}?api-version=7.1'
        response = requests.patch(url, headers=headers, json=patch, timeout=30)
        if not response.ok:
            failed += 1

    if failed > 0:
        raise RuntimeError(f'Falha ao atualizar {failed} itens.')

    return {'success': True, 'count': len(ids)}


def update_work_items_assignee(access_token, org_url, project, ids, assigned_to):
    """Troca o responsavel (System.AssignedTo) de varios Work Items. Devolve quantos mudaram e os ids que falharam."""
    if not is_valid_assignee(assigned_to):
        raise ValueError('Responsavel invalido: informe um e-mail ou DOMINIO\\usuario.')
    headers = write_headers(access_token, 'application/json-patch+json')
    patch = [{'op': 'add', 'path': '/fields/System.AssignedTo', 'value': str(assigned_to).strip()}]

    updated, failed = 0, []
    for work_item_id in ids:
        url = f'{org_url}/{project}/_apis/wit/workitems/{work_item_id}?api-version=7.1'
        response = requests.patch(url, headers=headers, json=patch, timeout=30)
        if response.ok:
            updated += 1
        else:
            failed.append(work_item_id)
    return {'updated': updated, 'failed': failed}


def get_test_runner_cards(access_token, org_url, project, search_query=None):
    """Busca cards para execucao de testes com filtro opcional."""
    headers = read_headers(access_token)

    where_clause = f"[System.TeamProject] = '{project}' AND [System.WorkItemType] <> 'Test Case'"

    if search_query:
        try:
            query_id = int(search_query)
            where_clause += f" AND [System.Id] = {query_id}"
        except ValueError:
            where_clause += f" AND [System.Title] CONTAINS '{search_query.replace(chr(39), chr(39)+chr(39))}'"

    query = f"""
        SELECT [System.Id]
        FROM workitems
        WHERE {where_clause}
        ORDER BY [System.ChangedDate] DESC
    """

    wiql_url = f'{org_url}/{project}/_apis/wit/wiql?api-version=7.1'
    wiql_response = requests.post(wiql_url, headers=headers, json={'query': query}, timeout=60)

    if not wiql_response.ok:
        raise RuntimeError(f'Falha ao executar WIQL: {wiql_response.status_code}')

    wiql_data = wiql_response.json()
    work_items = wiql_data.get('workItems', [])

    if not work_items:
        return []

    ids = [wi['id'] for wi in work_items[:30]]
    details_url = f'{org_url}/{project}/_apis/wit/workitems?ids={",".join(map(str, ids))}&$expand=relations&api-version=7.1'

    details_response = requests.get(details_url, headers=headers, timeout=60)

    if not details_response.ok:
        raise RuntimeError(f'Falha ao buscar detalhes: {details_response.status_code}')

    details_data = details_response.json()
    pb_is = details_data.get('value', [])

    valid_cards = []
    for wi in pb_is:
        has_test_case = False
        if wi.get('relations'):
            for rel in wi['relations']:
                rel_type = rel.get('rel', '')
                if rel_type and ('TestedBy' in rel_type or 'Tests' in rel_type):
                    try:
                        t_id = int(rel['url'].split('/')[-1])
                        has_test_case = True
                        break
                    except (ValueError, IndexError):
                        pass

        if has_test_case:
            valid_cards.append({
                'id': wi['id'],
                'title': wi.get('fields', {}).get('System.Title') or f'Sem titulo ({wi["id"]})',
                'type': wi.get('fields', {}).get('System.WorkItemType', ''),
                'state': wi.get('fields', {}).get('System.State', ''),
                'iterationPath': wi.get('fields', {}).get('System.IterationPath', 'Desconhecido'),
                'url': wi.get('_links', {}).get('html', {}).get('href') or f'{org_url}/{project}/_workitems/edit/{wi["id"]}'
            })

    return valid_cards


def get_support_cards(access_token, org_url, project):
    """Busca cards de Sustentacao."""
    headers = read_headers(access_token)

    query = f"""
        SELECT [System.Id]
        FROM workitems
        WHERE [System.TeamProject] = '{project}'
        AND (
            [System.WorkItemType] = 'Sustentacao'
            OR [System.WorkItemType] = 'Sustentacao'
            OR [System.WorkItemType] CONTAINS 'Sustent'
        )
        ORDER BY [System.ChangedDate] DESC
    """

    wiql_url = f'{org_url}/{project}/_apis/wit/wiql?api-version=7.1'
    wiql_response = requests.post(wiql_url, headers=headers, json={'query': query}, timeout=60)

    if not wiql_response.ok:
        raise RuntimeError(f'Falha ao executar WIQL de suportes: {wiql_response.status_code}')

    wiql_data = wiql_response.json()
    work_items = wiql_data.get('workItems', [])
    if not work_items:
        return []

    ids = [wi['id'] for wi in work_items[:100]]
    details_url = f'{org_url}/{project}/_apis/wit/workitems?ids={",".join(map(str, ids))}&api-version=7.1'
    details_response = requests.get(details_url, headers=headers, timeout=60)

    if not details_response.ok:
        raise RuntimeError(f'Falha ao buscar detalhes dos suportes: {details_response.status_code}')

    details_data = details_response.json()
    items = details_data.get('value', [])

    return [
        {
            'id': wi['id'],
            'title': wi.get('fields', {}).get('System.Title') or f'Sem titulo ({wi["id"]})',
            'type': wi.get('fields', {}).get('System.WorkItemType', ''),
            'state': wi.get('fields', {}).get('System.State', ''),
            'assignedTo': wi.get('fields', {}).get('System.AssignedTo', ''),
            'requester': wi.get('fields', {}).get('System.CreatedBy', ''),
            'tags': wi.get('fields', {}).get('System.Tags', ''),
            'iterationPath': wi.get('fields', {}).get('System.IterationPath', 'Desconhecido'),
            'url': wi.get('_links', {}).get('html', {}).get('href') or f'{org_url}/{project}/_workitems/edit/{wi["id"]}'
        }
        for wi in items
    ]


def _upload_work_item_attachment(access_token, org_url, project, file_name, content):
    """Envia um arquivo para o armazenamento de anexos de work items e devolve a URL gerada."""
    headers = write_headers(access_token, 'application/octet-stream')
    url = f'{org_url}/{project}/_apis/wit/attachments?fileName={quote(file_name)}&api-version=7.1'
    resp = requests.post(url, headers=headers, data=content, timeout=60)
    if not resp.ok:
        raise RuntimeError(f'HTTP {resp.status_code}')
    return resp.json()['url']


def create_bug_from_failure(access_token, org_url, project, title, comment, test_case_id=None,
                            linked_work_item_id=None, severity=None, attachments=None):
    """Cria um Bug a partir de uma falha em teste.

    severity: chave ('critical'|'high'|'medium'|'low'); ignorada se invalida. Se o processo do projeto nao tiver
    o campo de severidade, o bug e criado sem ela.
    attachments: [{fileName, base64Content}]; falha em um anexo NAO impede a criacao do bug.
    Retorna {'id': int, 'attachmentErrors': [str]}. ValueError para anexos invalidos (antes de qualquer chamada).
    """
    files = bug_payload.decode_attachments(attachments)

    uploaded = []
    attachment_errors = []
    for f in files:
        try:
            url = _upload_work_item_attachment(access_token, org_url, project, f['fileName'], f['content'])
            uploaded.append({'url': url, 'comment': f['fileName']})
        except Exception as err:  # um anexo ruim nao derruba o bug
            attachment_errors.append(f"{f['fileName']}: {err}")

    sev = bug_payload.severity_value(severity)
    ops = bug_payload.build_bug_ops(title, comment, org_url, project, linked_work_item_id, sev, uploaded)

    headers = write_headers(access_token, 'application/json-patch+json')
    url = f'{org_url}/{project}/_apis/wit/workitems/$Bug?api-version=7.1'
    resp = requests.post(url, headers=headers, json=ops, timeout=30)
    if not resp.ok and sev and bug_payload.mentions_severity_error(resp.text):
        resp = requests.post(url, headers=headers, json=bug_payload.without_severity(ops), timeout=30)

    if not resp.ok:
        raise RuntimeError(f'Falha ao criar bug: {resp.text}')

    return {'id': resp.json().get('id'), 'attachmentErrors': attachment_errors}


def create_fix_from_failures(access_token, org_url, project, title, parent_work_item_id, found='', expected='',
                             technical='', repro_steps=None, attachments=None):
    """Cria um Fix filho (Hierarchy) do PBI testado, com os campos customizados descobertos no Azure.

    Retorna {'id': int, 'attachmentErrors': [str]}. ValueError para entrada invalida (antes de qualquer chamada).
    """
    if not str(title or '').strip():
        raise ValueError('Informe o titulo do fix.')
    if not parent_work_item_id:
        raise ValueError('Informe o PBI pai do fix (workItemId).')
    files = bug_payload.decode_attachments(attachments)

    read = read_headers(access_token)
    type_url = f'{org_url}/{project}/_apis/wit/workitemtypes/{quote(fix_payload.FIX_TYPE)}/fields?api-version=7.1'
    type_resp = requests.get(type_url, headers=read, timeout=30)
    if not type_resp.ok:
        raise RuntimeError(
            f'Tipo de work item "{fix_payload.FIX_TYPE}" nao encontrado no projeto (HTTP {type_resp.status_code}).'
        )
    field_map = fix_payload.map_fix_fields(type_resp.json().get('value', []))

    inherited = {}
    parent_url = (
        f'{org_url}/{project}/_apis/wit/workitems/{parent_work_item_id}'
        f'?fields={",".join(fix_payload.INHERITED_FIELDS)}&api-version=7.1'
    )
    parent_resp = requests.get(parent_url, headers=read, timeout=30)
    if parent_resp.ok:
        inherited = parent_resp.json().get('fields', {})

    uploaded = []
    attachment_errors = []
    for f in files:
        try:
            url = _upload_work_item_attachment(access_token, org_url, project, f['fileName'], f['content'])
            uploaded.append({'url': url, 'comment': f['fileName']})
        except Exception as err:  # um anexo ruim nao derruba o fix
            attachment_errors.append(f"{f['fileName']}: {err}")

    values = fix_payload.build_fix_values(found, expected, technical, repro_steps)
    ops = fix_payload.build_fix_ops(
        str(title).strip(), values, field_map, org_url, project, parent_work_item_id, inherited, uploaded
    )

    url = f'{org_url}/{project}/_apis/wit/workitems/${quote(fix_payload.FIX_TYPE)}?api-version=7.1'
    resp = requests.post(url, headers=write_headers(access_token, 'application/json-patch+json'), json=ops, timeout=30)
    if not resp.ok:
        raise RuntimeError(f'Falha ao criar fix: {resp.text}')

    return {'id': resp.json().get('id'), 'attachmentErrors': attachment_errors}


def read_error_detail(response):
    """Extrai detalhes de erro da resposta Azure."""
    try:
        err = response.json()
        return err.get('message') or err.get('value', {}).get('Message') or err.get('value', {}).get('message') or response.reason or f'HTTP {response.status_code}'
    except Exception:
        return response.reason or f'HTTP {response.status_code}'


def fetch_work_items_by_ids(access_token, org_url, project, ids):
    """Fetch multiplos work items por IDs."""
    if not ids:
        return []

    headers = read_headers(access_token)
    ids_str = ','.join(map(str, ids))
    url = f'{org_url}/{project}/_apis/wit/workitems?ids={ids_str}&$expand=relations&api-version=7.1'

    response = requests.get(url, headers=headers, timeout=60)

    if not response.ok:
        raise RuntimeError(f'Falha ao buscar work items: {response.status_code}')

    return response.json().get('value', [])


def map_work_item_raw(wi, org_url, project):
    """Mapeia raw work item para estrutura interna."""
    fields = wi.get('fields', {})
    return {
        'id': wi['id'],
        'title': fields.get('System.Title', ''),
        'state': fields.get('System.State', ''),
        'type': fields.get('System.WorkItemType', ''),
        'tags': fields.get('System.Tags', ''),
        'areaPath': fields.get('System.AreaPath', ''),
        'url': wi.get('_links', {}).get('html', {}).get('href') or f'{org_url}/{project}/_workitems/edit/{wi["id"]}',
        '_relations': wi.get('relations', [])
    }


def fetch_sprint_raw_items(access_token, org_url, project, iteration_path):
    """Busca (WIQL + detalhes em lotes) todos os work items crus de uma sprint. `iteration_path` ja normalizado."""
    headers = read_headers(access_token)

    wiql_url = f'{org_url}/{project}/_apis/wit/wiql?api-version=7.1'
    safe_project = project.replace("'", "''")
    safe_iteration = str(iteration_path).replace("'", "''")
    query = f"""
        SELECT [System.Id]
        FROM workitems
        WHERE [System.TeamProject] = '{safe_project}'
        AND [System.IterationPath] UNDER '{safe_iteration}'
        ORDER BY [System.ChangedDate] DESC
    """

    wiql_response = requests.post(wiql_url, headers=headers, json={'query': query}, timeout=60)

    if not wiql_response.ok:
        detail = read_error_detail(wiql_response)
        raise RuntimeError(f'Falha ao buscar cards da sprint: {detail}')

    sprint_ids = [w['id'] for w in wiql_response.json().get('workItems', [])]

    raw_items = []
    for i in range(0, len(sprint_ids), 200):
        raw_items.extend(fetch_work_items_by_ids(access_token, org_url, project, sprint_ids[i:i+200]))
    return raw_items


def fetch_deploy_work_items(access_token, org_url, project, iteration_path):
    """Work items de uma sprint relevantes para a validacao de deploy, ja mapeados para a estrutura interna."""
    raw_items = fetch_sprint_raw_items(access_token, org_url, project, iteration_path)
    return [
        map_work_item_raw(wi, org_url, project)
        for wi in raw_items
        if is_deploy_relevant_type(wi.get('fields', {}).get('System.WorkItemType', ''))
        and not is_excluded_deploy_type(wi.get('fields', {}).get('System.WorkItemType', ''))
    ]
