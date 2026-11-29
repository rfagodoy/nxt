# Aderência — Etapa 4: dados e trilha de auditoria — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os itens da Etapa 4 de `docs/ANALISE-DE-ADERENCIA.md`: B-04 (dinheiro em decimal), L-06 (trilha imutável), L-04 (criação, arquivamento e restauração com antes/depois), B-10/L-05 (gravação + trilha na mesma transação), B-02/B-03/B-13 (FKs, CHECK, unicidade e índices), B-09/E-02 (pool e tempo máximo), B-11 (conexão sem certificado validado recusada em produção), E-10 (leitura sem espera), B-16 (edição simultânea), S-22 (conferência da tela no service), L-09/E-05 (importação em lote com desfazer) e B-21 (procedimento de volta).

**Architecture:** As regras novas ficam em funções puras com teste ao lado (`decimal.ts` no `contracts-core`; `arquivamento.ts`, `edicao-simultanea.ts`, `conexao-segura.ts`, `lote-de-importacao.ts` na API). Os services passam a gravar registro + trilha numa única `$transaction` (com `maxWait`/`timeout` padrão no `PrismaClient`). "Excluir" deixa de existir para contrato, parceiro e workflow: vira **Arquivar** (campos `arquivadoEm/arquivadoPor/arquivadoPorId`), com **Restaurar** só para admin. As trilhas perdem a FK com cascade (o motivo fica escrito no schema, como no `LoginEvent`) e ganham trigger que recusa UPDATE/DELETE. O banco ganha FKs de organização, CHECK nos domínios fechados, índices únicos filtrados e os índices que faltam.

**Tech Stack:** NestJS 11, Next.js (App Router), Prisma 6 / SQL Server, Vitest.

**Spec:** `docs/ANALISE-DE-ADERENCIA.md` (itens citados + "Decisões do PO" + "Definições para a execução"); roteiro em `docs/superpowers/plans/2026-11-29-aderencia-roteiro.md` (seção "Execução paralela").

## Global Constraints

- Worktree `C:\sistemas\nxt-ad-e4`, branch `aderencia-e4`, banco próprio `nxt_ad_e4` (seed + seed-demo). Um commit por tarefa, `tipo(escopo): o quê (códigos)` + `Co-Authored-By`.
- Migrações em `packages/database/prisma/migrations/2026113004SSSS_<nome>`, em transação (exceto a de `READ_COMMITTED_SNAPSHOT`, que o SQL Server não aceita dentro de transação — comentado no arquivo).
- Só os arquivos da E4 (tabela de donos). Mudança mínima em arquivo de outra etapa vai em commit separado com `[toca EN]`: listagem de contratos (E8) e de parceiros (E6) só ganham o filtro de arquivados.
- Nomes novos em português, exceto o que o framework impõe. Mensagens ao usuário em português, sem termo técnico.
- Não mexe em `CHANGELOG.md`, versão, `docs/ANALISE-DE-ADERENCIA.md`, `.env.example` (E5) nem no `model User` (E2) — o CHECK de `users.role/status` vai só no SQL da migração.

## Review Focus

1. `0.1 + 0.2` em parcelas soma `0.30` exato; reajuste de 4,62% sobre 1.234,56 dá 1.291,60; JSON antigo com número (`valorPago: 100.5`) e novo com texto (`"100.50"`) somam igual; `valorTotal` volta do banco como decimal e nenhum consumidor concatena string. (Tarefas 1 e 2.)
2. `DELETE FROM contract_audit_logs` e `UPDATE partner_audit_logs` direto no banco → erro do trigger; arquivar um contrato não apaga nada e grava `ARQUIVADO` com antes/depois. (Tarefas 4 e 7.)
3. Falha na gravação da trilha desfaz a gravação do registro (mesma transação). (Tarefa 6.)
4. Duas abas editam o mesmo contrato: a segunda recebe 409 "foi alterado por Ana às 14:32" e nada é gravado. (Tarefa 8.)
5. Importação grava lote com SHA-256, contagens e duração; "Desfazer" arquiva o que o lote criou e devolve o "antes" do que atualizou; registro alterado depois do lote impede o desfazer, sem gravar nada pela metade. (Tarefa 10.)
6. `trustServerCertificate=true` com `NODE_ENV=production` → a API não sobe, com mensagem clara. (Tarefa 3.)

