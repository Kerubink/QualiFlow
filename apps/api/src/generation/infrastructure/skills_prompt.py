"""Acrescenta as skills do QA (enviadas na requisicao) a qualquer prompt de IA, sem tocar em cada template.

O gateway de IA e o ponto unico por onde passam geracao, adaptacao, RTM, cobertura, assistente e rascunho de bug/fix;
as skills viajam em `ai_settings["skills"]` (ja validadas pela rota) e entram aqui.
"""
from . import prompt_registry

# Gemini/Groq recebem as skills como texto em TODA chamada. Nos planos gratuitos o limite de tokens por minuto e curto
# (e uma geracao faz 5+ chamadas), entao o texto das skills tem um teto: as mais relevantes primeiro, cortadas no limite.
FREE_PLAN_SKILLS_CHARS = 6000
_MIN_USEFUL_CHARS = 300
_CUT_MARK = "\n[... skill resumida para caber no limite do plano gratuito]"


def fit_skills(skills, max_chars):
    """Mantem as skills (ja ordenadas por relevancia) dentro de `max_chars` de conteudo; corta a que estourar."""
    if not skills or not max_chars:
        return skills
    kept, remaining = [], max_chars
    for skill in skills:
        content = str(skill.get("content") or "")
        if len(content) <= remaining:
            kept.append(skill)
            remaining -= len(content)
            continue
        if remaining >= _MIN_USEFUL_CHARS:
            kept.append({**skill, "content": content[:remaining].rstrip() + _CUT_MARK})
        break
    return kept


def with_skills(prompt, skills, max_chars=None):
    skills = fit_skills(skills, max_chars)
    if not skills:
        return prompt
    return f"{prompt}\n\n{prompt_registry.render('fragments/_skills.j2', skills=skills)}"
