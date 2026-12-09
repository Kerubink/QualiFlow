"""Acrescenta as skills do QA (enviadas na requisicao) a qualquer prompt de IA, sem tocar em cada template.

O gateway de IA e o ponto unico por onde passam geracao, adaptacao, RTM, cobertura, assistente e rascunho de bug/fix;
as skills viajam em `ai_settings["skills"]` (ja validadas pela rota) e entram aqui.
"""
from . import prompt_registry


def with_skills(prompt, skills):
    if not skills:
        return prompt
    return f"{prompt}\n\n{prompt_registry.render('fragments/_skills.j2', skills=skills)}"