---

### Task 1: Dinheiro em decimal exato no core (B-04, parte 1)

**Files:**
- Create: `packages/contracts-core/src/decimal.ts`, `packages/contracts-core/test/decimal.test.ts`
- Modify: `packages/contracts-core/src/num.ts` (`num` aceita objeto decimal do Prisma), `derive.ts`, `parcelas.ts`, `reajuste.ts`, `renovacao.ts` (somas e multiplicações em decimal), `form.ts` (`contractToPayload` grava texto decimal), `index.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Decimal = bigint                      // escala fixa 10^10
  export function decimal(x: unknown): Decimal      // string ('1.234,56' não; '1234.56' sim), number, Prisma.Decimal; inválido = 0
  export function somar(...xs: unknown[]): Decimal
  export function subtrair(a: unknown, b: unknown): Decimal
  export function multiplicar(a: unknown, b: unknown): Decimal
  export function aplicarPercentual(valor: unknown, percentual: unknown): Decimal   // valor × (1 + p/100)
  export function arredondar(d: Decimal, casas?: number): Decimal                   // meio para longe do zero
  export function textoDecimal(x: unknown, casas?: number): string                  // '1234.56'
  export function numeroDecimal(x: unknown): number                                 // só para exibir
  export function textoDinheiro(x: unknown): string                                 // textoDecimal(x, 2)
  ```
- Mantém as assinaturas atuais (`valorVigente(): number` etc.) — o cálculo interno passa a ser decimal e só o resultado final vira número para exibir.

- [ ] **Step 1: Write the failing test** — `decimal.test.ts`: `textoDinheiro(somar('0.1','0.2'))` → `'0.30'`; `somar(0.1, 0.2)` → `'0.30'`; `textoDinheiro(aplicarPercentual('1234.56', '4.62'))` → `'1291.60'`; `arredondar` de `'2.345'` → `'2.35'` e de `'-2.345'` → `'-2.35'`; `decimal({ toString: () => '10.5' })` → `10.5`; `decimal('abc')`/`null`/`NaN` → `0`; `textoDecimal('1e3')` → `'1000.00'`; `numeroDecimal('99999999999999.99')` → `99999999999999.99`. Em `derive`: soma de 3 parcelas `0.1` → `0.3` exato (`toBe(0.3)`); lançamento antigo `valorPago: 100.5` e novo `'100.50'` somam `201`. Em `form`: `contractToPayload` com `valorTotal: '1234.5'` → `'1234.50'`, `valorPago: ''` → `null`.
- [ ] **Step 2:** `cd packages/contracts-core && npx vitest run` → FAIL (módulo não existe).
- [ ] **Step 3: Implement** `decimal.ts` com `bigint` (escala 10¹⁰, sem `parseFloat`), troca as somas de `derive/parcelas/reajuste/renovacao` por `somar/subtrair/aplicarPercentual` e o `round2` do dinheiro por `arredondar(…, 2)`; `contractToPayload` grava `valorTotal`, `valorParcela` e os valores dos JSONs (pagamentos, recebimentos, aditivos, renovações, reajustes realizados) com `textoDinheiro`; `percentual` com `textoDecimal(x, 4)`.
- [ ] **Step 4:** Todos os testes do core → PASS (inclui os de paridade, que não podem mudar de número).
- [ ] **Step 5: Commit** `feat(core): cálculo de dinheiro em decimal exato (B-04)`

### Task 2: `Decimal(18,2)` no banco, na API e na tela (B-04, parte 2)

