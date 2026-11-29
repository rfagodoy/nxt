# Aderência — Etapa 1: críticos de segurança da aplicação — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os itens críticos e altos da Etapa 1 de `docs/ANALISE-DE-ADERENCIA.md`: S-28 (redirecionamento aberto), S-04 (IP forjável), S-46 + D-16 + S-33 + S-36 (só o web publicado, métodos e versão do nginx), S-45 (leitura/gravação de `/settings`), S-23 (Responsáveis), S-02/S-03 (login uniforme).

**Architecture:** O navegador fala só com o Next (nginx publica só o web, exceto `/api/health`). O Next fala com a API por um endereço interno lido em tempo de execução (`NXT_API_URL`), nunca embutido no bundle. O IP do cliente nasce no nginx (`X-Real-IP` sobrescrito), o Next o repassa como `x-forwarded-for`, e a API só o aceita quando a conexão vem de loopback. As regras novas ficam em funções puras com teste unitário, chamadas pelos controllers/services.

**Tech Stack:** NestJS 11, Next.js (App Router, route handlers), Prisma 6 / SQL Server, Vitest, nginx.

**Spec:** `docs/ANALISE-DE-ADERENCIA.md` (itens citados + "Decisões do PO"); roteiro em `docs/superpowers/plans/2026-11-29-aderencia-roteiro.md`.

## Global Constraints

- Branch `aderencia-1-criticos` a partir de `master`; um commit por tarefa; um PR no fim.
- Nomes novos em português (decisão do PO, A-08), exceto o que o framework impõe.
- Testes: `npx vitest run` em `apps/api` e `apps/web` devem continuar 100% verdes; `npx tsc --noEmit` e `npm run lint` sem erro nos dois.
- Arquivos `.ps1` com BOM UTF-8 e `.sh` com LF: `node tools/check-deploy-scripts.mjs` tem de passar.
- Mensagens ao usuário em português, sem termo técnico.
- Nada de segredo real em teste, exemplo ou commit.

## Review Focus

1. `callbackUrl` com `/\evil.com`, `javascript:`, `https://x`, string de 3000 caracteres → sempre cai em `/dashboard`; `/contratos?x=1#a` passa intacto. (Testes na Tarefa 1.)
2. Requisição direta à API (porta 3001) vinda de fora com `X-Forwarded-For: 1.2.3.4` → a API usa o IP da conexão, não o do cabeçalho. (Teste na Tarefa 2.)
3. Usuário comum faz `PUT /settings/nxt:qualquer:coisa` ou `GET /settings/nxt:settings:smtp` → 403; o layout de colunas e as preferências `nxt:me:` continuam gravando. (Testes na Tarefa 5.)
4. Usuário comum troca os Responsáveis de um contrato de **outra** organização, ou coloca como responsável um usuário de outra organização → recusado sem gravar nada. (Testes na Tarefa 6.)
5. Após 5 falhas com um e-mail que **não existe**, a 6ª resposta é a mesma 423 que um e-mail existente bloqueado recebe. (Teste na Tarefa 7.)

---

### Task 1: Redirecionamento só para dentro do sistema (S-28)

**Files:**
- Create: `apps/web/src/lib/destino-interno.ts`
- Test: `apps/web/src/lib/destino-interno.test.ts`
- Modify: `apps/web/src/app/(auth)/sign-in/[[...sign-in]]/page.tsx:11`
- Modify: `apps/web/src/lib/http.ts:20-23` (só passa a montar `callbackUrl` com o caminho atual; já é interno, mas o leitor é quem valida)

**Interfaces:**
- Produces: `export function destinoInterno(destino: unknown, padrao = '/dashboard'): string`

- [ ] **Step 1: Write the failing test** — `describe('destinoInterno')` com `it.each`:
  - devolve o próprio valor: `'/contratos'`, `'/contratos?aba=2#x'`, `'/modules/parceiros/abc'`, `'/%2F%2Fevil.com'` (codificado, o navegador fica na mesma origem)
  - devolve `'/dashboard'`: `null`, `undefined`, `42`, `''`, `'contratos'`, `'//evil.com'`, `'/\\evil.com'`, `'\\\\evil.com'`, `'https://evil.com'`, `'javascript:alert(1)'`, `'/' + 'a'.repeat(2001)`
  - `destinoInterno('https://evil.com', '/x')` → `'/x'`
