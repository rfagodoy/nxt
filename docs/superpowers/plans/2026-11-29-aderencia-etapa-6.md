# Aderência — Etapa 6: LGPD e privacidade — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os itens de LGPD de `docs/ANALISE-DE-ADERENCIA.md`: P-01 (inventário), P-05 (por onde o dado trafega), P-07 (registro do que o encarregado precisa validar), P-03 + P-09 (permissão "ver dados pessoais" aplicada no servidor em todas as saídas de parceiros), P-02 (mecanismo de retenção com prazos em branco), P-08 (atendimento ao titular) e P-11 (aviso de privacidade). P-10 (backup cifrado) é da E3.

**Architecture:** As regras de dado pessoal moram num módulo puro (`apps/api/src/lgpd/dados-pessoais.ts`) com teste: quais campos são pessoais, como mascarar um parceiro, uma linha da lista e um registro da trilha, como limpar uma gravação de quem não pode ver e como restringir filtro, busca e ordenação. O controller de parceiros pergunta ao `PermissaoDadosPessoaisService` se quem pede pode ver (admin sempre; usuário comum só com `podeVerDadosPessoais`) e aplica essas regras em toda saída. Tudo o que é LGPD e não é parceiro (chave do usuário, registros, retenção, titular) fica num módulo próprio `apps/api/src/lgpd/*`, com controller `/lgpd` só para admin, para tocar o mínimo nos arquivos das outras etapas. Cada ação de LGPD grava uma linha em `lgpd_registros`, protegida contra UPDATE/DELETE por trigger.

**Tech Stack:** NestJS 11, Next.js (App Router), Prisma 6 / SQL Server, Vitest.

**Spec:** `docs/ANALISE-DE-ADERENCIA.md` (seção 10 + "Decisões do PO"); roteiro em `docs/superpowers/plans/2026-11-29-aderencia-roteiro.md` ("Execução paralela").

## Global Constraints

- Branch `aderencia-e6` (worktree `C:\sistemas\nxt-ad-e6`); um commit por tarefa; sem push nem PR.
- Migração única desta etapa: `packages/database/prisma/migrations/20261130060000_lgpd/` (em transação, como as existentes). No `schema.prisma`, só os campos/models desta etapa: `User.podeVerDadosPessoais`, `Partner.anonimizadoEm`, `RegistroLgpd`, `RetencaoLgpd`.
- Arquivos de outras etapas, só o mínimo e em commit marcado `[toca EN]`: `users/users.service.ts` e a tela de usuários (E2), `partners.controller.ts`/`partners.service.ts` (E4 grava/arquiva; aqui só leitura, lista e a limpeza da gravação), `middleware.ts` (E5), `sign-in` (E1 — só o link no rodapé, sem tocar no `callbackUrl`).
- Código novo em português; mensagens ao usuário sem termo técnico.
- Nada de dado pessoal real em teste, exemplo ou documento (CPFs de teste são gerados/sintéticos).
- Os prazos de retenção nascem **em branco**: sem prazo, a rotina não altera nada e registra que não fez nada.
- A trilha (que a E4 torna imutável por trigger) **nunca** é alterada pela aplicação: o expurgo/anonimização dela é procedimento do DBA, documentado.

## Regras de dado pessoal (decididas nesta etapa, a validar com o encarregado)

| Dado | Campo | Quando é pessoal |
|---|---|---|
| CPF / documento | `Partner.documento` | categoria `PF_BR` ou `PF_EST` (CNPJ de `PJ_*` não é dado pessoal) |
| RG, órgão expedidor, nascimento | `rg`, `orgaoExpedidor`, `dataNascimento` | sempre |
| Contatos (nome, e-mail, telefone, celular, cargo, site) | `contatos[]` | sempre (em PJ são pessoas de contato) |
| Endereços | `enderecos[]` | sempre (decisão do PO; em PJ é conservador) |
| Dados bancários | `bancos[]` | sempre |
| Sócios | `socios[]` | sempre |

A distinção PF/PJ é pelo campo `Partner.categoria` (`PJ_BR`, `PJ_EST`, `PF_BR`, `PF_EST`). Na trilha, onde não há categoria por linha, o documento é mostrado só quando tem cara de CNPJ (14 dígitos); qualquer outro valor vira "(oculto)".