**Files:**
- Modify: `packages/database/prisma/schema.prisma` (`valorTotal Decimal @default(0) @db.Decimal(18,2)`, `valorParcela Decimal? @db.Decimal(18,2)`)
- Create: `packages/database/prisma/migrations/20261130040000_dinheiro_decimal/migration.sql` (ALTER COLUMN com `ROUND(…, 2)` antes; recria o default)
- Create: `apps/api/src/contracts/dinheiro-do-contrato.ts` + `.test.ts`
- Modify: `apps/api/src/contracts/dto/{create,update}-contract.dto.ts` (aceita número ou texto decimal), `contracts.service.ts` (normaliza antes de gravar), `apps/api/src/instances/contract-vars.ts`, `instances.service.ts` (`contracts.create` do conector), `reports/report-core.ts`/`reports.service.ts`, `dashboard/dashboard.service.ts`, `notifications/contract-scheduler.service.ts`, `import/import-core.ts` (`valorTotal` vira texto decimal)
- Modify (web): `apps/web/src/components/contracts/contract-fields.tsx` (saldos e "total após"), `apps/web/src/lib/contract-options.ts` (`historicoRenegociacao`)

**Interfaces:**
- Produces: `export function dinheiroParaGravar(dados: Record<string, unknown>): Record<string, unknown>` — `valorTotal/valorParcela` → texto `'1234.56'` (o Prisma converte para `Decimal`); os valores dentro de `pagamentos/recebimentos/aditivos/renovacoes/reajustesRealizados` → texto decimal; leitura tolerante (número antigo continua valendo).

- [ ] **Step 1: Write the failing test** — `dinheiro-do-contrato.test.ts`: `{ valorTotal: 1234.5 }` → `'1234.50'`; `{ valorTotal: '1234.567' }` → `'1234.57'`; `{ pagamentos: [{ valorPrevisto: 10, valorPago: null }] }` → `valorPrevisto: '10.00'`, `valorPago: null`; `{ aditivos: [{ novoValor: 5.5, novaParcela: null }] }`; campo ausente continua ausente (PATCH parcial). `contract-vars.test.ts`: `valorTotal` como `Decimal('10.50')` → variável `10.5` (número, para as condições do workflow).
- [ ] **Step 2:** `cd apps/api && npx vitest run src/contracts src/instances/contract-vars.test.ts` → FAIL.
- [ ] **Step 3: Implement**; migração: `UPDATE contracts SET valorTotal = ROUND(valorTotal, 2), valorParcela = ROUND(valorParcela, 2)`, `ALTER COLUMN … DECIMAL(18,2)`, default recriado; os JSONs antigos ficam como estão (a leitura é tolerante e a próxima gravação normaliza). Consumidores que faziam `+=` sobre o valor cru passam por `num()`.
- [ ] **Step 4:** `npx prisma generate`, `npm run db:deploy` em `nxt_ad_e4` → aplica; conferir `SELECT SUM(valorTotal)` antes/depois igual ao centavo; testes de api, web e core → PASS; `tsc --noEmit` em api e web.
- [ ] **Step 5: Commit** `feat(dados): valor e parcela do contrato em Decimal(18,2) (B-04)`

### Task 3: Pool, tempo máximo e conexão segura (B-09, E-02, B-11)

**Files:**
- Create: `apps/api/src/database/conexao-segura.ts` + `.test.ts`
- Modify: `apps/api/src/prisma.service.ts`

**Interfaces:**
- Produces:
  ```ts
  export function urlComLimites(url: string, env: NodeJS.ProcessEnv): string   // acrescenta connectionLimit, poolTimeout, socketTimeout se faltarem
  export function conferirConexaoSegura(url: string, nodeEnv?: string): void   // lança Error em produção com trustServerCertificate=true ou encrypt=false
  export const OPCOES_DE_TRANSACAO: { maxWait: number; timeout: number }
  ```
- `PrismaService` vira instância única no processo (hoje cada módulo cria a sua, com pool próprio: 18 pools).

