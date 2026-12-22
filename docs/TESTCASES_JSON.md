# CTs em JSON: exportar e importar

No gerador da extensão (painel do QualiFlow dentro do card) dá para **exportar** os casos de teste em um arquivo JSON e
**importar** um JSON de volta, como numa collection do Postman. Serve para:

- pedir a uma IA (ou a um colega) para escrever os CTs fora do navegador, importar e só **editar** no gerador;
- guardar/versionar CTs em arquivo e reaproveitar em outro card;
- editar vários CTs de uma vez num editor de texto.

Importar **não salva no board**: os CTs entram na lista do gerador, você revisa/edita e usa "Salvar Localmente" ou
"Salvar no Board" como sempre.

## Como usar

- **Exportar**: no cabeçalho de "Cenários Gerados", `Exportar JSON` baixa o arquivo e `Copiar JSON` copia o texto.
- **Importar**: com o card aberto, `Importar CTs (JSON)` (abaixo de "Gerar") abre um painel. Cole o JSON ou escolha o
  arquivo e clique em `Importar`. Escolha **Substituir os atuais** ou **Adicionar aos atuais**.
- `Baixar modelo` / `Copiar modelo`: entregam um JSON **autoexplicativo** para preencher em qualquer chat de IA (sem skills
  nem contexto da extensão). Ele traz `instructions` (regras de título, Gherkin, parâmetros etc.), 2 CTs de exemplo e,
  se houver card aberto, o bloco `card` (título, descrição e critérios de aceite, texto limpo, até 6000 caracteres cada).
  Peça à IA para devolver só o JSON preenchido e importe. `instructions` e `card` são ignorados na importação.
  Atenção: o bloco `card` leva o texto do card; remova-o do arquivo antes de enviar a uma IA externa, se for sensível.

## Formato (`qualiflow.testcases`, versão 1)

```json
{
  "format": "qualiflow.testcases",
  "version": 1,
  "exportedAt": "2026-12-18T10:00:00.000Z",
  "workItem": { "id": 1234, "title": "Login", "type": "Product Backlog Item", "url": "https://..." },
  "testCases": [
    {
      "id": "CT01",
      "title": "FUNC - Login - Acessar com credenciais válidas",
      "bdd_description": "DADO ...\nQUANDO ...\nENTAO ...",
      "steps": [
        { "action": "DADO que estou na tela de login", "expected": "A tela de login é exibida", "needs_evidence": false },
        { "action": "QUANDO informo @usuario e @senha válidos e clico em Entrar", "expected": "O sistema autentica", "needs_evidence": true },
        { "action": "ENTAO vejo a página inicial", "expected": "A página inicial é carregada", "needs_evidence": false }
      ],
      "parameters": { "@usuario": "qa@empresa.com", "@senha": "" },
      "acceptance_refs": ["CA1"],
      "tags": ["Regressao"],
      "assignedTo": "pessoa@empresa.com",
      "id_original": 4567
    }
  ]
}
```

Só `title` **ou** `steps` são obrigatórios; o resto é opcional e tem padrão:

| Campo | Observação |
|---|---|
| `id` | Texto livre (`CT01`). Ausente: `CT01`, `CT02`… Repetido no arquivo: vira `CT01-2`. |
| `title` | Convenção do projeto: `PREFIXO - Contexto - Título` (FUNC, UI, SEG, INT, REG…). |
| `steps[]` | `action` e `expected` (texto), `needs_evidence` (booleano). Também aceita o passo como texto `"ação \|\| esperado"` (marcador `[EV]` = evidência). |
| `bdd_description` | Ausente: montado a partir das ações dos passos. |
| `parameters` | `@campo` usado nos passos sem valor recebe `###` (como no gerador). Nome sem `@` ganha o `@`. |
| `acceptance_refs` | Referências aos critérios (`CA1`). |
| `tags`, `assignedTo` | Usados ao salvar no board (assignee precisa ser e-mail válido do Azure). |
| `id_original` | ID de um CT que **já existe** no board: ao salvar, atualiza esse CT em vez de criar outro. Só use se for isso que quer. |

Também são aceitos: uma lista pura de casos (`[ {...}, {...} ]`), `{ "test_cases": [...] }` (resposta do backend),
`{ "testCases": [...] }`, um único caso, e texto com cerca ` ```json ` (resposta de IA colada com o texto em volta).
Apelidos em português (`titulo`, `passos`, `esperado`, `parametros`) são entendidos.

Limites: 200 casos e ~2 MB por importação. Itens inválidos são ignorados com aviso; o resto entra.

## Pedindo a uma IA

Cole o texto do card (título, critérios de aceite) e peça algo como:

> Gere casos de teste BDD em português para este card, **somente** como JSON no formato `qualiflow.testcases` v1
> (exemplo abaixo). Cada caso com 6 a 10 passos, exatamente um passo começando com `QUANDO` e os demais com
> `DADO`/`E`/`ENTAO`. Título no formato `PREFIXO - Contexto - Título`. Use `@campo` para dados variáveis e liste os
> valores em `parameters`. Não inclua `id_original`.

Anexe o modelo de `Copiar modelo`. Depois importe o JSON no gerador e edite.