- [ ] **Step 2:** `cd apps/web && npx vitest run src/lib/destino-interno.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3: Implement** seguindo o algoritmo do padrão (seção 2.16): recusa não-string e `> 2000`; exige `^\/(?![\/\\])`; resolve com `new URL(destino, 'https://interno.invalid')`; recusa se `origin` mudou; devolve `pathname+search+hash` só se ainda casar a regex; qualquer exceção → `padrao`.
- [ ] **Step 4:** No `sign-in`, `const callbackUrl = destinoInterno(params.get('callbackUrl'))`. Mesmo teste → PASS; `npx tsc --noEmit` → sem erro.
- [ ] **Step 5: Commit** `fix(web): login só volta para caminho interno (S-28)`

### Task 2: IP do cliente só de proxy local, na API (S-04, lado API)

**Files:**
- Modify: `apps/api/src/auth/request-context.ts`
- Test: `apps/api/src/auth/request-context.test.ts`

**Interfaces:**
- Produces: `clientContext(req: Request): ClientContext` (assinatura atual, comportamento novo) e `export const ENDERECOS_LOCAIS: ReadonlySet<string>` = `{'127.0.0.1', '::1', '::ffff:127.0.0.1'}`

- [ ] **Step 1: Write the failing test** — monta `req` falso `{ headers, socket: { remoteAddress }, ip }`:
  - conexão `127.0.0.1` + `x-forwarded-for: '10.0.0.5'` → `ip === '10.0.0.5'`
  - conexão `::ffff:127.0.0.1` + `'1.1.1.1, 10.0.0.5'` → `'10.0.0.5'` (**último** item)
  - conexão `203.0.113.9` + `'1.2.3.4'` → `'203.0.113.9'` (cabeçalho ignorado)
  - conexão local sem cabeçalho → `'127.0.0.1'`
  - `user-agent` com 500 caracteres → cortado em 300
- [ ] **Step 2:** `cd apps/api && npx vitest run src/auth/request-context.test.ts` → FAIL nos casos 1–3.
- [ ] **Step 3: Implement**: `direto = req.socket?.remoteAddress ?? req.ip`; se `ENDERECOS_LOCAIS.has(direto)` e há cabeçalho, usa o último item não vazio; senão `direto`. Atualizar o comentário do arquivo explicando o porquê (padrão 2.2).
- [ ] **Step 4:** Teste → PASS.
- [ ] **Step 5: Commit** `fix(api): IP do cliente só vale vindo de proxy local (S-04)`

### Task 3: Web fala com a API por endereço interno e repassa o IP real (S-04 lado web, S-46)

**Files:**
- Create: `apps/web/src/lib/api-interna.ts` (com `import 'server-only'`)
- Test: `apps/web/src/lib/api-interna.test.ts`
- Modify (trocar `process.env.NEXT_PUBLIC_API_URL ?? ''` e o repasse de `x-forwarded-for`): `apps/web/src/app/api/auth/{login,logout,refresh,reset-password,forgot-password,session}/route.ts`, `apps/web/src/app/bff/[...path]/route.ts`, `apps/web/src/lib/auth-cookies.ts`, `apps/web/src/lib/http-server.ts`
- Modify: `apps/web/.env.example` (`NXT_API_URL=http://127.0.0.1:3001`, remover `NEXT_PUBLIC_API_URL`)

**Interfaces:**
- Produces: `export function urlDaApi(): string` — `process.env.NXT_API_URL || 'http://127.0.0.1:3001'`, sem barra final; lido a cada chamada (não no import), para valer em tempo de execução.
- Produces: `export function ipDoCliente(cabecalhos: Headers): string | undefined` — lê `x-real-ip` (posto pelo nginx, que o sobrescreve); devolve só se casar `/^[0-9a-fA-F:.]{2,45}$/`.
- Produces: `export function cabecalhoDeIp(cabecalhos: Headers): Record<string, string>` — `{ 'x-forwarded-for': ip }` ou `{}`.
- Consumes: Task 2 (a API aceita o `x-forwarded-for` porque o Next conecta por loopback).