- [ ] **Step 1: Write the failing test** — URL sem nada → ganha `connectionLimit=10;poolTimeout=10;socketTimeout=120`; URL que já tem `connectionLimit=3` mantém 3; `DB_POOL_MAX=20` → 20; `conferirConexaoSegura('...;trustServerCertificate=true', 'production')` lança com mensagem em português; mesmo com `'development'` não lança; `encrypt=false` em produção lança; `new PrismaService() === new PrismaService()` (mesma instância).
- [ ] **Step 2:** `npx vitest run src/database` → FAIL.
- [ ] **Step 3: Implement**; `PrismaClient({ datasourceUrl, transactionOptions: OPCOES_DE_TRANSACAO })` (`maxWait` 5 s, `timeout` 20 s, sobrescritos por `DB_TX_MAX_WAIT_MS`/`DB_TX_TIMEOUT_MS`), conferido no construtor.
- [ ] **Step 4:** Testes → PASS; subir a API contra `nxt_ad_e4` e conferir o `/health`.
- [ ] **Step 5: Commit** `fix(api): pool único com limite, tempo máximo de consulta e conexão validada em produção (B-09, E-02, B-11)`

### Task 4: Trilha imutável e leitura sem espera (L-06, E-10)

**Files:**
- Modify: `schema.prisma` (`ContractAuditLog`, `PartnerAuditLog`, `ProcessAuditLog` sem `@relation`; comentário do motivo; índice `(entidade, createdAt)`)
- Create: `migrations/20261130040001_trilha_imutavel/migration.sql` (drop das FKs, triggers `tr_<tabela>_somente_inclusao` em `contract_audit_logs`, `partner_audit_logs`, `process_audit_logs`, `login_events`)
- Create: `migrations/20261130040002_leitura_sem_espera/migration.sql` (`ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE`, sem transação)
- Create: `tools/smoke/provar-trilha-imutavel.mjs` (roteiro contra o banco)
- Modify: quem lia `contract.auditLogs`/`partner.auditLogs` pela relação (se houver)

- [ ] **Step 1: Write the failing check** — o roteiro cria um contrato e uma linha de trilha, tenta `UPDATE` e `DELETE` na trilha (espera erro 51000+ com a frase do trigger), confere `is_read_committed_snapshot_on = 1`.
- [ ] **Step 2:** `node tools/smoke/run-with-env.mjs tools/smoke/provar-trilha-imutavel.mjs` → FAIL.
- [ ] **Step 3: Implement** as duas migrações; `THROW 51060, N'A trilha de auditoria não pode ser alterada nem apagada.', 1`.
- [ ] **Step 4:** `npm run db:deploy` → aplica; roteiro → PASS; testes da api → PASS.
- [ ] **Step 5: Commit** `feat(dados): trilha de auditoria imutável e leitura sem espera (L-06, E-10)`

### Task 5: Integridade no banco — FKs, CHECK, unicidade e índices (B-02, B-03, B-13)

**Files:**
- Modify: `schema.prisma` (relações `organization` em Partner, Contract, Notification, AppSetting, Screen, GroupCompany, OrgUnit com `NoAction`; motivo escrito nos que ficam sem FK: RealtimeEvent, WorkflowRole, RoleAssignment, ScreenFieldValue, LoginEvent; `@@index` das 4 FKs e das ordenações)
- Create: `migrations/20261130040003_integridade/migration.sql`
- Create: `apps/api/src/database/duplicado.ts` + `.test.ts` (P2002 do número/documento → 409 em português)
- Modify: `contracts.service.ts`, `partners.service.ts` (traduzem o duplicado)
- Extend: `tools/smoke/provar-trilha-imutavel.mjs` → renomeado `provar-integridade-dos-dados.mjs`

**Interfaces:**
- Produces: `export function conflitoDeDuplicado(e: unknown, entidade: 'contrato' | 'parceiro', valor: string): ConflictException | null`