## Review Focus

1. Usuário comum sem a permissão: `GET /partners/:id`, `GET /partners`, `POST /partners/query` (inclusive `pageSize: 10000`, a exportação) e `GET /partners/:id/audit` não trazem CPF, RG, nascimento, contato, endereço, banco nem sócio — só "(oculto)". (Testes nas Tarefas 3 e 4.)
2. O mesmo usuário filtra `identificador` por um pedaço de CPF, busca por CPF na caixa de busca, filtra por cidade/contato ou ordena por identificador: nenhum parceiro PF aparece pelo CPF, os filtros de dado pessoal são ignorados e a ordenação cai na padrão. CNPJ continua filtrável. (Tarefa 4.)
3. O mesmo usuário salva o parceiro com os "(oculto)" que recebeu: nada pessoal é sobrescrito. (Tarefa 4.)
4. Admin liga/desliga a chave do usuário → efeito na próxima requisição e linha no registro de LGPD. (Tarefa 5.)
5. Retenção sem prazo: a rotina roda, não altera nenhum parceiro e grava "sem prazo configurado". (Tarefa 7.)
6. Anonimização recusada para parceiro com contrato em andamento. (Tarefa 8.)
7. `/privacidade` abre sem login. (Tarefa 10.)

---

### Task 1: Inventário, tráfego e decisões para o encarregado (P-01, P-05, P-07)

**Files:**
- Create: `docs/lgpd/inventario.md` — dado, tabela/coluna, finalidade, base legal **sugerida**, quem acessa, por onde trafega (TLS no nginx, `encrypt=true` no banco, BrasilAPI e ReceitaWS na consulta de CNPJ, ViaCEP no CEP), retenção (hoje e proposta).
- Create: `docs/lgpd/decisoes.md` — tudo que espera o encarregado: bases legais, prazos de retenção, endereço de PJ, campos personalizados das Telas, snapshots de partes nos contratos, contato do encarregado no aviso, uso da ReceitaWS.

- [ ] **Step 1:** escrever os dois documentos a partir do `schema.prisma`, de `cnpj.service.ts`, `cep.service.ts`, `files/*` e `deploy/README.md`.
- [ ] **Step 2: Commit** `docs(lgpd): inventário dos dados pessoais e decisões para o encarregado (P-01, P-05, P-07)`

### Task 2: Schema e migração (P-03, P-02, P-08)

**Files:**
- Modify: `packages/database/prisma/schema.prisma` (`User.podeVerDadosPessoais Boolean @default(false)`, `Partner.anonimizadoEm DateTime?`, models `RegistroLgpd` → `lgpd_registros` e `RetencaoLgpd` → `lgpd_retencao`)
- Create: `packages/database/prisma/migrations/20261130060000_lgpd/migration.sql`
- Test: `apps/api/src/lgpd/migracao-lgpd.test.ts`

**Interfaces:**
- `RegistroLgpd { id, organizationId, tipo, autorId?, autorNome, alvoTipo, alvoId?, detalhe (JSON texto), createdAt }`
- `RetencaoLgpd { organizationId @id, parceiroInativoDias Int?, trilhaDias Int?, anexosDias Int?, atualizadoPor?, updatedAt }`

- [ ] **Step 1: Write the failing test** — lê o `migration.sql`: a coluna nasce `BIT NOT NULL` com `DEFAULT 0` (existentes **sem** a permissão), está em `BEGIN TRAN`/`COMMIT`, cria `lgpd_registros` e `lgpd_retencao` e um trigger que recusa UPDATE/DELETE em `lgpd_registros`; lê o `schema.prisma` e confere `podeVerDadosPessoais Boolean @default(false)`.
- [ ] **Step 2:** `cd apps/api && npx vitest run src/lgpd/migracao-lgpd.test.ts` → FAIL.
- [ ] **Step 3: Implement** schema + migração (trigger por `EXEC`, que o SQL Server exige em lote próprio); `npx prisma generate`; aplicar no banco `nxt_ad_e6` (`npm run db:deploy`).
- [ ] **Step 4:** teste → PASS.
- [ ] **Step 5: Commit** `feat(database): permissão de dados pessoais, registro de LGPD e prazos de retenção (P-03, P-02, P-08)`