- [ ] **Step 1: Write the failing test**: `urlDaApi()` com env vazio → `'http://127.0.0.1:3001'`; com `'http://10.0.0.2:4000/'` → sem a barra; `ipDoCliente` com `x-real-ip: '10.0.0.5'` → `'10.0.0.5'`; com `x-forwarded-for: '1.2.3.4'` e sem `x-real-ip` → `undefined`; com `x-real-ip: '1.2.3.4<script>'` → `undefined`. (Mockar `server-only` com `vi.mock('server-only', () => ({}))`.)
- [ ] **Step 2:** `cd apps/web && npx vitest run src/lib/api-interna.test.ts` → FAIL.
- [ ] **Step 3: Implement** o módulo; trocar todas as 7 leituras de `NEXT_PUBLIC_API_URL` por `urlDaApi()` e todo `req.headers.get('x-forwarded-for')` por `ipDoCliente(req.headers)`. No BFF, `forward()` passa também `cabecalhoDeIp(req.headers)` (a auditoria da API passa a ver o IP real em toda chamada, não só no refresh). `tryRefresh(store, clientIp)` mantém a assinatura.
- [ ] **Step 4:** `grep -rn "NEXT_PUBLIC_API_URL\|get('x-forwarded-for')" apps/web/src` → nenhuma ocorrência; testes do web → PASS; `npx tsc --noEmit` → sem erro.
- [ ] **Step 5: Commit** `fix(web): API por endereço interno e IP real vindo do nginx (S-04, S-46)`

### Task 4: Publicar só o web — nginx, serviços e instaladores (S-46, D-16, S-33, S-36)

**Files:**
- Modify: `deploy/nginx/nxt.conf`
- Modify: `apps/api/src/main.ts:85-86`
- Modify: `deploy/windows/nxt-web.xml:13`, `deploy/linux/nxt-web.service:24`
- Modify: `deploy/windows/install-nxt.ps1:185`, `deploy/linux/install-nxt.sh:153` (e a lista `GERENCIADAS`, se o web.env tiver uma)
- Modify: `deploy/README.md` (seção do nginx, linha ~129, e "Ainda não coberto")
- Test: `tools/check-deploy-scripts.mjs` (nova verificação 3)

**Interfaces:**
- Consumes: Task 3 (`NXT_API_URL`).

- [ ] **Step 1: Write the failing check** — acrescentar a `tools/check-deploy-scripts.mjs` a verificação "3. O nginx não publica a API": lê `deploy/nginx/nxt.conf` e falha se existir `location /api/` (prefixo) ou `proxy_pass http://nxt_api` fora de `location = /api/health`; falha se faltar `server_tokens off;`; falha se `X-Forwarded-For` não for `$remote_addr`. Também falha se algum `deploy/**` contiver `NEXT_PUBLIC_API_URL`.
- [ ] **Step 2:** `node tools/check-deploy-scripts.mjs` → FAIL apontando as 4 coisas.
- [ ] **Step 3: Implement**:
  - nginx: remover `location /api/`; criar `location = /api/health { proxy_pass http://nxt_api; }` (monitoramento); `location /` com `proxy_read_timeout 120s` e `proxy_send_timeout 120s` (a exportação grande passa agora pelo BFF); `proxy_set_header X-Real-IP $remote_addr;` e `proxy_set_header X-Forwarded-For $remote_addr;` (sobrescreve, não acrescenta); `server_tokens off;`; recusa de método no `server` TLS: `if ($request_method !~ ^(GET|HEAD|POST|PUT|PATCH|DELETE)$) { return 405; }`. Comentário dizendo por que a API não é publicada (decisão do PO de 29/11/2026).
  - `main.ts`: `await app.listen(port, process.env.HOST || '127.0.0.1')` e o log com o host.
  - Serviços do web: `npm run start -- -H 127.0.0.1` (Windows: `<arguments>/c npm run start -- -H 127.0.0.1</arguments>`).
  - Instaladores: gravar `NXT_API_URL=http://127.0.0.1:3001` no web.env no lugar de `NEXT_PUBLIC_API_URL=/api`; numa atualização, remover a linha antiga do web.env existente.
  - `deploy/README.md`: explicar que só o web é publicado, que `/api/health` fica aberto para monitoramento e que integrações futuras ganham `location` própria.
- [ ] **Step 4:** `node tools/check-deploy-scripts.mjs` → PASS; `cd apps/api && npx tsc --noEmit` → sem erro.
- [ ] **Step 5: Commit** `fix(deploy): nginx publica só o web; API e web ouvem em 127.0.0.1 (S-46, D-16)`

### Task 5: `/settings` com regra por chave (S-45)

