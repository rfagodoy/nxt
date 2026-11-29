# Aderência — Etapa 2: sessão e acesso — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os itens da Etapa 2 de `docs/ANALISE-DE-ADERENCIA.md`: S-14, S-15, S-16, S-17 (sessão conferida a cada requisição e com teto), S-18, S-19, C-08 (toda rota declara a permissão, varredura no CI e catálogo), S-05, S-06, S-10, S-09 (senha provisória com troca imposta pelo servidor, seed sem senha padrão, lista maior de senhas fracas), S-24 (último admin em transação serializável), L-08 (trilha de papel e status de usuário), S-47 (e-mail em mais de uma organização), S-25b e S-25c (IDOR testado e prova por chamada direta).

**Architecture:** O access token passa a levar `sv` (versão da sessão do usuário), `auth_time` (início da sessão) e `trocar_senha`. A cada requisição o `JwtStrategy` confere `sv`, status e papel contra o banco, com um cache em memória de poucos segundos que o próprio processo esvazia quando muda a versão; qualquer inativação, troca de senha ou de papel incrementa `sessionVersion` e o token antigo morre na hora. O refresh guarda o início da sessão e recusa passar do teto (`AUTH_SESSION_MAX_HOURS`, padrão 12). A permissão é uma **declaração** obrigatória (`@Public`, `@Autenticado`, `@Roles`) lida por uma função pura (`declaracaoDeAcesso`) que o `RolesGuard` global, o teste de varredura e o gerador do catálogo usam igual: sem declaração, o guard nega. Um segundo guard global recusa com 403 `TROCA_DE_SENHA_OBRIGATORIA` tudo o que não for marcado com `@PermiteSenhaProvisoria()` enquanto o usuário tiver a marca. No web, a sessão expõe a marca e o shell mostra só a tela de troca.

**Tech Stack:** NestJS 11, Passport JWT, Prisma 6 / SQL Server, Vitest, Next.js (App Router).

**Spec:** `docs/ANALISE-DE-ADERENCIA.md` (itens citados, "Decisões do PO" e "Definições para a execução"); roteiro em `docs/superpowers/plans/2026-11-29-aderencia-roteiro.md`, seção "Execução paralela".

## Global Constraints

- Worktree `C:\sistemas\nxt-ad-e2`, branch `aderencia-e2` (a partir de `aderencia-padrao`); um commit por tarefa; sem push e sem PR.
- Banco próprio `nxt_ad_e2` (cópia dos `.env` com só o nome do banco trocado); o `.env` nunca aparece em log, commit ou relatório.
- Migração única `packages/database/prisma/migrations/20261130020000_versao_de_sessao`, em transação, como as existentes. No `schema.prisma` só `User`, `RefreshToken` e o model novo `UserAuditLog`.
- Donos: `login()` do `auth.service.ts`, `settings/*` e `role-assignments/*` são da E1 — nesses só entra o decorator de declaração (e, no `login()`, uma linha para S-47, em commit `[toca E1]`). `lib/http.ts`, `middleware.ts` e `app/api/auth/*` do web não são mexidos. `CHANGELOG.md`, versão e `docs/ANALISE-DE-ADERENCIA.md` ficam para a integração.
- Nomes novos em português, exceto o que o framework impõe. Mensagens ao usuário sem termo técnico.
- `npx vitest run` no pacote mexido antes de cada commit; no fim `tsc --noEmit` e `npm run lint` em api e web, `vitest` em todos os pacotes e `node tools/check-deploy-scripts.mjs`.

## Review Focus

