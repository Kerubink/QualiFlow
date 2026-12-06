---
name: revisao-qualiflow
description: Revisa um diff do QualiFlow (extensão Chrome + backend Flask) olhando só o que lint, typecheck, build e testes não pegam - violação das camadas e do backend-first, quebra de contratos (payloads, actions de runtime, NDJSON, qualiflowSavedSessions) e testes que não conferem o comportamento. Use ao revisar uma PR do QualiFlow; não use para formatação ou estilo.
---

# Revisão QualiFlow

O CI (lint, typecheck, build, test, dependency-check) já roda antes de você.
Não repita o que ele pega: formatação, import não usado, erro de sintaxe.
Revise **somente** os três pontos abaixo, lendo o diff (`gh pr diff <n>`) e,
quando preciso, o arquivo inteiro para ver o contexto.

## O que olhar

### 1. Fronteiras e backend-first (fonte: CLAUDE.md, "Arquitetura e fronteiras")
- Extensão: `domain/` não pode usar `chrome.*`, `fetch` ou DOM; `infrastructure/`
  só conhece `domain/`; `application/` não importa `presentation/`.
- Nenhuma chamada direta da extensão a `generativelanguage.googleapis.com`,
  `api.groq.com`, endpoints do Copilot, Azure DevOps com PAT ou Jira com
  e-mail + API token. Tudo passa pelo backend.
- Backend: rota Flask não chama cliente HTTP direto (passa por `application/`);
  `domain/` sem Flask, requests ou I/O.
- Segredos: token, API key ou PAT em código, log, teste ou mensagem de erro.

### 2. Contratos preservados (fonte: CLAUDE.md, "Rotas e payloads" e "Extensão")
- Nomes de payload (`selectedAi`, `cardData`, `generationSettings`, `userFocus`,
  `technicalDetail`) e formato de erro da API.
- Streaming NDJSON de `/api/scenarios/generate` e `/adapt`: cada linha é um
  evento (`progress`, `result`, `error`); nunca virar objeto único.
- Actions de runtime vêm de `src/contracts/runtimeActions.js`, não de string solta.
- Chave `qualiflowSavedSessions` e formato da sessão salva compatíveis com
  sessões já existentes (campos antigos ainda restauram).
- Falha em um lote de geração não pode descartar os lotes válidos.

### 3. Testes que conferem o comportamento (fonte: CLAUDE.md, "Testes")
- Lógica nova em `domain/` tem teste em `apps/extension/tests/`; backend novo
  tem teste em `apps/api/tests/`, offline (sem rede, OAuth ou credencial real).
- O teste afirma o resultado (valor, mensagem, estado), não só "não lançou erro"
  ou `ok === true`.
- Caminho de erro e caso-limite cobertos (vazio, `undefined`, entrada inválida).
- Teste não repete a implementação para calcular o esperado.

## Classificação

- **bloqueia**: quebra contrato, vaza segredo, viola camada/backend-first, ou
  lógica nova sem teste algum.
- **sugestão**: melhora real, mas a PR funciona sem ela (teste fraco, caso-limite
  faltando).
- **dúvida**: você não consegue decidir só pelo diff; faça a pergunta.

Só aponte o que viu no diff, com arquivo e linha. Sem evidência, não escreva.
Não sugira refatoração ampla nem mudança de estilo.

## Formato da saída

Markdown, pronto para `gh pr comment`:

```
## Revisão automática (agente revisor)

Resumo: <1 linha com a quantidade de achados por classe>

### <n>. [bloqueia|sugestão|dúvida] <título curto>
- Arquivo: `caminho/arquivo.js:linha`
- Problema: <o que está errado, em 1-2 frases>
- Por que importa: <consequência concreta no QualiFlow>
- Sugestão: <o que mudar>

### O que não revisei
<o que ficou fora: ex. validação visual no Chrome, backend, ...>
```

Sem achados: diga isso explicitamente e liste o que verificou. Não invente achado.
