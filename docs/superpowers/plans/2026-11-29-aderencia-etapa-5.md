# Aderência — Etapa 5: erros, mensagens, CSP e anexos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os itens da Etapa 5 de `docs/ANALISE-DE-ADERENCIA.md`: S-41, S-42, S-43, A-06, L-03 (filtro global de erro com referência), L-12 (tabela e tela de erros), L-07 e L-11 (log saneado e sem ruído de anônimo), L-14 (`/health/ready`), E-03 (`no-store`), F-01 (mensagens pt-BR), Q-03 (os 3 `catch {}` de rede), S-26 e S-32 (CSP com nonce, COOP e CORP), S-35 (BFF recusa anônimo antes do corpo), S-39, S-39c, S-39d e T-01 de `files` (anexo pelo conteúdo), S-30 e S-21 (SMTP e DTOs de classe), A-05/D-03/D-04/S-40c (schema de ambiente e `.env.example`).

**Architecture:** Um único `APP_FILTER` (`apps/api/src/erros/filtro-global.ts`) decide o status e a frase de toda falha: o erro esperado (`HttpException` < 500, Prisma P2002/P2003/P2025) sai com 4xx e frase da regra; o inesperado sai 500 com frase genérica e a `referencia` (o mesmo `x-request-id` do log de acesso), e o detalhe saneado vai ao log e à tabela `erros_registrados` (retenção de 90 dias, lida pela tela do admin). As regras novas são funções puras com teste (`classificarErro`, `traduzirValidacao`, `detectarTipoDoArquivo`, `validarAmbiente`, `cspComNonce`, `tetoDoCorpo`), chamadas pelos pontos de entrada. No web, o `middleware.ts` gera o nonce por requisição e o Next o aplica aos próprios scripts; o BFF recusa anônimo e corpo grande antes de ler, e repassa o `x-request-id`.

**Tech Stack:** NestJS 11, Next.js 15.5 (App Router, middleware), Prisma 6 / SQL Server, Vitest, class-validator.

**Spec:** `docs/ANALISE-DE-ADERENCIA.md` (itens citados + "Decisões do PO"); roteiro em `docs/superpowers/plans/2026-11-29-aderencia-roteiro.md` (seção "Execução paralela").

## Global Constraints

- Worktree `C:\sistemas\nxt-ad-e5`, branch `aderencia-e5` (a partir de `aderencia-padrao`); um commit por tarefa; sem push e sem PR.
- Donos: só os arquivos da E5 (tabela do roteiro). `main.ts`: não mexer no `listen` nem no CORS (E1). `app.module.ts`: só acrescentar o `APP_FILTER` e o módulo de erros (a E2 registra os guards). BFF: não mexer nas linhas de URL/IP (E1). `import/*` é da E4: a troca da mensagem crua do relatório de importação vai em commit separado `[toca E4]`.
- Migração: `packages/database/prisma/migrations/20261130050000_registro_de_erros`, em transação como as existentes; no `schema.prisma`, só o model novo.
- Nomes novos em português (A-08), exceto o que o framework impõe.
- Mensagens ao usuário em português, sem termo técnico, dizendo o que fazer.
- Nada de segredo real em teste, exemplo ou commit; `.env` nunca impresso.
- Antes de cada commit: `npx vitest run` no pacote mexido. No fim: `tsc --noEmit` e `npm run lint` em api e web, `vitest` em todos os pacotes, `node tools/check-deploy-scripts.mjs`.

## Review Focus