1. Admin inativa um usuário logado → a próxima requisição dele (mesmo com access token ainda válido) recebe 401. Idem ao trocar o papel e ao redefinir a senha. (Tarefas 5 e 7.)
2. Handler novo sem `@Public`/`@Autenticado`/`@Roles` → o teste de varredura reprova e o guard responde 403. (Tarefas 2 e 3.)
3. Usuário com senha provisória chama `GET /contracts` direto na API → 403 com `codigo: 'TROCA_DE_SENHA_OBRIGATORIA'`; `GET /auth/me`, `POST /auth/change-password` e `POST /auth/logout` funcionam. (Tarefa 6.)
4. Duas requisições simultâneas rebaixando os dois últimos admins → no máximo uma passa. (Tarefa 7.)
5. Rodar o seed de novo com o admin inativo/rebaixado → continua inativo/rebaixado, senha intacta. (Tarefa 10.)
6. Usuário da organização A pede/edita/apaga id da organização B → 404/403 e o registro de B não muda. (Tarefas 12 e 13.)

---

### Task 1: Campos de sessão, senha provisória e trilha de usuários no banco

**Files:**
- Modify: `packages/database/prisma/schema.prisma` (`User`, `RefreshToken`, novo `UserAuditLog`)
- Create: `packages/database/prisma/migrations/20261130020000_versao_de_sessao/migration.sql`

**Interfaces:**
- `User.sessionVersion Int @default(0)`, `User.mustChangePassword Boolean @default(false)`
- `RefreshToken.sessionStartedAt DateTime @default(now())`
- `UserAuditLog { id, organizationId, userId, autorId?, autor, evento, changes (NVarChar(Max), JSON em texto), createdAt }`, sem FK (sobrevive ao usuário), índices `(organizationId, createdAt)` e `(userId)`.

- [ ] **Step 1:** Editar o schema e escrever a migração à mão: `ALTER TABLE users ADD sessionVersion INT NOT NULL DEFAULT 0, mustChangePassword BIT NOT NULL DEFAULT 0`; `UPDATE users SET mustChangePassword = 1` por `EXEC` (todos os existentes trocam uma vez — decisão do PO); `ALTER TABLE refresh_tokens ADD sessionStartedAt DATETIME2 NOT NULL DEFAULT CURRENT_TIMESTAMP` + `UPDATE ... = createdAt`; `CREATE TABLE user_audit_logs`.
- [ ] **Step 2:** Criar `nxt_ad_e2`, `npm run db:deploy`, seed, seed-demo → sem erro; `prisma migrate diff --from-migrations --to-schema-datamodel` → vazio.
- [ ] **Step 3:** `npx prisma generate`; `npx tsc --noEmit` em api → sem erro.
- [ ] **Step 4: Commit** `feat(database): versão de sessão, senha provisória e trilha de usuários (S-14, S-05, L-08)`

### Task 2: Declaração obrigatória de acesso e guard que nega sem ela (S-18)

**Files:**
- Create: `apps/api/src/auth/acesso.decorators.ts`, `apps/api/src/auth/declaracao-de-acesso.ts`
- Test: `apps/api/src/auth/declaracao-de-acesso.test.ts`, `apps/api/src/auth/roles.guard.test.ts`
- Modify: `apps/api/src/auth/roles.guard.ts`, `apps/api/src/auth/jwt-auth.guard.ts`, `apps/api/src/app.module.ts` (APP_GUARD)

**Interfaces:**
- Produces: `Autenticado()`, `PermiteSenhaProvisoria()` (decorators); `Public` e `Roles` continuam.
- Produces: `type DeclaracaoDeAcesso = { tipo: 'publica' } | { tipo: 'autenticado' } | { tipo: 'papeis'; papeis: string[] }`; `declaracaoDeAcesso(handler: Function, classe: Function): DeclaracaoDeAcesso | null` — a do handler vence a da classe; dentro de um mesmo nível, `publica` > `papeis` > `autenticado`.

