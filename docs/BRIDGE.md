# Ponte QualiFlow Hub <-> extensão (protocolo v1)

O Hub (`apps/desktop`) abre um servidor HTTP **somente em `127.0.0.1`** (porta padrão `47615`, configurável em `bridgePort`).
A extensão (service worker) é o cliente. Nada passa pela internet nem pelo backend: é comunicação local entre dois programas do mesmo computador.
Isto **não** é uma chamada a IA ou board, então não fere a regra "backend-first" do projeto.

## Pareamento e autenticação

1. No Hub: Configurações > Integração com a extensão > **Gerar código** (8 dígitos, vale 5 min, uso único).
2. Na extensão: Configurações > QualiFlow Hub > informe o código > **Parear**. A extensão recebe um token (32 bytes) e o guarda em `chrome.storage.local` (`hubToken`).
3. O Hub guarda só o **hash SHA-256** do token (`bridge-clients.json`, modo 0600). Todas as rotas, exceto `GET /v1/status` e `POST /v1/pair`, exigem `Authorization: Bearer <token>`.
4. Desparear: pelo Hub (revogar) ou pela extensão (`DELETE /v1/pair`). Se o Hub revoga, a extensão descobre no próximo ciclo (401) e esquece o token.

## Defesas

| Ameaça | Defesa |
|---|---|
| Página web chamando a ponte | Rejeita qualquer `Origin` que não seja `chrome-extension://`/`moz-extension://` (403) |
| DNS rebinding | Só aceita `Host: 127.0.0.1:<porta>` ou `localhost:<porta>` (403) |
| Outro usuário/rede | Bind apenas em loopback; token obrigatório |
| Adivinhar o código | 5 erros bloqueiam o pareamento por 1 min (429); comparação em tempo constante; código de uso único |
| Corpo abusivo | Máx. 256 KB (413); campos de texto cortados no servidor |
| Vazamento de segredos | O Hub **nunca devolve** segredos (`GET /v1/settings` só leva `SYNC_KEYS`). A extensão **envia** ao Hub, autenticada pelo token de pareamento, só a lista fixa `SECRET_SYNC_KEYS` (chaves Gemini/Groq, PAT, sessões Azure/Copilot/Jira); valores com espaço, caracteres de controle ou > 4096 são rejeitados e vazios nunca apagam o que o Hub tem |
| Backend via sync | A extensão pode enviar o `backendUrl` (só `http(s)://`), porque as sessões de login só valem no backend que as emitiu; o Hub avisa quando recebe configurações. Quem tem o token de pareamento (guardado só no storage da extensão) controla esse endereço: despareie no Hub se suspeitar |
| Comandos maliciosos | O Hub só manda `open-url`; a extensão só abre `https` em `dev.azure.com`, `*.visualstudio.com` e `*.atlassian.net` |
| Token enviado a outro host | A extensão só aceita `hubUrl` loopback `http` (senão volta ao padrão) |

## Rotas

| Método e rota | Auth | Descrição |
|---|---|---|
| `GET /v1/status` | não | `{app, protocol, version, paired}` (`paired` reflete o token enviado, se houver) |
| `POST /v1/pair` | código | `{code, client}` → `{token}` |
| `DELETE /v1/pair` | sim | Revoga o próprio token |
| `POST /v1/inbox` | sim | `{type:'card', card}` ou `{type:'failures', workItem, failures}` → vai para "Recebido da extensão" no Início do Hub |
| `POST /v1/usage` | sim | `{events:[...]}` (máx. 100): uso das IAs feito na extensão (provedor, modelo, tipo, requisições, tokens, `measured`, `nanoAiu` e, no Copilot, a cota real). Valores reais vêm do campo `usage` do backend; sem ele, são estimados. O Hub valida campos e limites, descarta duplicados e soma ao contador "Uso das IAs". Nunca leva texto, chaves ou tokens |
| `GET /v1/settings` | sim | Configurações **não secretas** do Hub |
| `POST /v1/settings` | sim | `{settings}`; aplica só `SYNC_KEYS` e `SECRET_SYNC_KEYS` válidas |
| `GET /v1/commands?after=N&wait=1` | sim | Long-poll (até 20 s). `{commands:[{id,type:'open-url',url}], last}`; fila em memória, TTL 10 min, máx. 50 |

## Fluxos

- **Extensão -> Hub:** botão **Enviar ao Hub** no modal do card (Azure/Jira). O Hub notifica, mostra no Início e oferece *Gerar CTs*, *Checklist* ou *Reportar bug*.
- **Hub -> extensão:** links de cards no Hub abrem no navegador **da extensão pareada** (quando online); senão, no navegador padrão. A extensão faz long-poll por alarme (`qualiflow-hub-poll`, 30 s).
- **Uso das IAs:** a extensão registra o uso de cada chamada de IA — o **real** devolvido pelo backend (`usage`) ou, se o backend for antigo, uma estimativa pelo tamanho do texto — e envia ao Hub a cada ciclo de 30 s quando pareada; se o Hub estiver fechado, os eventos esperam na fila local (máx. 300).
- **Sincronização:** ao **parear**, a extensão já envia ao Hub tudo o que tem (backend, IA e modelos, organização, projeto, Jira, **chaves de IA, PAT e logins**), então o Hub nasce preenchido. *Enviar ao Hub* repete isso; *Importar do Hub* traz de volta só as configurações não secretas.

## Testes

- `cd apps/desktop && npm test` (regras puras: `tests/bridge.test.js`).
- `cd apps/extension && npm test` (`tests/domain/hubBridge.test.js`).
- Integração (servidor real do Hub + código real da extensão, incluindo ataques): `cd apps/desktop && npx electron --no-sandbox scripts/bridge-smoke.mjs <pasta-temporaria>`.

## Limitações

- Falhas do runner da extensão ainda não têm botão de envio (a rota `failures` e o payload já existem).
- Só Chrome/Chromium (a extensão é MV3). O Hub precisa estar aberto; a extensão tenta de novo a cada 30 s.
- Uma porta fixa: se estiver ocupada, troque `bridgePort` e o endereço na extensão.