1. Erro inesperado (ex.: `TypeError` num service) → 500 `{ statusCode: 500, message: <frase genérica>, referencia }`, sem `stack`, sem texto do Prisma; a mesma `referencia` está no cabeçalho `x-request-id`, no log e na tabela de erros. (Tarefa 1.)
2. P2002 → 409, P2025 → 404, P2003 → 409, sempre sem o texto do Prisma. (Tarefa 1.)
3. `GET /` do site devolve `Content-Security-Policy` com `script-src 'self' 'nonce-<valor>' 'strict-dynamic'` e sem `'unsafe-inline'` em `script-src`; o nonce muda a cada requisição. (Tarefa 13.)
4. `POST /bff/api/qualquer` sem cookie de sessão nem de refresh → 401 sem ler o corpo; `content-length` acima do teto → 413. (Tarefa 11.)
5. Upload de `.svg`, `.html` ou de um HTML renomeado para `.pdf` → 400; o `mimeType` gravado é o detectado, não o declarado. (Tarefa 9.)
6. SMTP: mudar host, porta ou usuário sem mandar senha apaga a senha guardada; porta fora de 25/465/587/2525 → 400. (Tarefa 8.)
7. API em produção sem `MAIL_ENCRYPTION_KEY`, ou com ela igual ao `AUTH_JWT_SECRET` → não sobe, com mensagem clara. (Tarefa 10.)

---

### Task 1: Filtro global de exceção com referência (S-41, S-42, A-06, L-03)

**Files:**
- Create: `apps/api/src/erros/classificar-erro.ts`, `apps/api/src/erros/classificar-erro.test.ts`
- Create: `apps/api/src/erros/filtro-global.ts`
- Modify: `apps/api/src/app.module.ts` (só `{ provide: APP_FILTER, useClass: FiltroGlobalDeErros }`)

**Interfaces:**
- Produces: `export const FRASE_ERRO_INESPERADO: string`
- Produces: `export interface ErroClassificado { status: number; corpo: Record<string, unknown>; inesperado: boolean }`
- Produces: `export function classificarErro(erro: unknown): ErroClassificado` — `HttpException` mantém status e corpo (string vira `{ statusCode, message }`); `HttpException` ≥ 500 vira frase genérica e `inesperado: true`; Prisma (pelo `code`, sem depender da classe) P2002 → 409 `'Já existe um registro com esses dados.'`, P2003 → 409 `'Este registro está ligado a outros e não pode ser alterado desse jeito.'`, P2025 → 404 `'Registro não encontrado.'`; qualquer outra coisa → 500, `inesperado: true`.
- Produces: `FiltroGlobalDeErros implements ExceptionFilter` — põe `referencia = requestIdAtual()` no corpo; loga inesperado com método, rota genérica, usuário e organização; entrega ao `RegistroDeErrosService` (Tarefa 2).

- [ ] **Step 1: Write the failing test** — `BadRequestException('x')` → 400 e `message: 'x'`; `ForbiddenException` → 403; `new Error('boom')` → 500 com `FRASE_ERRO_INESPERADO` e `inesperado`; objeto `{ name: 'PrismaClientKnownRequestError', code: 'P2002', message: 'Unique constraint failed on dbo.users' }` → 409 e a mensagem não contém `dbo`; P2025 → 404; P2003 → 409; `InternalServerErrorException('segredo')` → 500 genérico; valor não-Error (`'texto'`, `null`) → 500.
- [ ] **Step 2:** `cd apps/api && npx vitest run src/erros` → FAIL.
- [ ] **Step 3: Implement** a função pura e o filtro (Express `Response`, `status().json()`); registrar no `app.module.ts`.
- [ ] **Step 4:** Testes → PASS; `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat(api): filtro global de erro com frase genérica e referência (S-41, S-42, A-06, L-03)`

### Task 2: Tabela de erros com retenção e rota do admin (L-12)

**Files:**
- Modify: `packages/database/prisma/schema.prisma` (model `ErroRegistrado` → `erros_registrados`)
- Create: `packages/database/prisma/migrations/20261130050000_registro_de_erros/migration.sql`
- Create: `apps/api/src/erros/registro-de-erros.service.ts`, `apps/api/src/erros/registro-de-erros.test.ts`
- Create: `apps/api/src/erros/erros.controller.ts`, `apps/api/src/erros/erros.module.ts`
- Modify: `apps/api/src/app.module.ts` (importar `ErrosModule`)