- [ ] **Step 1: Write the failing test** — classes falsas com decorators: handler sem nada e classe sem nada → `null`; classe `@Autenticado` + handler `@Roles('admin')` → papeis; classe `@Roles('admin')` + handler `@Autenticado` → autenticado; handler `@Public` → publica. Guard: sem declaração → `ForbiddenException`; `@Autenticado` com usuário → true; `@Roles('admin')` com `user` → 403; com admin → true; `@Public` sem usuário → true.
- [ ] **Step 2:** `npx vitest run src/auth/declaracao-de-acesso.test.ts src/auth/roles.guard.test.ts` → FAIL.
- [ ] **Step 3: Implement** e registrar `RolesGuard` como `APP_GUARD` depois do `JwtAuthGuard`. O `JwtAuthGuard` passa a usar `declaracaoDeAcesso` para saber se é pública.
- [ ] **Step 4:** Testes → PASS (os outros da api podem quebrar até a Tarefa 3; rodar só estes).
- [ ] **Step 5: Commit** `feat(api): toda rota declara o acesso e o guard nega sem declaração (S-18)`

### Task 3: Declaração em todos os controllers + varredura por reflexão (S-18, S-19)

**Files:**
- Modify: todos os `*.controller.ts` que não declaram (classe com `@Autenticado()`; as rotas de admin já declaradas continuam); `contracts.controller.ts` e `partners.controller.ts`: `DELETE :id` com `@Roles('admin')`; `auth.controller.ts`: `me` e `change-password` com `@Autenticado()` + `@PermiteSenhaProvisoria()`; `health.controller.ts`, `settings`, `role-assignments` (só o decorator de classe).
- Create: `apps/api/src/auth/rotas-da-api.ts` (varre `AppModule` por `Reflect.getMetadata('imports'|'controllers')`, recursivo, incluindo módulos dinâmicos), `apps/api/src/auth/declaracao-de-rotas.test.ts`

**Interfaces:**
- Produces: `interface RotaDaApi { controlador: string; metodo: string; verbo: string; caminho: string; acesso: DeclaracaoDeAcesso | null; senhaProvisoria: boolean }`; `rotasDaApi(modulo: Function): RotaDaApi[]` (ordenado por caminho e verbo).

- [ ] **Step 1: Write the failing test** — `rotasDaApi(AppModule)`: tem mais de 100 rotas e inclui os 24 controllers (conferência mínima contra lista vazia por erro de reflexão); **nenhuma** com `acesso === null` (mensagem lista as faltantes); `DELETE /contracts/:id` e `DELETE /partners/:id` são `papeis ['admin']`; as públicas são exatamente login, refresh, logout, forgot-password, reset-password e health; as liberadas com senha provisória são só `GET /auth/me` e `POST /auth/change-password` (o logout é pública).
- [ ] **Step 2:** `npx vitest run src/auth/declaracao-de-rotas.test.ts` → FAIL (rotas sem declaração).
- [ ] **Step 3: Implement** os decorators nos controllers.
- [ ] **Step 4:** Toda a suíte da api → PASS (inclusive `rbac-coverage.test.ts`, que continua valendo).
- [ ] **Step 5: Commit** `feat(api): declaração de acesso em todas as rotas e varredura no CI (S-18, S-19)`

### Task 4: Catálogo de rotas e permissões gerado (C-08)

**Files:**
- Create: `apps/api/src/auth/catalogo-de-rotas.ts`, `apps/api/src/auth/catalogo-de-rotas.test.ts`, `tools/rotas-e-permissoes.mjs`, `docs/rotas-e-permissoes.md`

**Interfaces:**
- Produces: `catalogoEmMarkdown(rotas: RotaDaApi[]): string` (tabela por controlador: verbo, caminho `/api/...`, acesso em português — "Pública", "Qualquer usuário autenticado", "Só administrador"; marca de senha provisória).
- `node tools/rotas-e-permissoes.mjs` confere (sai 1 se o arquivo estiver desatualizado); `--gerar` regrava. Por baixo roda o teste com `NXT_GERAR_ROTAS=1`.

