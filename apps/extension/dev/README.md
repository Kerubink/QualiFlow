# Playground de desenvolvimento

Duas páginas, servidas pelo mesmo comando:

| Página | O que é |
| --- | --- |
| `/dev/` | **Runner isolado**: só o runner real, com um background simulado (ver abaixo). |
| `/dev/board.html` | **Fluxo completo**: um Azure DevOps de mentira (board, work items, Test Plans, runs, bugs e fixes) com o QualiFlow real por cima. O background REAL (handlers e camada de aplicação de `src/`) roda dentro da página; só o Azure (`fakeAzure.js`/`fakeBoard.js`) e a IA (`fakeAi.js`) são simulados. |
| `/dev/sistema.html` | **Sistema testado** do fluxo completo: um cadastro com defeitos ligáveis, alvo do runner. |

## Fluxo completo (board simulado)

```bash
npm run dev:playground     # em apps/extension
# abra http://127.0.0.1:5174/dev/board.html
```

Precisa de `npm install` só para o gráfico do dashboard (único módulo npm usado pelo content script). As configurações
(IA e Azure simulados) já vêm preenchidas; o estado do board fica em `localStorage` e é compartilhado entre as páginas.

1. **Gerador**: abra o PBI 21090 (sem testes), FAB > Gerar Casos de Teste: a IA simulada cria um CT por critério; salve no board.
2. **Cobertura e cópia de CTs** (PBIs 21095 e 21081): avaliar cobertura e copiar/adaptar CTs de outro card.
3. **Runner**: no PBI 21081, FAB > Executar Testes > Run (Target) > sistema testado. O PBI não tem suite; o runner cria a suite no plano da Sprint 129 (veja em Test Plans).
4. **Bug / Fix**: ligue um defeito no sistema, reprove o passo e crie Bug ou Fix (com **Preencher com IA**); ao fim, use **Bug / fix geral dos reprovados**. De volta ao board, o Fix aparece como filho do PBI e o Bug em "Bugs".
5. **Dashboard QA** (FAB): reflete o que foi criado.

Agente de execução: no runner, o ícone de robô abre o agente. No playground ele usa uma IA simulada que sabe executar os CTs
do sistema testado (preencher, clicar, ler a mensagem e dar o veredito; o CT 18004 trava e pede ajuda). A captura de tela do
playground é uma imagem fixa, mas a lista de elementos e o texto vêm da página real. Para usar o Copilot de verdade, ligue
"Usar IA real" no painel lateral (backend local + login do GitHub) e rode `pip install -r requirements.txt` em `apps/api`
para o backend usar o SDK do Copilot (imagens e skills nativas).

Opções no painel lateral: latência, tempo da IA e falhas simuladas (salvar resultado, criar bug/fix, upload, rascunho por IA,
geração). **Reiniciar tudo** volta board, configurações e estado do runner ao início.

Não é simulado: validação de deploy (cálculo do backend), monitor de suporte e login OAuth. A IA é determinista: serve para
exercitar a UI e o fluxo, não a qualidade das respostas. O formato dos dados segue o do backend real, mas o Azure real pode
divergir (por exemplo, o nome do tipo `Fix` e seus campos): valide uma vez num projeto de teste.

---

# Runner isolado (`/dev/`)

Testa as funcionalidades do runner (execução, timers, evidências, editor de capturas e autopreenchimento)
**sem Azure, sem backend e sem carregar a extensão no Chrome**. O código do runner é o real (`../src`);
só o `chrome.storage`/`chrome.runtime` e o background são simulados em `mockChrome.js`.

## Como usar

```bash
cd apps/extension
npm run dev:playground
# abra http://127.0.0.1:5174/dev/
```

Se a porta estiver ocupada: `PORT=5200 npm run dev:playground`. Não precisa de `npm install` nem de build:
os módulos são servidos direto de `src/`. Recarregue a página (F5) após editar qualquer arquivo.

## O que tem na página

| Área | Para que serve |
| --- | --- |
| Campos que devem ter ícone | Casos de detecção: rótulo, `name` camelCase, placeholder, `type`, `maxlength`, máscara em JS, campo dinâmico |
| Campos que NÃO devem ter ícone | Falsos positivos: senha, somente leitura, desabilitado, "hotel" |
| Runner simulado | Abre o runner com uma sessão fictícia (PBI #12345) e ajusta o mock |
| Mensagens ao background | Log de tudo que iria ao Azure (inclui `durationMs` destacado) |

### Controles do mock

- **CTs na run**: quantidade de casos de teste gerados.
- **Latência**: atraso das respostas simuladas.
- **Upload de anexo**: sucesso, erro (para testar *Reenviar*) ou lento (4 s).
- **Falhar ao salvar resultado / criar bug/fix / rascunho por IA**: força respostas de erro.
- **Reiniciar tudo**: limpa o estado salvo e recarrega.

## Cabeçalho do runner

| Controle | O que faz |
| --- | --- |
| Cronômetro + pausar | Tempo do CT atual; pausar bloqueia a execução e cobre o sistema testado |
| Console | Painel flutuante com erros de console, exceções e requisições com falha capturados (filtros, busca, detalhe, copiar); contador no botão |
| HUB | Painel flutuante: tempos, média e estimativa, resultados, evidências, bugs, ambiente (copiável) e atividade |
| Critérios | Painel flutuante com os critérios de aceite (e descrição) do card pai, para consulta durante o teste; botão Atualizar |
| Ferramentas UI/UX | Barra flutuante (Alt+U) com régua, conta-gotas, overlay de design, acessibilidade, desempenho e depurador CSS |
| Engrenagem | Autopreencher, Depurador CSS, Zerar cronômetro do CT e Encerrar sessão |

## E2E automatizado

`npm run test:e2e` sobe o playground e um Chrome headless e executa os cenarios de `dev/e2e/playground.test.mjs`
(autofill, execucao e selecao de CTs, pausa/bolinha, menu/HUB/depurador/ancoragem, atalhos, bug completo com console/rede,
recorte e retry de upload, persistencia, ferramentas de UI e relatorio/re-execucao, fix com IA) e de `dev/e2e/fullflow.test.mjs`
(board simulado: gerador, runner com suite, fix filho do PBI, bug com falha de IA, bug/fix geral e dashboard). Sem dependencias extras; use
`CHROME_BIN=/caminho/do/chrome` se o binario nao for encontrado. Nao faz parte de `npm test` (que e offline e so de dominio).

## Limites (o que o playground não valida)

- Não fala com o Azure: salvar resultado, anexos e bugs são simulados. Valide isso uma vez num projeto de teste.
- **Aba atual** devolve um print falso (sem dados reais), pois `captureVisibleTab` só existe no service worker.
  **Tela ou janela** e **Gravar tela** usam o seletor real do navegador.
- Não carrega o `manifest.json`, então não testa permissões nem o service worker.

> Não registre `http://127.0.0.1:5174/` como projeto na extensão real ao mesmo tempo, ou o runner
> será injetado duas vezes na mesma página.

Para o que o playground não cobre, use o roteiro em [`VALIDACAO_MANUAL.md`](./VALIDACAO_MANUAL.md).

Este diretório não entra no build (`dist/`) e serve apenas `dev/`, `src/` e o `apexcharts` (por alias), em `127.0.0.1`.
