# QualiFlow Hub (desktop)

Aplicativo instalável (Linux e Windows) que complementa a extensão QualiFlow: uma mesa de trabalho de QA para times ágeis.
Usa **o mesmo backend, o mesmo login OAuth (Microsoft Entra ID / GitHub Copilot) e as mesmas IAs** (Gemini, Groq, Copilot) da extensão.

Stack: Electron + JavaScript puro (sem bundler). Identidade visual: `apps/extension/src/styles/tokens.css` é a fonte única; o
`scripts/sync-tokens.mjs` copia o arquivo para `src/renderer/tokens.css` (ignorado pelo git) antes de iniciar/empacotar.

## Telas

| Grupo | Tela | O que faz | Backend |
|---|---|---|---|
| Início | Início | Saudação, resumo da sprint, estimativa e sustentação | `deploy-validation`, `support-cards`, `sprint-estimation` |
| Minhas demandas | Sprint | Liberação de deploy e estimativa de story points por IA (só leitura) | `deploy-validation`, `sprint-estimation`, `/api/estimates/suggest` |
| | Daily | Ontem/Hoje/Impedimentos a partir dos cards; polimento por IA | `deploy-validation`, `/api/assistant/chat` |
| | Cronômetro | Sessões de teste por card; alimenta métricas e relatório | local |
| | Anotações | Notas locais com busca e fixação | local |
| Qualidade | Matriz de cobertura | RTM por sprint: coberto / risco / sem CT; filtros e CSV | `dashboard` |
| | Gerador de CTs | Carrega card (Azure ou Jira), gera BDD por IA (streaming), edita, importa/exporta CSV/JSON e salva no board | `work-item`, `/api/scenarios/generate`, `test-case`, Jira `issue`/`test-case` |
| | Executar testes | Roda os CTs de um card e registra no Azure (Test Run), com falhas encaminhadas a bug | `test-cases-for-work-item`, `test-points`, `test-run`, `run-results`, `test-result`, `complete-run` |
| | Falhas e bugs | IA redige o bug; você edita e cria no Azure | `/api/failures/draft`, `bug` |
| | Checklists DoR/DoD | Regras editáveis por time; progresso por card (local) | local |
| Time | Sustentação | Fila com mudança de estado e responsável | `support-cards`, `work-items-state`, `work-items-assignee` |
| | Planejamento | Planning poker (facilitador registra votos) e capacidade vs horas de teste (IA opcional) | `sprint-estimation`, `/api/estimates/suggest` |
| | Métricas | Cobertura, risco e bugs por sprint; horas de teste | `dashboard` + log local |
| | Relatório de sprint | Markdown determinístico + resumo executivo por IA; exporta MD/PDF | `deploy-validation`, `dashboard`, `support-cards` |
| Ferramentas | Assistente IA / Prompts prontos / Dados de teste | Chat, biblioteca de prompts e massas por ambiente | `/api/assistant/chat` + local |
| Conta | Configurações | Backend, IA, logins (Azure, Copilot, Jira), org/projeto, notificações | `/auth/*` |

Extras: busca global **Ctrl+K** (notas, prompts, dados de teste e cards já carregados) e **notificações do sistema** (a cada 10 min,
opcional) quando entram cards de sustentação, voltam para correção ou a sprint ganha problemas de liberação.

## Filtros de cards

Daily, Sprint (Liberação e Estimativa) e Sustentação têm uma barra de filtros: busca por ID, título, QA, tag ou problema (sem acento, vários termos), chips de estado com contagem,
tipo, QA responsável (inclui "Sem QA"), stack, área e liberação, "Só selecionados" na Daily e contador "X de Y cards". Só aparecem os seletores que têm o que escolher.
Os filtros ficam guardados enquanto o app está aberto. Os seletores de card (Gerador, Executar testes, Falhas, Checklists, Cronômetro) ganharam um campo de busca.
Lógica pura em `src/shared/cardFilters.js` (testada); interface em `src/renderer/lib/filters.js`.

## Uso das IAs (contador)

A tela **Uso das IAs** (grupo Conta) controla o consumo para não estourar limites, como o do Copilot pago pela empresa: requisições premium do mês
(com multiplicador por modelo), tokens, custo, projeção até o fim do mês, detalhes por provedor/modelo/tipo/origem (Hub ou extensão) e alertas
(notificação do sistema a 80% e 100%). O rodapé do menu mostra o resumo do Copilot.