- [ ] **Step 1: Write the failing test** — `duplicado.test.ts`: erro Prisma `P2002` com alvo `ux_contracts_org_numero` → 409 "Já existe um contrato com o número CT-1 nesta organização."; outro erro → `null`. Roteiro: inserir contrato com número repetido → recusado; `situacao = 'XYZ'` → recusado pelo CHECK; `organizationId` inexistente → recusado pela FK.
- [ ] **Step 2:** testes e roteiro → FAIL.
- [ ] **Step 3: Implement** a migração: antes de criar o índice único, conta duplicados e para com `THROW` listando até 20 valores ("resolva os números repetidos e rode de novo"); confere órfãos de organização da mesma forma; CHECK em `contracts.situacao`, `contracts.natureza`, `partners.status`, `partners.categoria`, `users.role`, `users.status`, `process_definitions.status/kind`, `process_instances.status`, `workflow_tasks.status`, `group_companies.status`, `org_units.status/natureza`, `notifications.severidade`, `screens.status/subjectType`; índices únicos filtrados `ux_contracts_org_numero (organizationId, numero) WHERE numero <> ''` e `ux_partners_org_documento (organizationId, documento) WHERE documento IS NOT NULL AND documento <> ''`; índices de FK e das listas.
- [ ] **Step 4:** `npm run db:deploy` + roteiro + testes → PASS.
- [ ] **Step 5: Commit** `feat(dados): FKs de organização, CHECK, unicidade e índices que faltavam (B-02, B-03, B-13)`

### Task 6: Gravação e trilha na mesma transação; criação com antes/depois (B-10, L-05, L-04)

**Files:**
- Create: `apps/api/src/contracts/trilha-de-criacao.ts` + `.test.ts` (fotografia do que foi criado, campo a campo)
- Modify: `contracts.service.ts` (`create`, `update`), `partners.service.ts` (`create`, `update`), `processes.service.ts` (`create` e `auditar` dentro da transação)
- Test: `apps/api/src/contracts/gravacao-transacional.test.ts`, `apps/api/src/partners/gravacao-transacional.test.ts`

**Interfaces:**
- Produces: `export function mudancasDaCriacao(registro: Record<string, unknown>, rotulos: Record<string, string>): AuditChange[]` — um `{ field, label, before: '—', after }` por campo preenchido.

- [ ] **Step 1: Write the failing test** — prisma falso com `$transaction(fn)` que passa um `tx` próprio: `create` grava contrato **e** trilha pelo `tx` (não pelo client de fora); se `tx.contractAuditLog.create` lança, a promessa rejeita e o teste confere que a gravação foi feita só dentro do `tx` (a transação desfaz). `mudancasDaCriacao` lista número, título, situação e valor, sem campos vazios.
- [ ] **Step 2:** `npx vitest run src/contracts src/partners` → FAIL.
- [ ] **Step 3: Implement** com `this.prisma.$transaction(async (tx) => …)`; a apagada de anexos do `update` continua **depois** da transação (é storage, não banco).
- [ ] **Step 4:** Testes → PASS.
- [ ] **Step 5: Commit** `fix(api): contrato, parceiro e workflow gravam junto com a trilha (B-10, L-05, L-04)`

### Task 7: Arquivar e restaurar contrato, parceiro e workflow (L-04)

**Files:**
- Modify: `schema.prisma` (`arquivadoEm DateTime?`, `arquivadoPor String?`, `arquivadoPorId String?` em Contract, Partner, ProcessDefinition; `statusAntesDeArquivar String?` em ProcessDefinition; índice `(organizationId, arquivadoEm)`)
- Create: `migrations/20261130040004_arquivamento/migration.sql` (workflows já `ARCHIVED` recebem `arquivadoEm = updatedAt`)
- Create: `apps/api/src/database/arquivamento.ts` + `.test.ts`
- Modify: `contracts.service.ts`/`.controller.ts`, `partners.service.ts`/`.controller.ts`, `processes.service.ts`/`.controller.ts` (`POST :id/arquivar`, `POST :id/restaurar` — admin; `DELETE` sai)
- Modify **[toca E8]**: `contracts.service.ts` `loadDerivedRows/query` + `query-contracts.dto.ts` (`mostrarArquivados`); **[toca E6]**: `partners.service.ts` `query/findAll/computeStats` + `query-partners.dto.ts`
- Modify: `notifications/contract-scheduler.service.ts`, `dashboard/dashboard.service.ts`, `reports/reports.service.ts`, `processes.service.ts` (`iniciaveis`), `instances/regras-de-inicio.ts` (contratos para iniciar) — arquivado fica de fora
- Modify (web): `contract-detail-view.tsx`, `partner-detail-view.tsx` (botão "Arquivar…" para admin, faixa "Arquivado em … por …" e "Restaurar"), `modules/contratos/page.tsx`, `modules/parceiros/page.tsx`, `workflows/page.tsx` (chave "Mostrar arquivados"; "Excluir…" vira "Arquivar…")