**Interfaces:**
- Model: `id`, `criadoEm`, `referencia`, `organizationId?`, `usuarioId?`, `metodo`, `rota`, `status`, `tipo`, `mensagem` (NVarChar 2000), `pilha?` (NVarChar Max); índices `(organizationId, criadoEm)` e `(referencia)`.
- Produces: `export function montarRegistro(entrada): DadosDoRegistro` (pura: saneia e corta mensagem e pilha); `RegistroDeErrosService.registrar(entrada): Promise<void>` (nunca lança; expurga o que passou de `ERROS_RETENCAO_DIAS`, padrão 90, no máximo uma vez por hora); `listar(org, { referencia?, pagina })`.
- Produces: `GET /api/erros` (admin) → `{ rows, total, pagina, porPagina }` só da organização do admin.

- [ ] **Step 1: Write the failing test** — `montarRegistro` corta a mensagem em 2000 e a pilha em 8000, saneia `senha=abc` e `Bearer x.y.z`; `registrar` com prisma falso que lança não propaga; o expurgo roda na 1ª chamada e não na 2ª dentro da hora; `listar` filtra por `organizationId`.
- [ ] **Step 2:** `npx vitest run src/erros` → FAIL.
- [ ] **Step 3: Implement**; `npx prisma generate --schema packages/database/prisma/schema.prisma`.
- [ ] **Step 4:** Testes → PASS; aplicar a migração no `nxt_ad_e5` quando o SQL Server estiver disponível.
- [ ] **Step 5: Commit** `feat(api): registro de erros com retenção e consulta do admin (L-12)`

### Task 3: Log e registro saneados (L-07)

**Files:**
- Modify: `apps/api/src/observability/log-format.ts`, `log-format.test.ts`, `structured-logger.ts`

**Interfaces:**
- Produces: `export function sanearTexto(texto: string): string` — mascara `senha|password|secret|token|pass` seguidos de `=`/`:`, `Bearer <token>`, JWT (`eyJ…`), `password=` de connection string, CPF e CNPJ (formatados ou só dígitos).
- `formatarJson`/`formatarTexto` passam a sanear `mensagem`; o logger saneia a pilha.

- [ ] **Step 1: Write the failing test** de `sanearTexto` e de `formatarJson` com mensagem contendo `password=Segredo1;` e `123.456.789-09`.
- [ ] **Step 2:** FAIL → **Step 3:** implementar → **Step 4:** PASS.
- [ ] **Step 5: Commit** `fix(api): segredo e documento mascarados também na mensagem do log (L-07)`

### Task 4: Anônimo não enche o log; dados sem cache; prontidão (L-11, E-03, L-14)

**Files:**
- Modify: `apps/api/src/observability/log-format.ts` (+ teste), `request-log.middleware.ts`
- Create: `apps/api/src/observability/sem-cache.ts`, `sem-cache.test.ts`
- Modify: `apps/api/src/main.ts` (só `app.use(semCache)`), `apps/api/src/health/health.controller.ts` (`GET /health/ready`)
- Create: `apps/api/src/health/prontidao.test.ts`

**Interfaces:**
- Produces: `export function registrarAcesso(status: number, autenticado: boolean, n: number): boolean` — 401/404 anônimo só 1 a cada 100; o resto sempre.
- Produces: `export function semCache(req, res, next)` — `Cache-Control: no-store` em toda resposta da API.
- Produces: `export async function prontidao(consultar: () => Promise<unknown>): Promise<{ status: 200 | 503; corpo: { status: 'ok' | 'indisponivel' } }>`; rota `@Public() GET /health/ready` com `SELECT 1`, sem detalhe.