**Files:**
- Create: `apps/api/src/settings/regras-das-chaves.ts`
- Test: `apps/api/src/settings/regras-das-chaves.test.ts`
- Modify: `apps/api/src/settings/settings.controller.ts` (substitui a checagem de `ORG_CONFIG_PREFIX` no `put` e aplica a regra no `get`/`getMany`)

**Interfaces:**
- Produces:
  ```ts
  export type Quem = 'todos' | 'admin' | 'ninguem'
  export interface RegraDaChave { leitura: Quem; gravacao: Quem }
  export function regraDaChave(chave: string): RegraDaChave
  export function pode(quem: Quem, papeis: string[]): boolean
  ```

- [ ] **Step 1: Levantar os prefixos em uso** — `grep -rn "pushSetting\|lerSetting\|pullSetting\|/api/settings" apps/web/src` e anotar no topo do arquivo de regras a lista de prefixos que a web grava hoje (esperado: `nxt:settings:`, `nxt:me:`, `nxt:columns:`, `nxt:sections:`, `nxt:fields:`, `nxt:views:`). Prefixo que a web usa e não estiver nessa lista entra como `todos/todos` **com comentário de quem usa**; nada pode quebrar.
- [ ] **Step 2: Write the failing test**:
  - `nxt:settings:smtp` e `nxt:settings:smtp:qualquer` → `{ leitura: 'ninguem', gravacao: 'ninguem' }` (tem endpoint próprio em notifications)
  - `nxt:secret-box:v1` → `ninguem/ninguem`
  - `nxt:settings:contratos:tipos` → `{ leitura: 'todos', gravacao: 'admin' }`
  - `nxt:me:densidade`, `nxt:columns:contratos`, `nxt:sections:parceiros:order` → `todos/todos`
  - `nxt:inventada:x`, `''`, `'qualquer'` → `ninguem/ninguem`
  - `pode('admin', ['user'])` → false; `pode('admin', ['admin'])` → true; `pode('ninguem', ['admin'])` → false
- [ ] **Step 3:** `cd apps/api && npx vitest run src/settings/regras-das-chaves.test.ts` → FAIL.
- [ ] **Step 4: Implement** as duas funções e aplicar no controller: `get` e `put` lançam `ForbiddenException('Esta configuração não pode ser lida por aqui.' / '...alterada por aqui.')` quando `!pode(...)`; `getMany` devolve `null` para a chave sem leitura (não 403 — a hidratação em lote não pode cair inteira).
- [ ] **Step 5:** Testes da api → PASS (inclui `settings-scope.test.ts`, que não pode mudar de comportamento).
- [ ] **Step 6: Commit** `fix(api): configurações com regra de leitura e gravação por chave (S-45)`

### Task 6: Responsáveis — globais só admin e tudo da mesma organização (S-23)

**Files:**
- Create: `apps/api/src/role-assignments/regras-dos-responsaveis.ts`
- Test: `apps/api/src/role-assignments/regras-dos-responsaveis.test.ts`
- Modify: `apps/api/src/role-assignments/role-assignments.controller.ts:26-30`, `role-assignments.service.ts` (`setForEntity`)
- Modify: comentário de `apps/api/src/auth/rbac-coverage.test.ts:10-12` (a exceção agora vale só para CONTRATO/PARCEIRO)

**Interfaces:**
- Produces: `export function exigeAdmin(entityType: string, entityId?: string): boolean` — `false` só para `CONTRATO` ou `PARCEIRO` **com** `entityId`; `true` para `ORG`, `EMPRESA`, `UNIDADE` (a estrutura da organização já é só de admin) e para qualquer tipo sem `entityId`.
- Produces (no service): `private async conferirAlvo(organizationId, entityType, entityId, items): Promise<void>` — lança `NotFoundException('Cadastro não encontrado.')` se a entidade não for da organização (`contract`, `partner`, `groupCompany`, `orgUnit` com `{ id: entityId, organizationId }`); `BadRequestException('Há responsável que não é usuário desta organização.')` se `user.count({ where: { id: { in }, organizationId } })` ≠ quantidade de ids distintos; `BadRequestException('Há papel que não existe no catálogo.')` se algum `papelId` não estiver em `catalogoDePapeis(organizationId)`.