### Task 3: Regras puras de dado pessoal (P-03, P-09)

**Files:**
- Create: `apps/api/src/lgpd/dados-pessoais.ts`
- Test: `apps/api/src/lgpd/dados-pessoais.test.ts`

**Interfaces:**
- `export const OCULTO = '(oculto)'`
- `export function ehPessoaFisica(categoria: unknown): boolean`
- `export function mascararParceiro<T extends Record<string, unknown>>(p: T): T & { dadosPessoaisOcultos: true }` — documento só em PF; rg/órgão/nascimento; cada subcampo preenchido de contatos/endereços/bancos/sócios (o `id` do item fica).
- `export function mascararTrilha<T extends { changes: unknown }>(logs: T[]): T[]` — `before`/`after` de `documento` (se não for CNPJ), `rg`, `orgaoExpedidor`, `dataNascimento`, `contatos.*`, `enderecos.*`, `bancos.*`, `socios.*` viram "(oculto)"; "—" (vazio) fica.
- `export function semDadosPessoais<T extends Record<string, unknown>>(dto: T, categoriaAtual: string | null): Partial<T>` — retira da gravação os campos pessoais (documento só quando a categoria atual ou a nova é PF).
- `export const COLUNAS_PESSOAIS_DA_LISTA: ReadonlySet<string>` — cidade, estado, contato, rg, orgaoExpedidor, dataNascimento, email, telefone, celular, cargo, website, cep, logradouro, numero, complemento, bairro, address1, address2, endPais, banco, tipoConta, agencia, conta, pix, socNome, socDoc, socPart, socCargo.
- `export function consultaSemDadosPessoais<Q extends { filters?, columnFilters?, sort? }>(q: Q): Q` — tira filtros/filtros de coluna dessas colunas e a ordenação por `identificador` ou por elas.
- `export const SOMENTE_PJ = { categoria: { startsWith: 'PJ' } }`