**Interfaces:**
- Produces:
  ```ts
  export function podeArquivar(r: { arquivadoEm: Date | null }): string | null   // null = pode; texto = motivo
  export function podeRestaurar(r: { arquivadoEm: Date | null }): string | null
  export function mudancasDoArquivamento(evento: 'ARQUIVADO' | 'RESTAURADO', antes: Date | null, depois: Date | null, autor: string): AuditChange[]
  export function filtroDeArquivados(mostrar?: boolean): { arquivadoEm: null } | {}
  ```
- Service: `arquivar(id, org, autor, motivo?)`, `restaurar(id, org, autor)` — trilha `ARQUIVADO`/`RESTAURADO` na mesma transação; `update` de registro arquivado → 409 "Este contrato está arquivado. Restaure antes de alterar."

- [ ] **Step 1: Write the failing test** — `arquivamento.test.ts` (regras puras); `contracts`/`partners`/`processes` com prisma falso: `arquivar` grava `arquivadoEm` + trilha na transação e **não** chama `delete`; arquivar duas vezes → 409; `restaurar` limpa e grava `RESTAURADO`; workflow arquivado guarda o status anterior e volta para ele (ATIVO volta INATIVO, para ninguém iniciar sem querer); `rbac-coverage` cobre `arquivar`/`restaurar` como admin.
- [ ] **Step 2:** testes → FAIL.
- [ ] **Step 3: Implement** API, migração e telas.
- [ ] **Step 4:** Testes de api/web → PASS; na tela, arquivar e restaurar um contrato do seed-demo.
- [ ] **Step 5: Commits** `feat(dados): Arquivar e Restaurar no lugar de Excluir (L-04)` e, separados, `[toca E8] …` / `[toca E6] …` para o filtro das listagens.

### Task 8: Edição simultânea em contrato e parceiro (B-16)

**Files:**
- Create: `apps/api/src/database/edicao-simultanea.ts` + `.test.ts`
- Modify: `update-contract.dto.ts`, `update-partner.dto.ts` (`versao?: string`), `contracts.service.ts`, `partners.service.ts` (`updateMany` com `updatedAt = versao` dentro da transação)
- Modify (web): `contract-detail-view.tsx`, `partner-detail-view.tsx` (guardam o `updatedAt` lido e enviam como `versao`; 409 mostra a frase e oferece recarregar)

**Interfaces:**
- Produces: `export function fraseDeConflito(entidade: 'contrato' | 'parceiro', ultima: { user: string; createdAt: Date } | null): string` — "Este contrato foi alterado por Ana em 29/11/2026 às 14:32, depois que você abriu. Recarregue para ver a versão atual — nada do que você fez foi gravado."

- [ ] **Step 1: Write the failing test** — `fraseDeConflito` com e sem última alteração; service com prisma falso: `versao` antiga → `updateMany` conta 0 → `ConflictException` com a frase e nada de trilha; sem `versao` (conector, rotina) → grava como antes.
- [ ] **Step 2:** testes → FAIL.
- [ ] **Step 3: Implement** API e telas.
- [ ] **Step 4:** Testes → PASS; duas abas na tela.
- [ ] **Step 5: Commit** `feat(dados): edição simultânea recusada com 409 dizendo quem alterou (B-16)`

### Task 9: Conferência da tela no service (S-22)

**Files:**
- Modify: `contracts.service.ts`, `partners.service.ts` (recebem `ConferenciaTelaService`; `create/update` aceitam `conferencia?: { actor, origem }` — sem ela, valem os obrigatórios da tela padrão, sem travas: travas são de quem edita na tela), `contracts.controller.ts`, `partners.controller.ts` (deixam de conferir), `screens/conferencia-tela.service.ts` (`modo: 'tela' | 'sistema'`)
- Modify: `import/import.service.ts` (a conferência roda na prévia: linha que falharia vira ERRO na tela de importação)
- Test: `apps/api/src/screens/conferencia-tela.test.ts` (casos do modo sistema), `apps/api/src/import/import.service.test.ts`