**Valores reais:** o backend devolve o uso medido de cada chamada (campo `usage`, ver `apps/api/README.md`): tokens reais do Gemini, Groq e Copilot, o custo medido pelo
Copilot (AIU) e a **cota real de requisições premium da conta** (usadas, total, % restante e data de renovação), que passa a ser a barra principal e o gatilho dos alertas.
A tela mostra quanto do mês foi medido. **Estimativa (reserva):** se o backend for uma versão antiga ou o provedor não informar, o Hub estima os tokens pelo tamanho do texto
(~4 caracteres por token + valor fixo de prompt em `PROMPT_OVERHEAD`, `src/shared/usage.js`) e as requisições premium pelo multiplicador do modelo. Limites, preços e multiplicadores
são editáveis na tela (0 = sem limite) e valem só para o que for estimado. Os eventos ficam em `usage.json` (sem textos nem chaves; máx. 5000).
A extensão pareada envia o uso dela ao Hub (`POST /v1/usage`, ver [`docs/BRIDGE.md`](../../docs/BRIDGE.md)).

## Integração com a extensão

O Hub conversa com a extensão por uma ponte local (`127.0.0.1:47615`, pareamento por código de 8 dígitos). Dá para **enviar um card da extensão ao Hub**
(botão *Enviar ao Hub*), **abrir cards do Hub no navegador da extensão** e **sincronizar configurações não secretas**. Ao parear, a extensão envia ao Hub as configurações, chaves de IA, PAT e logins (o Hub nunca os devolve).
Protocolo, defesas e testes: [`docs/BRIDGE.md`](../../docs/BRIDGE.md).

## Desenvolvimento

```bash
cd apps/desktop
npm install          # o postinstall do electron precisa estar aprovado: npm install-scripts approve electron
npm test             # testes offline do domínio (node --test)
npm start            # sobe o app (backend em http://localhost:3000 por padrão)
```

Smoke visual (abre a janela com um backend falso e salva capturas): `npx electron --no-sandbox scripts/smoke.mjs <pasta>`.

## Empacotar

```bash
npm run dist:linux   # AppImage (qualquer distro, inclui Arch) + tar.gz em dist/
npm run dist:win     # instalador NSIS + portable (build no Windows, ou Linux com wine)
```

No Arch: `chmod +x "QualiFlow Hub-<versão>-linux-x86_64.AppImage"` e execute. O `tar.gz` serve de base para um PKGBUILD/AUR.

## Segurança

- `contextIsolation`, `sandbox`, CSP restritivo (`script-src 'self'`) e navegação externa bloqueada; links só abrem em `https` no navegador do sistema.
- Toda a rede passa pelo processo principal; o renderer só chama canais IPC (lista fixa de ações de board) e nunca recebe segredos.
- Chaves de IA e tokens de sessão ficam cifrados com `safeStorage` (cofre do SO). No Linux o Hub pede o Secret Service explicitamente (`--password-store=gnome-libsecret`: gnome-keyring, KWallet ou KeePassXC), porque o Chromium não o usa sozinho fora de GNOME/KDE (ex.: Hyprland); segredos antigos da chave local são migrados para o cofre na primeira abertura. Sem cofre (Linux sem keyring) ficam **salvos e cifrados com uma chave local** (`secrets.key`, modo 0600, na pasta de dados do app): persistem ao reabrir, mas só um cofre do SO protege de quem acessa a sua conta; a tela de Configurações avisa.
- Login OAuth: o app abre o navegador do sistema e faz polling no backend (mesmo fluxo da extensão).
- PAT do Azure (opcional, como na extensão): vai só ao backend no header `X-Azure-Pat`, tem prioridade sobre o login OAuth e fica cifrado (cofre do sistema ou chave local, como as demais chaves). A descoberta de organizações/projetos exige OAuth; com PAT informe organização e projeto à mão. O PAT nunca cruza a ponte com a extensão.
- Nada de Azure/IA é chamado direto: tudo via backend QualiFlow.

## Limitações conhecidas

- Jira: login e Gerador de CTs (carregar issue e salvar testes). As demais telas (matriz, runner, sustentação, métricas, relatório) são só Azure DevOps.
- Planning poker é de **uma máquina**: o facilitador digita os votos (não há sala compartilhada).
- Matriz, métricas e relatório usam o `dashboard` do backend, limitado aos 400 work items mais recentes.
- Sem data de conclusão por card no backend, o relatório e as métricas não mostram lead time/tempo de correção.
- O runner grava resultados por caso (passou/falhou/bloqueado + comentário + duração), sem resultado por passo nem anexos de evidência (a extensão cobre isso).
- O chat livre reaproveita `/api/assistant/chat` (instruções vão em `context.notes`, limitado a poucos KB). Um endpoint de chat genérico no backend é o próximo passo natural.
- Sem auto-update nem assinatura de código (instaladores Windows aparecerão como "não assinado").