- [ ] **Step 1: Write the failing test** com parceiros sintéticos PF e PJ: PF tem documento/rg/nascimento/e-mail/endereço/banco/sócio mascarados; PJ mantém o CNPJ e mascara contato/endereço/banco/sócio; vazio continua vazio; trilha mascara CPF e mantém CNPJ e "—"; gravação sem permissão perde documento de PF, rg, arrays e mantém nome/status; consulta perde filtro de cidade e ordenação por identificador e mantém filtro de nome.
- [ ] **Step 2:** `npx vitest run src/lgpd/dados-pessoais.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** teste → PASS.
- [ ] **Step 5: Commit** `feat(api): regras de mascaramento dos dados pessoais de parceiros (P-03, P-09)`

### Task 4: Parceiros mascarados no servidor em todas as saídas (P-03, P-09)

**Files:**
- Create: `apps/api/src/lgpd/permissao-dados-pessoais.service.ts` (`podeVer(actor): Promise<boolean>` — `roles` contém `admin` → true; senão lê `users.podeVerDadosPessoais` do próprio usuário na organização)
- Create: `apps/api/src/lgpd/lgpd.module.ts` (global, exporta o service)
- Modify: `apps/api/src/partners/partners.controller.ts` (`findAll`, `findOne`, `audit`, `query`, `create`, `update` recebem o ator e mascaram; `update` aplica `semDadosPessoais` antes da conferência)
- Modify: `apps/api/src/partners/partners.service.ts` (só a listagem: `query(dto, org, { ocultarDadosPessoais })`; `buildWhere`/`translateFilter` restringem o ramo de documento a PJ; `buildWhere` exportado para teste)
- Modify: `apps/api/src/app.module.ts` (importa `LgpdModule`)
- Test: `apps/api/src/partners/parceiros-dados-pessoais.test.ts`

- [ ] **Step 1: Write the failing test**: controller com service falso — usuário sem permissão recebe "(oculto)" em `findOne`, `findAll`, `audit` e nas linhas de `query`; admin recebe tudo; `update` sem permissão não repassa `rg`/`contatos`/documento de PF ao service; `query` sem permissão chega ao service sem o filtro de cidade e com `ocultarDadosPessoais: true`. `buildWhere(..., { ocultarDadosPessoais: true })` com busca "123" põe `SOMENTE_PJ` junto do ramo `documento`, e não no de `razaoSocial`; o filtro `identificador` idem.
- [ ] **Step 2:** teste → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** teste → PASS; `npx vitest run` na api → verde.
- [ ] **Step 5: Commit** `feat(api): parceiros com dados pessoais mascarados para quem não tem permissão (P-03, P-09) [toca E4]`

### Task 5: Chave "ver dados pessoais" com registro (P-03)

**Files:**
- Create: `apps/api/src/lgpd/registro-lgpd.service.ts` (`registrar({ organizationId, tipo, autor, alvoTipo, alvoId, detalhe })`, `listar(org, limite)`)
- Create: `apps/api/src/lgpd/lgpd.controller.ts` (`@Controller('lgpd')`, `RolesGuard` + `@Roles('admin')`): `PATCH usuarios/:id/dados-pessoais` `{ permitir: boolean }`, `GET registros`
- Create: `apps/api/src/lgpd/dto/permissao.dto.ts`
- Create: `apps/api/src/lgpd/lgpd-usuarios.service.ts` (`definirPermissao(org, id, permitir, autor)` — usuário de outra organização → 404; só grava/registra quando muda)
- Modify: `apps/api/src/users/users.service.ts` (`USER_SELECT` passa a trazer `podeVerDadosPessoais`) `[toca E2]`
- Test: `apps/api/src/lgpd/lgpd-usuarios.test.ts`, e o RBAC de `LgpdController` em `apps/api/src/auth/rbac-coverage.test.ts`

- [ ] **Step 1: Write the failing test**: conceder grava `true` e registra `PERMISSAO_CONCEDIDA` com autor; retirar registra `PERMISSAO_RETIRADA`; repetir o mesmo valor não registra; usuário de outra organização → `NotFoundException`; todos os métodos do `LgpdController` exigem admin.
- [ ] **Step 2:** teste → FAIL. **Step 3: Implement.** **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(api): chave "ver dados pessoais" por usuário, com registro (P-03) [toca E2]`

### Task 6: Web — chave na tela de usuários e aviso no parceiro (P-03)

**Files:**
- Create: `apps/web/src/lib/dados-pessoais.ts` (`OCULTO`, `estaOculto(v)`, `situacaoDaPermissao(u): 'sempre' | 'sim' | 'nao'`)
- Test: `apps/web/src/lib/dados-pessoais.test.ts`
- Modify: `apps/web/src/app/(app)/settings/usuarios/page.tsx` (coluna "Dados pessoais" com chave; admin mostra "Sempre") `[toca E2]`
- Modify: `apps/web/src/components/partners/partner-detail-view.tsx` (faixa "dados pessoais ocultos"; não aplica máscara de CPF sobre "(oculto)"; não valida documento oculto)

- [ ] **Step 1: Write the failing test** de `estaOculto` e `situacaoDaPermissao`. **Step 2:** FAIL. **Step 3: Implement.** **Step 4:** PASS + `npx tsc --noEmit` no web.
- [ ] **Step 5: Commit** `feat(web): chave de dados pessoais em Usuários e aviso no parceiro (P-03) [toca E2]`

### Task 7: Mecanismo de retenção configurável, desligado por padrão (P-02)

**Files:**
- Create: `apps/api/src/lgpd/retencao.ts` (puro: `planoDeRetencao(config, agora)`, `dadosAnonimizados(parceiro)`)
- Create: `apps/api/src/lgpd/retencao.service.ts` (`obter`, `salvar` (registra `RETENCAO_CONFIGURADA`), `executar(org, autor)`; anonimiza parceiros `INATIVO` sem alteração há X dias e grava evento `ANONIMIZADO` na trilha (INSERT); trilha e anexos: só conta e registra que esperam o procedimento do DBA)
- Create: `apps/api/src/lgpd/retencao-agendador.service.ts` (uma vez por dia, com `TravaService`)
- Modify: `apps/api/src/lgpd/lgpd.controller.ts` (`GET/PUT retencao`, `POST retencao/executar`)
- Create: `docs/lgpd/retencao.md` (como funciona, como ligar, procedimento do DBA para a trilha e anexos)
- Test: `apps/api/src/lgpd/retencao.test.ts`