- [ ] **Step 1: Write the failing tests** dos três.
- [ ] **Step 2:** FAIL → **Step 3:** implementar → **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(api): prontidão com banco, no-store e log sem ruído de anônimo (L-11, E-03, L-14)`

### Task 5: Mensagens de validação em português (F-01)

**Files:**
- Create: `apps/api/src/erros/mensagens-de-validacao.ts`, `mensagens-de-validacao.test.ts`
- Modify: `apps/api/src/main.ts` (`exceptionFactory` no `ValidationPipe`)

**Interfaces:**
- Produces: `export function traduzirValidacao(erros: ValidationError[]): string[]` — percorre filhos; mensagem padrão em inglês do class-validator (começa por `<campo> must|should|each`) vira frase pt-BR pela chave da restrição (`isString`, `isNotEmpty`, `isEmail`, `isInt`, `isNumber`, `isBoolean`, `isIn`, `isEnum`, `min`, `max`, `minLength`, `maxLength`, `isArray`, `arrayMaxSize`, `arrayMinSize`, `isDateString`, `isISO8601`, `isObject`, `matches`, `whitelistValidation`, `isUUID`, `isPositive`, `isDefined`, …); mensagem própria do DTO passa intacta; chave desconhecida → `'O campo "<campo>" está com valor inválido.'`.
- Produces: `export function excecaoDeValidacao(erros: ValidationError[]): BadRequestException`.

- [ ] **Step 1: Write the failing test** — `isString` → `'O campo "nome" precisa ser um texto.'`; `whitelistValidation` → `'O campo "x" não é aceito aqui.'`; `maxLength` com `constraints` → cita o limite; mensagem própria (`'Informe o e-mail.'`) intacta; filho aninhado (`partes.0.nome`).
- [ ] **Step 2:** FAIL → **Step 3:** implementar → **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(api): validações respondem em português (F-01)`

### Task 6: Sem texto técnico nas respostas da API (S-43)

**Files:**
- Modify: `apps/api/src/instances/instances.service.ts:587-593`
- Modify: `apps/api/src/import/import.service.ts:221-224` (**commit separado `[toca E4]`**)

- [ ] **Step 1:** Teste do `instances` que chame `returnTargetsFor` com erro não-`WfError` → relança (vira 500 genérico no filtro); `WfError` → 400 com frase fixa. No import, a linha mostra `'Não foi possível gravar esta linha. Código de referência: <ref>.'` e o detalhe vai ao log.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commits** `fix(api): devolução sem mensagem técnica (S-43)` e `fix(api): [toca E4] relatório de importação sem texto do banco (S-43)`

### Task 7: DTOs de classe para calendário e duplicar tela (S-21)

**Files:**
- Create: `apps/api/src/instances/dto/calendario.dto.ts`, `apps/api/src/screens/dto/duplicar-tela.dto.ts` (ou no arquivo de DTO existente)
- Modify: `workflow-calendar.controller.ts`, `screens.controller.ts`
- Test: `apps/api/src/instances/dto/calendario.dto.test.ts` (via `validate` do class-validator)

- [ ] **Step 1:** Teste: o corpo que a tela de calendário manda hoje passa; campo a mais é recusado; `workdays: [9]` recusado.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `fix(api): calendário e duplicar tela com corpo validado (S-21)`

### Task 8: SMTP com destino restrito (S-30, S-21, S-43)

**Files:**
- Create: `apps/api/src/notifications/dto/config-email.dto.ts`, `apps/api/src/notifications/mail-settings.test.ts`
- Modify: `mail-settings.service.ts` (`put`), `notifications.controller.ts:80-90`

**Interfaces:**
- Produces: `export const PORTAS_SMTP = [25, 465, 587, 2525] as const`
- Produces: `export function senhaContinua(atual, novo): boolean` — `false` quando host, porta ou usuário mudam.
- `put` lança `BadRequestException` com frase fixa; o controller deixa de converter qualquer `e.message` em 400.

- [ ] **Step 1: Write the failing test** — com `SettingsService` falso: mudar host sem senha → `passwordEnc` gravado `null`; mesma config sem senha → mantém; porta 22 → 400; `PUT` com DTO recusando campo a mais.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `fix(api): SMTP apaga a senha ao trocar de servidor e só aceita portas de e-mail (S-30, S-21)`