- [ ] **Step 1: Write the failing test** — modo `sistema`: campo travado na padrão **não** recusa; obrigatório faltando ao ativar recusa com 422; o service chama a conferência antes de gravar (prisma falso: nada gravado quando recusa); importação de contrato VIGENTE sem o obrigatório da tela padrão vira linha ERRO com a frase.
- [ ] **Step 2:** testes → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Testes → PASS.
- [ ] **Step 5: Commit** `fix(api): regras da tela valem também na importação e nos conectores (S-22)`

### Task 10: Importação em lote, auditada e reversível (L-09, E-05)

**Files:**
- Modify: `schema.prisma` (`ImportacaoLote`, `ImportacaoRegistro`)
- Create: `migrations/20261130040005_importacao_em_lote/migration.sql` (tabelas, CHECK de `acao`/`tipo`, trigger que recusa DELETE nas duas e UPDATE em `importacao_registros`; no lote, UPDATE só nas colunas de conclusão e de desfazer)
- Create: `apps/api/src/import/lote-de-importacao.ts` + `.test.ts` (pacotes, hash, plano do desfazer)
- Modify: `import.service.ts`, `import.controller.ts` (`GET /import/lotes`, `POST /import/lotes/:id/desfazer`, corpo do aplicar com `arquivo: { nome, sha256 }`)
- Modify (web): `apps/web/src/app/(app)/settings/importacao/page.tsx` (calcula o SHA-256 do arquivo com `crypto.subtle`, envia nome e hash; lista "Importações feitas" com "Desfazer…")

**Interfaces:**
- Produces:
  ```ts
  export const TAMANHO_DO_PACOTE = 100
  export function emPacotes<T>(itens: T[], tamanho?: number): T[][]
  export function sha256DoConteudo(linhas: unknown[]): string
  export interface RegistroDoLote { entidadeTipo: 'CONTRATO' | 'PARCEIRO'; entidadeId: string; acao: 'CRIAR' | 'ATUALIZAR'; antes: Record<string, unknown> | null; depois: Record<string, unknown>; versaoDepois: Date }
  export function planoDoDesfazer(registros: RegistroDoLote[], atuais: Map<string, { updatedAt: Date; arquivadoEm: Date | null }>): { desfazer: RegistroDoLote[]; bloqueados: RegistroDoLote[] }
  ```
- Desfazer: criação → arquiva (nada é apagado); atualização → devolve os campos do "antes"; tudo numa transação, trilha `IMPORTACAO_DESFEITA` em cada registro; registro mudado depois do lote → 409 listando quais, sem gravar nada.

- [ ] **Step 1: Write the failing test** — `emPacotes` (250 → 100/100/50); `sha256DoConteudo` estável; `planoDoDesfazer` separa bloqueados; service com prisma falso: aplicar 3 linhas grava lote + 3 registros + trilha, um pacote = uma transação; linha que falha no pacote é refeita sozinha e só ela vira ERRO; desfazer de lote já desfeito → 409.
- [ ] **Step 2:** testes → FAIL.
- [ ] **Step 3: Implement** API (sem `findFirst` por linha: os existentes já vêm da conferência), migração e tela.
- [ ] **Step 4:** Testes → PASS; importar e desfazer uma planilha pequena na tela.
- [ ] **Step 5: Commit** `feat(import): lote com hash, antes/depois e Desfazer importação (L-09, E-05)`

### Task 11: Procedimento de volta e fechamento (B-21)

**Files:**
- Create: `docs/banco/volta-de-migracao.md` (restaurar o backup pré-migração: quando, como, conferência; o que cada migração desta etapa muda e por que a volta é pelo backup)

- [ ] **Step 1:** Escrever o procedimento.
- [ ] **Step 2:** `npx vitest run` em todos os pacotes, `npx tsc --noEmit` e `npm run lint` em api e web, `node tools/check-deploy-scripts.mjs`, `prisma migrate diff` (migrações × schema) contra banco-sombra — tudo verde; anotar contagens.
- [ ] **Step 3: Commit** `docs(banco): procedimento de volta de migração (B-21)`