- [ ] **Step 1: Write the failing test**: sem prazo → plano vazio, `executar` não chama `partner.update` e registra `{ configurado: false }`; com `parceiroInativoDias: 30` → limite = agora − 30 dias e só parceiro `INATIVO` antigo e não anonimizado é anonimizado; anonimizado de PF perde nome/documento/rg/nascimento/arrays, de PJ mantém CNPJ e razão social; prazo negativo ou zero recusado no salvar.
- [ ] **Step 2:** FAIL. **Step 3: Implement.** **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(api): rotina de retenção configurável, com prazos em branco (P-02)`

### Task 8: Dados do titular — exportar, corrigir, anonimizar (P-08)

**Files:**
- Create: `apps/api/src/lgpd/titular.service.ts` (`exportar(org, id, pedido, autor)` → JSON com cadastro, campos personalizados, trilha e contratos em que aparece; `registrarCorrecao(...)`; `anonimizar(...)` recusa se houver contrato não encerrado com o parceiro nas partes)
- Create: `apps/api/src/lgpd/dto/pedido-titular.dto.ts` (`protocolo?`, `solicitante?`, `observacao?`)
- Modify: `apps/api/src/lgpd/lgpd.controller.ts` (`POST titular/parceiros/:id/exportacao`, `.../correcao`, `.../anonimizacao`)
- Create: `apps/web/src/components/partners/dados-do-titular.tsx` (modal com as três ações)
- Modify: `apps/web/src/components/partners/partner-detail-view.tsx` (botão "Dados do titular", só admin)
- Test: `apps/api/src/lgpd/titular.test.ts`

- [ ] **Step 1: Write the failing test**: exportar registra `TITULAR_EXPORTACAO` sem dado pessoal no detalhe; parceiro de outra organização → 404; anonimizar com contrato `ATIVO` → `BadRequestException`; com contratos encerrados → anonimiza e registra `TITULAR_ELIMINACAO`.
- [ ] **Step 2:** FAIL. **Step 3: Implement.** **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: dados do titular — exportar, corrigir e anonimizar, com registro do pedido (P-08)`

### Task 9: Web — tela "Privacidade (LGPD)" (P-02, P-08)

**Files:**
- Create: `apps/web/src/app/(app)/settings/privacidade/page.tsx` (prazos em branco, "Executar agora", últimos registros)
- Create: `apps/web/src/lib/retencao.ts` + `retencao.test.ts` (`prazoDoCampo(texto): number | null | 'invalido'`, `rotuloDoRegistro(tipo)`)
- Modify: `apps/web/src/components/layout/sidebar.tsx` (item em "Sistema")

- [ ] **Step 1–4:** teste das funções puras → FAIL → implementar → PASS; `tsc` do web.
- [ ] **Step 5: Commit** `feat(web): tela de privacidade com prazos de retenção e registros (P-02, P-08)`

### Task 10: Aviso de privacidade público com link no login (P-11)

**Files:**
- Create: `apps/web/src/app/(auth)/privacidade/page.tsx`
- Create: `apps/web/src/lib/rotas-publicas.ts` + `rotas-publicas.test.ts` (`ehAvisoDePrivacidade(pathname)`)
- Modify: `apps/web/src/middleware.ts` (deixa passar `/privacidade` sem sessão) `[toca E5]`
- Modify: `apps/web/src/app/(auth)/sign-in/[[...sign-in]]/page.tsx` (link no rodapé, sem tocar no `callbackUrl`) `[toca E1]`

- [ ] **Step 1–4:** teste → FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `feat(web): aviso de privacidade público, com link no login (P-11) [toca E1, E5]`

### Fechamento

- [ ] `npx tsc --noEmit` e `npm run lint` em api e web; `npx vitest run` em todos os pacotes; `node tools/check-deploy-scripts.mjs`.
- [ ] Relatório da regra 9.