### Task 9: Anexo conferido pelos bytes (S-39, S-39d, T-01 files)

**Files:**
- Create: `apps/api/src/files/tipo-do-arquivo.ts`, `tipo-do-arquivo.test.ts`, `files.controller.test.ts`
- Modify: `apps/api/src/files/files.controller.ts`

**Interfaces:**
- Produces: `export function detectarTipoDoArquivo(bytes: Buffer, nome: string): string | null` — PDF, PNG, JPEG, GIF, WEBP pela assinatura; ZIP (docx/xlsx/pptx/odt/ods/odp/zip pela extensão); OLE (doc/xls/ppt/msg); `txt`/`csv` só com extensão certa, sem byte nulo e sem começar por marcação (`<?xml`, `<svg`, `<!doctype`, `<html`, `<script`); resto → `null`.
- Produces: `export function conferirChave(key, organizationId): void` e `export function tipoParaEntrega(mime): string` (extraídas do controller, testadas).
- Upload: tipo `null` → `BadRequestException('Tipo de arquivo não aceito. Envie PDF, imagem (PNG, JPEG, GIF, WEBP), documento do Office, TXT, CSV ou ZIP.')`; grava o tipo detectado.

- [ ] **Step 1: Write the failing tests** — cada assinatura; SVG/HTML/XML recusados mesmo com extensão `.txt`; HTML renomeado para `.pdf` recusado; chave com `..`, `/` ou de outra organização recusada.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `fix(api): anexo aceito pelo conteúdo, sem SVG, HTML ou XML (S-39, S-39d, T-01)`

### Task 10: Ambiente validado na subida e modelos completos (A-05, D-03, D-04, S-40c)

**Files:**
- Create: `apps/api/src/config/ambiente.ts`, `ambiente.test.ts`, `modelo-env.test.ts`
- Modify: `apps/api/src/main.ts` (chamar `conferirAmbiente()` junto do `assertJwtSecret`)
- Modify: `apps/api/.env.example`, `apps/web/.env.example`
- Create: `apps/web/src/lib/modelo-env.test.ts`

**Interfaces:**
- Produces: `export function validarAmbiente(env: NodeJS.ProcessEnv): string[]` (lista de problemas em português) e `conferirAmbiente()` (lança com todos juntos).
- Regras: `DATABASE_URL` e `AUTH_JWT_SECRET` obrigatórios; números (`PORT`, `THROTTLE_*`, `AUTH_*`) inteiros positivos; `STORAGE_DRIVER` em `local|r2|s3` e `r2/s3` exige `R2_*`; `LOG_FORMAT` em `json|text`; em produção `MAIL_ENCRYPTION_KEY` com 32+ caracteres e diferente do `AUTH_JWT_SECRET`.
- Teste de modelo: toda `process.env.X` lida em `apps/api/src` (e em `apps/web/src` + `next.config.ts`) aparece no `.env.example` correspondente; o modelo não tem `user=sa`.

- [ ] **Step 1–4:** testes → FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `feat(api): variáveis de ambiente conferidas na subida e modelos completos (A-05, D-03, D-04, S-40c)`

### Task 11: BFF recusa anônimo e corpo grande antes de ler; repassa a referência (S-35, S-41)

**Files:**
- Create: `apps/web/src/lib/bff-corpo.ts`, `bff-corpo.test.ts`
- Modify: `apps/web/src/app/bff/[...path]/route.ts` (fora das linhas de URL/IP)
- Create: `apps/api/src/auth/token-antes-do-corpo.ts`, `.test.ts`; Modify: `apps/api/src/main.ts` (parser de `/api/import` só depois do token)