- [ ] **Step 1: Write the failing test** — `catalogoEmMarkdown` com 3 rotas falsas produz as linhas esperadas; e o teste de conferência: o conteúdo de `docs/rotas-e-permissoes.md` é igual a `catalogoEmMarkdown(rotasDaApi(AppModule))` (com `NXT_GERAR_ROTAS=1` grava em vez de comparar).
- [ ] **Step 2:** FAIL (módulo e arquivo não existem).
- [ ] **Step 3: Implement** e gerar o arquivo com `node tools/rotas-e-permissoes.mjs --gerar`.
- [ ] **Step 4:** `node tools/rotas-e-permissoes.mjs` → "em dia"; suíte da api → PASS.
- [ ] **Step 5: Commit** `docs(api): catálogo de rotas e permissões gerado dos metadados (C-08)`

### Task 5: Sessão conferida a cada requisição e com teto absoluto (S-14, S-15, S-16, S-17)

**Files:**
- Create: `apps/api/src/auth/cache-de-sessao.ts`, `apps/api/src/auth/sessao.ts` (regras puras)
- Test: `apps/api/src/auth/cache-de-sessao.test.ts`, `apps/api/src/auth/sessao.test.ts`, `apps/api/src/auth/jwt.strategy.test.ts`, `apps/api/src/auth/refresh-teto.test.ts`
- Modify: `apps/api/src/auth/jwt.strategy.ts`, `apps/api/src/auth/jwt.constants.ts`, `apps/api/src/auth/auth.service.ts` (fora do `login()`: `refresh`, `issueTokens`, `signAccess`, `revokeAllForUser`, `changePassword`, `resetPassword`)

**Interfaces:**
- Produces: `class CacheDeSessao { constructor(ttlMs: number, agora?: () => number); obter(id, carregar): Promise<EstadoDaSessao | null>; esquecer(id): void }` e `export const cacheDeSessao` (singleton do processo, TTL `AUTH_SESSION_CACHE_MS`, padrão 5000).
- Produces: `interface EstadoDaSessao { versao: number; status: string; papel: string; trocarSenha: boolean }`; `motivoDeRecusa(payload, estado): string | null` ('usuario-inexistente' | 'inativo' | 'versao' | 'papel' | null); `passouDoTeto(inicio: Date, agora: Date, horas: number): boolean`.
- Produces: `SESSION_MAX_HOURS = Number(process.env.AUTH_SESSION_MAX_HOURS || 12)`.
- Produces (service): `async encerrarSessoes(userId: string): Promise<void>` — incrementa `sessionVersion`, revoga os refresh e esquece o cache. `issueTokens(user, ctx, inicio = new Date())`.

- [ ] **Step 1: Write the failing tests** — cache: segunda leitura dentro do TTL não chama `carregar`; depois do TTL chama; `esquecer` força nova leitura. `motivoDeRecusa`: versão diferente → 'versao'; inativo → 'inativo'; papel mudou → 'papel'. Strategy com prisma falso: `sv` igual e ativo → devolve o payload com `trocar_senha` do banco; `sv` diferente → `UnauthorizedException`. Refresh: registro com `sessionStartedAt` de 13 h atrás → 401 e revoga; de 1 h → emite novo par levando o mesmo `sessionStartedAt`. `changePassword`/`resetPassword` → `sessionVersion: { increment: 1 }`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement**. `signAccess` passa a levar `sv`, `trocar_senha` e `auth_time`. `revokeAllForUser` vira alias de `encerrarSessoes` (o reuso de refresh também derruba os access tokens).
- [ ] **Step 4:** Suíte da api → PASS.
- [ ] **Step 5: Commit** `feat(api): sessão conferida no banco a cada requisição e com teto de duração (S-14, S-15, S-16, S-17)`

### Task 6: Troca de senha obrigatória imposta pelo servidor (S-05)

**Files:**
- Create: `apps/api/src/auth/troca-de-senha.guard.ts`, test `troca-de-senha.guard.test.ts`
- Modify: `apps/api/src/app.module.ts` (APP_GUARD), `auth.service.ts` (`changePassword` e `resetPassword` limpam a marca), `auth.controller.ts` (`me` devolve `trocarSenha`)

