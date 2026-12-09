"""Materializa as skills do QA como diretorio temporario de skills do Copilot CLI (<dir>/<nome>/SKILL.md).

As skills chegam a cada requisicao (a extensao as guarda); aqui elas so existem durante a chamada ao runtime e o
diretorio e apagado ao final: nada e persistido no backend.
"""
import os
import tempfile
from contextlib import contextmanager


def render_skill_markdown(skill):
    """SKILL.md com frontmatter (name, description em uma linha) seguido do conteudo."""
    description = " ".join(str(skill["description"]).split()).replace('"', "'")
    return f'---\nname: {skill["name"]}\ndescription: "{description}"\n---\n\n{str(skill["content"]).strip()}\n'


@contextmanager
def skills_directory(skills):
    """Cria o diretorio temporario com as skills (ja validadas por domain.agent_step.prepare_skills) e o remove ao sair.

    Devolve o caminho, ou None quando nao ha skills.
    """
    if not skills:
        yield None
        return
    with tempfile.TemporaryDirectory(prefix="qualiflow-skills-") as root:
        for skill in skills:
            folder = os.path.join(root, skill["name"])
            os.makedirs(folder)
            with open(os.path.join(folder, "SKILL.md"), "w", encoding="utf-8") as handle:
                handle.write(render_skill_markdown(skill))
        yield root
