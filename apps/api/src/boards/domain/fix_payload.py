"""Regras puras do Fix (work item filho do PBI testado) criado a partir de CTs reprovados.

Os campos do Fix sao customizados por processo ("Comportamento encontrado", "Detalhes Tecnicos"...), entao a
infraestrutura descobre os nomes de referencia no Azure e este modulo so mapeia por rotulo e monta o JSON Patch.
Sem I/O.
"""
import html
import unicodedata

FIX_TYPE = 'Fix'
PARENT_LINK = 'System.LinkTypes.Hierarchy-Reverse'  # a relacao fica no Fix e aponta para o PBI (pai)

# chave logica -> rotulos aceitos (sem acento, minusculos) do campo no Azure
FIELD_LABELS = {
    'found': ('comportamento encontrado',),
    'expected': ('comportamento esperado',),
    'technical': ('detalhes tecnicos',),
}
INHERITED_FIELDS = ('System.AreaPath', 'System.IterationPath')


def _norm(text):
    stripped = unicodedata.normalize('NFKD', str(text or '')).encode('ascii', 'ignore').decode('ascii')
    return ' '.join(stripped.lower().split())


def map_fix_fields(type_fields):
    """{'found': 'Custom.X', ...} a partir de [{name, referenceName}] (campos do tipo Fix); so as chaves achadas."""
    by_label = {_norm(f.get('name')): f.get('referenceName') for f in type_fields or [] if f.get('referenceName')}
    mapped = {}
    for key, labels in FIELD_LABELS.items():
        for label in labels:
            if label in by_label:
                mapped[key] = by_label[label]
                break
    return mapped


def text_to_html(text):
    """Texto simples -> HTML seguro: escapa e converte linhas em paragrafos."""
    lines = [ln.strip() for ln in str(text or '').splitlines() if ln.strip()]
    return ''.join(f'<p>{html.escape(ln)}</p>' for ln in lines)


def steps_to_html(steps):
    items = [str(s).strip() for s in steps or [] if str(s).strip()]
    if not items:
        return ''
    return '<ol>' + ''.join(f'<li>{html.escape(s)}</li>' for s in items) + '</ol>'


def build_fix_values(found, expected, technical, repro_steps):
    """HTML de cada campo logico. Os passos de reproducao entram junto do comportamento encontrado."""
    found_html = text_to_html(found)
    steps_html = steps_to_html(repro_steps)
    if steps_html:
        found_html += '<h3>Como reproduzir</h3>' + steps_html
    return {
        'found': found_html,
        'expected': text_to_html(expected),
        'technical': text_to_html(technical),
    }


def build_fix_ops(title, values, field_map, org_url, project, parent_id, inherited=None, attachment_urls=None):
    """JSON Patch do Fix: titulo, campos mapeados, area/iteracao herdadas do PBI e vinculo pai (PBI) -> filho (Fix).

    Se algum campo logico nao existir no tipo, o conteudo dele vai para System.Description (nada se perde).
    """
    ops = [
        {'op': 'add', 'path': '/fields/System.Title', 'value': title},
    ]
    overflow = []
    labels = {'found': 'Comportamento encontrado', 'expected': 'Comportamento esperado', 'technical': 'Detalhes tecnicos'}
    for key in ('found', 'expected', 'technical'):
        value = values.get(key) or ''
        if not value:
            continue
        ref = field_map.get(key)
        if ref:
            ops.append({'op': 'add', 'path': f'/fields/{ref}', 'value': value})
        else:
            overflow.append(f'<h3>{labels[key]}</h3>{value}')
    if overflow:
        ops.append({'op': 'add', 'path': '/fields/System.Description', 'value': ''.join(overflow)})

    for ref in INHERITED_FIELDS:
        value = (inherited or {}).get(ref)
        if value:
            ops.append({'op': 'add', 'path': f'/fields/{ref}', 'value': value})

    ops.append({
        'op': 'add',
        'path': '/relations/-',
        'value': {'rel': PARENT_LINK, 'url': f'{org_url}/{project}/_apis/wit/workItems/{parent_id}'},
    })
    for att in attachment_urls or []:
        ops.append({
            'op': 'add',
            'path': '/relations/-',
            'value': {'rel': 'AttachedFile', 'url': att['url'], 'attributes': {'comment': att.get('comment', '')}},
        })
    return ops