**Interfaces:**
- Produces: `CODIGO_TROCA_DE_SENHA = 'TROCA_DE_SENHA_OBRIGATORIA'`; o guard lança `ForbiddenException({ statusCode: 403, codigo, message: 'Troque sua senha para continuar.' })`.

- [ ] **Step 1: Write the failing test** — usuário com `trocar_senha: true` em rota sem `@PermiteSenhaProvisoria` → 403 com `codigo`; com a marca → true; sem a marca → true; rota pública sem usuário → true.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** Suíte → PASS.
- [ ] **Step 5: Commit** `feat(api): senha provisória só deixa trocar a senha (S-05)`

### Task 7: Usuários — provisória ao criar/redefinir, derruba sessão, último admin serializável, trilha, e-mail único (S-05, S-16, S-24, L-08, S-47)

**Files:**
- Modify: `apps/api/src/users/users.service.ts`, `users.controller.ts` (passa o autor), `users.module.ts`
- Create: `apps/api/src/users/trilha-de-usuario.ts` (diferenças puras), tests `trilha-de-usuario.test.ts`, `users.service.test.ts`

**Interfaces:**
- Produces: `mudancasDoUsuario(antes, depois): Array<{ campo; antes; depois }>`; `eventoDaMudanca(mudancas): 'PAPEL_ALTERADO' | 'STATUS_ALTERADO' | 'ALTERADO'`.
- Service: `create(org, dto, autor)` grava `mustChangePassword: true` e recusa e-mail existente em **qualquer** organização com a mesma mensagem; `update(org, id, dto, autor)` roda em `$transaction(..., { isolationLevel: Serializable })` com a conferência do último admin dentro, grava a trilha na mesma transação e, se papel ou status mudou, `encerrarSessoes`; erro de serialização (`P2034`) → `ConflictException('Outra alteração de usuário aconteceu ao mesmo tempo. Tente de novo.')`; `changePassword(org, id, senha, autor)` grava `mustChangePassword: true`, incrementa a versão e registra `SENHA_REDEFINIDA`.

- [ ] **Step 1: Write the failing tests** com prisma falso.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** Suíte → PASS.
- [ ] **Step 5: Commit** `feat(api): usuários com senha provisória, sessão derrubada na troca de papel, trilha e último admin protegido (S-05, S-16, S-24, L-08, S-47)`

### Task 8: Login recusa e-mail presente em mais de uma organização (S-47) `[toca E1]`

**Files:**
- Modify: `apps/api/src/auth/auth.service.ts` (`usuarioPorEmail` fora do `login()`; no `login()` só a linha da busca; `requestPasswordReset` também usa)
- Test: `apps/api/src/auth/usuario-por-email.test.ts`

- [ ] **Step 1:** Teste: 2 usuários com o mesmo e-mail → `null` (o login segue o caminho de "não existe", resposta genérica); 1 → o usuário.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `fix(api): e-mail em mais de uma organização não entra por adivinhação [toca E1] (S-47)`

### Task 9: Lista maior de senhas fracas (S-09)

**Files:**
- Create: `apps/api/src/auth/senhas-fracas.ts`; Modify: `password-policy.ts`; Test: `password-policy.test.ts`

- [ ] **Step 1:** Teste: `'password123'`, `'Senha@12345'`, `'qwerty123456'`, `'1234567890'`, `'nxt@2026abc'`... recusadas; variação só de maiúsculas e de símbolos/dígitos no fim de uma palavra da lista (`'Contratos2026!'`) recusada; `'cavalo-bateria-grampo'` aceita.
- [ ] **Step 2–4:** FAIL → implementar (lista embarcada de ~200 senhas e radicais comuns, conferência pela forma normalizada) → PASS.
- [ ] **Step 5: Commit** `feat(api): recusa senhas comuns de vazamentos (S-09)`

### Task 10: Seed sem senha padrão, sem reativar e sem promover (S-06, S-10)

**Files:**
- Create: `packages/database/prisma/admin-inicial.mjs`, test `packages/database/prisma/admin-inicial.test.mjs`
- Modify: `packages/database/prisma/seed.mjs`