**Interfaces:**
- Produces: `export const TETO_COMUM = 1 MB`, `tetoDoCorpo(metodo, caminho): number` (25 MB em `POST api/files`, 12 MB em `api/import`, 1 MB no resto), `excedeTeto(contentLength, teto)`, `lerCorpoComTeto(req, teto): Promise<ArrayBuffer | 'grande'>`.
- BFF: sem cookie de sessão **e** sem refresh → 401 `{ message: 'Sua sessão terminou. Entre de novo.' }` antes de ler; acima do teto → 413; `x-request-id` repassado na ida e na volta.
- API: `tokenAntesDoCorpo` — sem `Authorization: Bearer` válido, `/api/import` responde 401 sem ler o corpo.

- [ ] **Step 1–4:** testes → FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `fix(web,api): anônimo e corpo grande recusados antes da leitura (S-35)`

### Task 12: Tela mostra a referência e não mostra texto cru (F-01, S-43, Q-03, S-39c, L-12)

**Files:**
- Modify: `apps/web/src/lib/http.ts` (só `motivoDoErro` e um `mensagemDeFalha`), Create: `apps/web/src/lib/mensagem-de-erro.ts` + teste
- Modify: `contract-fields.tsx` (829, 855, 2014, 2031, 2364), `settings/importacao/page.tsx` (158 e teto de tamanho), `contract-detail-view.tsx:123`, `contract-new-form.tsx:144`, `partner-detail-view.tsx:239`
- Create: `apps/web/src/app/(app)/settings/erros/page.tsx`; Modify: `components/layout/sidebar.tsx` (item "Erros")

**Interfaces:**
- Produces: `export function textoDoErro(status: number, corpo: unknown, cabecalhoRef: string | null, padrao: string): string` — 5xx → `padrao + '. Se continuar, informe ao suporte o código <ref>.'`; 4xx → motivo da API.
- Produces: `export class FalhaDaApi extends Error` e `mensagemDeFalha(e, padrao)` — só a mensagem de `FalhaDaApi` aparece; outro erro → `padrao`.
- Produces: `export const TETO_PLANILHA = 10 MB`.

- [ ] **Step 1–4:** testes de `textoDoErro`/`mensagemDeFalha` → FAIL → implementar → PASS; `tsc`.
- [ ] **Step 5: Commit** `fix(web): erro com código de referência e sem texto técnico na tela (F-01, S-43, Q-03, S-39c, L-12)`

### Task 13: CSP com nonce por requisição, COOP e CORP (S-26, S-32)

**Files:**
- Create: `apps/web/src/lib/csp.ts`, `csp.test.ts`
- Modify: `apps/web/src/middleware.ts`, `apps/web/next.config.ts`, `apps/web/src/app/layout.tsx`

**Interfaces:**
- Produces: `export function novoNonce(): string` (16 bytes base64) e `export function cspComNonce(nonce: string, dev: boolean): string` — `script-src 'self' 'nonce-…' 'strict-dynamic'` (+ `'unsafe-eval'` só em dev, para o React de desenvolvimento), sem `'unsafe-inline'` em script.
- `middleware.ts`: põe o CSP no cabeçalho da **requisição** (o Next 15.5 lê o nonce dele em `app-render`, `getScriptNonceFromHeader`) e no da resposta, também nos redirects. `next.config.ts` deixa de mandar CSP para as páginas (fica `default-src 'none'` para `/api` e `/bff`) e ganha `Cross-Origin-Opener-Policy: same-origin` e `Cross-Origin-Resource-Policy: same-origin`. `layout.tsx` lê o nonce de `headers()` e o põe no script de tema.

- [ ] **Step 1–4:** testes de `cspComNonce` (sem `unsafe-inline` no script, nonce presente, nonces diferentes) → FAIL → implementar → PASS; `next build` para confirmar.
- [ ] **Step 5: Commit** `feat(web): CSP com nonce por requisição, COOP e CORP (S-26, S-32)`

### Task 14: Fechamento da etapa

- [ ] `npx vitest run` em todos os pacotes, `npx tsc --noEmit` e `npm run lint` em api e web, `node tools/check-deploy-scripts.mjs` → verdes.
- [ ] Relatório da regra 9 (sem CHANGELOG nem ANALISE — ficam com a integração).