- [ ] **Step 1: Write the failing test** de `exigeAdmin`: `('CONTRATO','c1')`→false, `('PARCEIRO','p1')`→false, `('CONTRATO', undefined)`→true, `('ORG')`→true, `('EMPRESA','e1')`→true, `('UNIDADE','u1')`→true. E um teste de `setForEntity` com prisma falso (objeto com `vi.fn()`), cobrindo: contrato de outra organização → rejeita e **não chama** `$transaction`; usuário de outra organização → rejeita sem gravar; papel inexistente → rejeita sem gravar; caso válido → grava.
- [ ] **Step 2:** `cd apps/api && npx vitest run src/role-assignments` → FAIL.
- [ ] **Step 3: Implement**: no controller, `if (exigeAdmin(dto.entityType, dto.entityId) && !actor.roles.includes('admin')) throw new ForbiddenException('Responsáveis desta área são definidos por administradores.')`; no service, `conferirAlvo` antes do `findMany` do estado anterior.
- [ ] **Step 4:** Testes da api → PASS.
- [ ] **Step 5: Commit** `fix(api): Responsáveis globais só por admin e sempre da mesma organização (S-23)`

### Task 7: Login com a mesma resposta e o mesmo tempo (S-02, S-03)

**Files:**
- Modify: `apps/api/src/auth/auth.service.ts:70-109`
- Create: `apps/api/src/auth/login-uniforme.test.ts`

**Interfaces:**
- Produces (no service): `private async bloqueadoPorEmail(email: string): Promise<boolean>` — conta `loginEvent` com `{ email, success: false, reason: { in: ['user_not_found','bad_password','inactive'] }, createdAt: { gte: agora - LOCK_MINUTES } }` e devolve `>= MAX_FAILED_ATTEMPTS`.
- Produces: `const HASH_DESCARTAVEL: Promise<string>` no módulo, gerado uma vez com `hashPassword(randomBytes(16).toString('hex'))`.

- [ ] **Step 1: Write the failing test** com prisma, ipThrottle e mailer falsos e `verifyPassword` espionado:
  - e-mail inexistente → lança 401 `'Credenciais inválidas'` **e** `verifyPassword` foi chamado 1 vez
  - e-mail inexistente com 5 falhas recentes no `loginEvent` → lança 423 com a mesma mensagem que a conta existente bloqueada
  - conta existente bloqueada → 423 e `verifyPassword` chamado (o tempo não denuncia)
  - usuário inativo com senha certa → 401 `'Credenciais inválidas'` (igual à senha errada)
- [ ] **Step 2:** `cd apps/api && npx vitest run src/auth/login-uniforme.test.ts` → FAIL.
- [ ] **Step 3: Implement**: busca o usuário; **sempre** roda `verifyPassword(password, user?.passwordHash ?? await HASH_DESCARTAVEL)`; bloqueado = `user ? lockedUntil > agora : await bloqueadoPorEmail(norm)`; mantém a ordem de auditoria (`user_not_found`, `locked`, `bad_password`, `inactive`) e a mensagem 423 existente para os dois casos de bloqueio.
- [ ] **Step 4:** Todos os testes da api → PASS; `npx tsc --noEmit` → sem erro.
- [ ] **Step 5: Commit** `fix(api): login responde igual para conta inexistente e senha errada (S-02, S-03)`

### Task 8: Fechamento da etapa

**Files:**
- Modify: `CHANGELOG.md` (`## [Não lançado]` → `### Segurança`)
- Modify: `docs/ANALISE-DE-ADERENCIA.md` (status dos itens S-02, S-03, S-04, S-23, S-28, S-33, S-36, S-45, S-46, D-16 → Conforme, evidência = PR)

- [ ] **Step 1:** `npx vitest run` em `apps/api` e `apps/web`, `npx tsc --noEmit` nos dois, `npm run lint`, `node tools/check-deploy-scripts.mjs` → tudo verde; anotar a contagem de testes.
- [ ] **Step 2:** CHANGELOG em linguagem de quem usa/instala: login volta só para páginas do próprio sistema; o servidor só publica o sistema web (atualização: rodar o instalador de novo, que ajusta o nginx e o `web.env`); configurações sensíveis deixam de ser lidas por usuários comuns; Responsáveis de empresa, unidade e globais só por administradores; bloqueio de tentativas vale também para e-mail inexistente.
- [ ] **Step 3: Commit** `docs: etapa 1 da aderência ao padrão` e abrir o PR (sem tag, sem release).