**Interfaces:**
- Produces: `gerarSenha(): string` (20 caracteres de 4 classes, `crypto.randomInt`); `planoDoAdmin(existente, env): { acao: 'criar' | 'manter', senha?, gerada: boolean }`.

- [ ] **Step 1:** Teste: sem `ADMIN_PASSWORD` → gera senha forte diferente a cada chamada; com admin existente → `manter` (nunca atualiza papel, status nem senha).
- [ ] **Step 2–4:** FAIL → implementar; o seed imprime a senha gerada **uma vez**, cria com `mustChangePassword: true` e não usa mais `Nxt@2026` → PASS. Rodar o seed duas vezes no `nxt_ad_e2`.
- [ ] **Step 5: Commit** `fix(database): seed gera a senha do admin e não reativa nem promove (S-06, S-10)`

### Task 11: Tela de troca obrigatória no web (S-05)

**Files:**
- Modify: `apps/web/src/lib/session.ts` (`SessionUser.trocarSenha` do claim `trocar_senha`), `apps/web/src/components/layout/app-shell.tsx`, `apps/web/src/app/(app)/settings/usuarios/page.tsx` (aviso de que a senha é provisória)
- Create: `apps/web/src/components/layout/troca-obrigatoria-de-senha.tsx`, test `apps/web/src/lib/session.test.ts`

- [ ] **Step 1:** Teste: `decodeToken` com `trocar_senha: true` → `user.trocarSenha === true`; sem o claim → `false`.
- [ ] **Step 2–4:** FAIL → implementar: com a marca, o shell mostra só a tela "Troque sua senha" (senha atual, nova, confirmação, sair); sucesso → encerra a sessão e volta ao login → PASS.
- [ ] **Step 5: Commit** `feat(web): tela de troca obrigatória de senha (S-05)`

### Task 12: Suíte de IDOR com 2 organizações (S-25b)

**Files:**
- Create: `apps/api/src/seguranca/idor.integracao.test.ts`

- [ ] **Step 1:** Com `NXT_TESTE_BANCO=1` (pulada sem banco), sobe `AppModule` numa porta livre, cria organizações A e B com um usuário cada (senha conhecida, sem marca), e em B um parceiro, um contrato, uma unidade, um papel do workflow e um usuário. Com o token de A: `GET/PATCH/DELETE` dos ids de B → 404 ou 403; listagens de A não trazem nada de B; o registro de B não mudou (comparado antes/depois). Limpa tudo no fim.
- [ ] **Step 2:** Rodar contra `nxt_ad_e2` → PASS (se algum caso falhar, corrigir o service antes do commit).
- [ ] **Step 3: Commit** `test(api): suíte de IDOR entre organizações (S-25b)`

### Task 13: Prova por chamada direta (S-25c)

**Files:**
- Create: `tools/smoke/provar-seguranca.mjs`; Modify: `tools/smoke/README.md` (linha do roteiro)

- [ ] **Step 1:** Roteiro: cria org/usuários de prova pelo Prisma; sem token → 401; `user` em rota de admin → 403; token de A em id de B → 404/403; campo fora da lista branca → 400; usuário inativado com token vivo → 401; senha provisória → 403 com o código; confere que o banco não mudou; limpa o que criou.
- [ ] **Step 2:** `node tools/smoke/run-with-env.mjs tools/smoke/provar-seguranca.mjs` com a API do worktree → todas as verificações OK.
- [ ] **Step 3: Commit** `test(smoke): prova de segurança por chamada direta (S-25c)`

### Task 14: Fechamento

- [ ] `npx vitest run` em api, web e pacotes; `npx tsc --noEmit` e `npm run lint` em api e web; `node tools/check-deploy-scripts.mjs`; `node tools/rotas-e-permissoes.mjs` → tudo verde.
- [ ] Relatório da regra 9 (sem mexer em `CHANGELOG.md` nem na análise).
