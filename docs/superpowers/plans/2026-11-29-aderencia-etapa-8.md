# Aderência — Etapa 8: documentação e acabamento — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os itens da Etapa 8 de `docs/ANALISE-DE-ADERENCIA.md`: C-01 (README), C-02 (guia de instalação: só "problemas comuns" e "Ainda não coberto"), C-05 (relatórios de segurança), C-06 e S-44c (riscos residuais), C-07 (CLAUDE.md), C-09 (incidentes), A-04 (validação de documento e numeração no core), A-07/A-08 (convenções), A-11 (decisões), D-01 (três ambientes e nota técnica por versão), E-01 (paginação com ordenação estável), F-02 (foco no primeiro erro), F-04 (rótulos), F-06 (aviso único), F-09 (contraste), T-01 (testes de `organization`/`organizations`).

**Architecture:** Regra pura vai para os pacotes `*-core` (usados pela tela e pelo servidor). A listagem de contratos passa a ler o registro completo só da página: uma leitura leve (colunas de ordenação, situação e o que deriva o término) decide a ordem e o recorte com as **mesmas** funções de hoje (`applyQuery`, `computeStats`), e o caminho completo em memória fica só para quando a consulta usa busca, filtros ou colunas derivadas que a leitura leve não cobre. Toda ordenação desempata por `id`. Acessibilidade sai de um contexto do `Field` (id ligado ao rótulo e `aria-invalid`) e de um utilitário `focarPrimeiroErro`. Docs novas em `docs/`, ligadas a partir do `README.md` e do `CLAUDE.md`.

**Tech Stack:** NestJS 11, Next.js 15 (App Router), Prisma 6 / SQL Server, Vitest.

**Spec:** `docs/ANALISE-DE-ADERENCIA.md` (itens citados + "Decisões do PO"); roteiro em `docs/superpowers/plans/2026-11-29-aderencia-roteiro.md` (seção "Execução paralela").

## Global Constraints

- Worktree `C:\sistemas\nxt-ad-e8`, branch `aderencia-e8`, banco `nxt_ad_e8`; um commit por tarefa; sem push nem PR.
- Nomes novos em português (A-08), exceto o que o framework impõe; nada existente é renomeado (as funções `isValidCPF`/`isValidCNPJ`/`isDocumentoValido`/`formatNumero` mudam de lugar, não de nome).
- Donos: em `contracts.service.ts` e `partners.service.ts` só as funções de **listagem** (a E4 mexe em gravar/arquivar); DTOs e mensagens de erro são da E5 (o teto de `pageSize` fica no service, não no DTO); `deploy/README.md` é da E3 (commit separado `[toca E3]`, só "Problemas comuns" e "Ainda não coberto").
- Não mexer em `CHANGELOG.md`, versão, `docs/ANALISE-DE-ADERENCIA.md`; sem Prettier em arquivo que não criei.
- Antes de cada commit: `npx vitest run` no pacote mexido. No fim: `tsc --noEmit` e `npm run lint` em api e web, vitest em todos os pacotes, `node tools/check-deploy-scripts.mjs`.
- Docs citam variáveis por nome, nunca valores; nada de `.env` em log, commit ou relatório.

## Review Focus

1. A lista de contratos devolve as mesmas linhas, na mesma ordem e com os mesmos `total`/`stats` pelos dois caminhos (leve e completo), inclusive com empate na coluna ordenada (desempate por `id`). (Testes na Tarefa 2.)
2. Exportação de contratos e parceiros continua levando o recorte inteiro com o teto de página novo (busca em páginas). (Teste na Tarefa 2.)
3. CPF/CNPJ: a tela e o servidor importam a mesma função do `@nxt/contracts-core`; nenhuma cópia sobra. (`grep` na Tarefa 1.)
4. Salvar contrato/parceiro com obrigatório faltando leva o foco ao primeiro campo marcado `aria-invalid="true"`. (Teste unitário + roteiro manual.)
5. Nenhum botão só com ícone fica sem nome acessível. (Varredura em teste, Tarefa 5.)

---

### Task 1: Validação de documento e numeração no core (A-04)

**Files:**
- Create: `packages/contracts-core/src/documento.ts`, `packages/contracts-core/src/numeracao.ts`
- Test: `packages/contracts-core/test/documento.test.ts` (o teste da api `apps/api/src/partners/doc-validation.test.ts` **muda de lugar** para cá, com os casos de hoje), `packages/contracts-core/test/numeracao.test.ts`
- Modify: `packages/contracts-core/index.ts` (exporta os dois)
- Modify: `apps/api/src/partners/partners.service.ts` (só o import), `apps/api/src/cnpj/cnpj.service.ts` (import), `apps/api/src/contracts/contracts.service.ts` (troca a cópia local de `formatNumero`/`NumberingCfg`/`CONTRACT_NUMBERING_KEY` pelo import)
- Modify: `apps/web/src/components/partners/{partner-detail-view,partner-fields,partner-new-form}.tsx`, `apps/web/src/components/contracts/contract-new-form.tsx`, `apps/web/src/app/(app)/settings/tabelas/parametros/page.tsx` (imports)
- Delete: `apps/web/src/lib/doc-validation.ts`, `apps/api/src/partners/doc-validation.ts`, `apps/web/src/lib/contract-numbering.ts`

**Interfaces:**
- Produces: `isValidCPF(v: string): boolean`, `isValidCNPJ(v: string): boolean` (CNPJ alfanumérico), `isDocumentoValido(categoria: string, documento: string): boolean`
- Produces: `CONTRACT_NUMBERING_KEY`, `interface NumberingCfg`, `DEFAULT_NUMBERING`, `formatNumero(cfg, seq, ano)`, `proximaSeq(cfg, ano)`, `previewNumero(cfg, ano)`

- [ ] **Step 1: Write the failing test** — mover o teste da api para `test/documento.test.ts` importando de `../src/documento`; `numeracao.test.ts`: `formatNumero({prefixo:'CTR',separador:'-',incluirAno:true,digitos:4,sufixo:'',...}, 7, 2026)` → `'CTR-2026-0007'`; sem ano e com sufixo `'A'` → `'CTR-0007-A'`; `digitos: 0` → sem zeros; `proximaSeq` com `incluirAno` e `ano` diferente → `inicio`; mesmo ano → `proximo`; `previewNumero` = `formatNumero(proximaSeq)`.
- [ ] **Step 2:** `cd packages/contracts-core && npx vitest run test/documento.test.ts test/numeracao.test.ts` → FAIL (módulos não existem).
- [ ] **Step 3: Implement** os dois módulos (conteúdo de hoje, com o comentário dizendo que é a fonte única) e trocar todos os imports.
- [ ] **Step 4:** `grep -rn "doc-validation\|contract-numbering" apps packages --include=*.ts --include=*.tsx` → nenhuma ocorrência; vitest no core, na api e no web → PASS; `tsc --noEmit` em api e web.
- [ ] **Step 5: Commit** `refactor(core): validação de CPF/CNPJ e numeração de contrato numa fonte só (A-04)`

### Task 2: Paginação com ordenação estável e teto de página (E-01)

**Files:**
- Modify: `apps/api/src/contracts/list-query.ts` (desempate por `id` no `applyQuery`; `TETO_DA_PAGINA`; `tamanhoDaPagina`; `cabeNaLeituraLeve`; `linhaLeve`)
- Test: `apps/api/src/contracts/list-query.test.ts` (casos novos)
- Modify: `apps/api/src/contracts/contracts.service.ts` — só `query()` e `loadDerivedRows()` (leitura leve + registro completo só da página)
- Modify: `apps/api/src/partners/partners.service.ts` — só `buildOrder` (exportado, com desempate por `id`), o comparador de `queryByCustomSort` e o teto em `query()`
- Test: `apps/api/src/partners/ordem-da-lista.test.ts`
- Modify: `apps/api/src/instances/instances.service.ts` — só `listInstances` (`take` + desempate); `apps/api/src/dashboard/dashboard.service.ts` (pede a lista inteira, como hoje)
- Create: `apps/api/src/instances/consulta-da-listagem.ts` + test
- Create: `apps/web/src/lib/buscar-todas-as-paginas.ts` + test; Modify: exportação em `apps/web/src/app/(app)/modules/{contratos,parceiros}/page.tsx`

**Interfaces:**
- Produces (list-query): `export const TETO_DA_PAGINA = 1000`; `export function tamanhoDaPagina(pedido: number | undefined, padrao: number): number` (1..TETO); `export const COLUNAS_DA_LEITURA_LEVE: ReadonlySet<string>` = numero, titulo, inicio, termino, situacao, data_assinatura, moeda, condicao_pagamento; `export function cabeNaLeituraLeve(dto): boolean` (sem busca, sem filtros avançados, sem filtro na coluna e ordenação ausente ou numa coluna do conjunto); `export function linhaLeve(c): ListRow` (mesmo `termino`/campos do `toRow`, o resto vazio).
- Produces (partners): `export function buildOrder(sort?)` → sempre array terminando em `{ id: 'asc' }`.
- Produces (instances): `export const LIMITE_DA_LISTA_DE_INSTANCIAS = 1000`; `export function consultaDaListagem(organizationId, opts: { status?, id?, limite?: number | null })` → `{ where, orderBy: [{updatedAt:'desc'},{id:'desc'}], take? }`.
- Produces (web): `export async function buscarTodasAsPaginas<T>(buscar: (pagina: number, tamanho: number) => Promise<{ rows: T[]; total: number } | null>, tamanho: number, maximo = 10000): Promise<T[] | null>`.
- Consumes: nada de outras etapas. **Contrato da API mantido**: `POST /contracts/query` devolve `{ rows, total, stats, customValues }`; `GET /instances` devolve array.

- [ ] **Step 1: Write the failing tests** — `applyQuery` com duas linhas de mesmo `numero` e ids `b`,`a` → `a` antes de `b` nas duas direções (o desempate é sempre `id` crescente); `tamanhoDaPagina(undefined, 25)` → 25, `(0, 25)` → 1, `(10000, 25)` → 1000; `cabeNaLeituraLeve({})` → true, com `search` → false, com `sort:{col:'valor_total'}` → false, com `situacao` → true; `linhaLeve` com aditivo ativo que muda o término → `termino` do aditivo; equivalência: para um conjunto de 6 contratos com aditivos, `applyQuery(leves)` e `applyQuery(completos)` dão a mesma ordem de ids e `computeStats` igual. `buildOrder(undefined)` → `[{createdAt:'desc'},{id:'asc'}]`; `buildOrder({col:'razaoSocial',dir:'desc'})` termina em `{id:'asc'}`. `consultaDaListagem('o1', {})` → `take: 1000`; `{limite: null}` → sem `take`; `{id:'x'}` → `where.id === 'x'`. `buscarTodasAsPaginas` com 2.500 itens e tamanho 1000 → 3 chamadas e 2.500 itens; erro na 2ª → `null`.
- [ ] **Step 2:** `cd apps/api && npx vitest run src/contracts src/partners src/instances` e `cd apps/web && npx vitest run src/lib/buscar-todas-as-paginas.test.ts` → FAIL.
- [ ] **Step 3: Implement**: no `query()` de contratos, se `cabeNaLeituraLeve(dto)`: `findMany` com `select` leve (`id, numero, titulo, situacao, inicioVigencia, terminoVigencia, dataAssinatura, moeda, condicaoPagamento, aditivos, renovacoes, createdAt`) e `orderBy [{createdAt:'desc'},{id:'desc'}]`; `stats = computeStats(leves)`; `applyQuery(leves, { situacao, sort, customMeta: vazio, customValues: vazio })`; recorta a página; `loadDerivedRows(org, idsDaPagina)` e reordena pelos ids; valores personalizados **só** dos ids da página. Senão, o caminho de hoje. Partners: `buildOrder` com desempate, comparador com `a.localeCompare(b)` no empate, teto. Instances: `listInstances` usa `consultaDaListagem`; o dashboard passa `{ limite: null }`. Web: as duas exportações usam `buscarTodasAsPaginas` com `TETO = 1000`.
- [ ] **Step 4:** Testes → PASS; `tsc --noEmit` na api e no web; roteiro manual com o banco `nxt_ad_e8` (seed-demo, 59 contratos): `POST /contracts/query` com `pageSize: 5` nas páginas 1 e 2 sem repetir linha; ordenação por `titulo` e com `search`.
- [ ] **Step 5: Commit** `perf(api): listas paginadas com desempate por id e teto de página (E-01)`

### Task 3: Testes de `organization` e `organizations` (T-01)

**Files:**
- Test: `apps/api/src/organization/org-units.service.test.ts`, `apps/api/src/organization/group-companies.service.test.ts`, `apps/api/src/organizations/organizations.service.test.ts`

**Interfaces:** nenhuma nova; prisma falso com `vi.fn()`.

- [ ] **Step 1: Write the tests**: unidade — toda consulta leva o `organizationId` do token; mover para si mesma → 400; destino de outra empresa → 400; destino dentro da subárvore → 400 com o nome das duas; destino de outra organização → 404; `moveTargets` exclui a subárvore; `remove` apaga a subárvore inteira num `deleteMany`; `subtreeIds` termina mesmo com ciclo no banco. Empresa — `findOne` de outra organização → 404 e `update`/`remove` não chamam o prisma de escrita. Organização — `findBySlug` com slug de outra organização → 404 (a consulta usa `id: organizationId`).
- [ ] **Step 2:** `cd apps/api && npx vitest run src/organization src/organizations` → PASS (testes de caracterização: travam o comportamento de hoje, que está certo). Se algum falhar, é defeito: corrigir com o teste.
- [ ] **Step 3: Commit** `test(api): organização, empresas e unidades com isolamento e árvore conferidos (T-01)`

### Task 4: Foco no primeiro erro e campo ligado ao rótulo (F-02, parte de F-04)

**Files:**
- Create: `apps/web/src/lib/foco-no-erro.ts` + test
- Create: `apps/web/src/components/forms/campo-contexto.tsx` (`CampoContexto`, `CamposComErro` provider, `useCampo()`)
- Modify: `Field`/`Txt`/`Area`/`Sel` em `apps/web/src/components/contracts/contract-fields.tsx` e `apps/web/src/components/partners/partner-fields.tsx`
- Modify: `apps/web/src/components/contracts/contract-new-form.tsx`, `apps/web/src/components/partners/partner-new-form.tsx`, `apps/web/src/components/processes/workflow-screen-task.tsx` (depois de abrir as seções, chama `focarPrimeiroErro`)

**Interfaces:**
- Produces: `export const SELETOR_DE_ERRO = '[aria-invalid="true"]'`; `export function focarPrimeiroErro(raiz: { querySelector(s: string): AlvoDeFoco | null } | null | undefined): boolean` — rola até o primeiro campo com erro (`scrollIntoView({ block: 'center' })`) e foca (`focus({ preventScroll: true })`); devolve se achou.
- Produces: `export function camposComErro(itens: { campo: string }[]): ReadonlySet<string>`.
- Produces: `Field` gera `id` com `useId()`, liga `<label htmlFor>` e entrega `{ id, invalido }` por contexto; `Txt/Area/Sel` usam `id` e `aria-invalid`. `invalido` = o rótulo do campo está entre os faltantes do formulário.

- [ ] **Step 1: Write the failing test**: raiz nula → false; raiz sem erro → false; raiz com alvo → chama `scrollIntoView` e `focus({ preventScroll: true })` e devolve true; `camposComErro([{campo:'Título'},{campo:'Título'}])` → Set de 1.
- [ ] **Step 2:** `cd apps/web && npx vitest run src/lib/foco-no-erro.test.ts` → FAIL.
- [ ] **Step 3: Implement** e ligar nos três formulários (no `submit` que esbarra em obrigatório e no `revelar` da tarefa: `requestAnimationFrame(() => requestAnimationFrame(() => focarPrimeiroErro(ref.current)))`, porque a seção acabou de abrir).
- [ ] **Step 4:** Testes e `tsc --noEmit` do web → PASS.
- [ ] **Step 5: Commit** `feat(web): foco no primeiro campo com erro e rótulo ligado ao campo (F-02, F-04)`

### Task 5: Nome acessível nos botões só com ícone (F-04)

**Files:**
- Create: `apps/web/src/lib/varredura-acessibilidade.ts` (função pura que acha `<button>`/`<Button>` cujo conteúdo é só um ícone e sem `aria-label`/`title`/`aria-labelledby`)
- Test: `apps/web/src/lib/varredura-acessibilidade.test.ts` (casos da função **e** varredura de `apps/web/src/**/*.tsx` esperando zero)
- Modify: os ~53 botões listados pela varredura (`aria-label` em português, verbo + objeto: "Fechar", "Remover sócio", "Mês anterior"…)

- [ ] **Step 1: Write the failing test** — a função acha `<button onClick={() => x()}><X className="h-4 w-4" /></button>`; ignora o mesmo botão com `aria-label="Fechar"` ou `title="Fechar"`; ignora botão com texto; acha `{a ? <ChevronDown/> : <ChevronRight/>}`. A varredura do `src` espera `[]`.
- [ ] **Step 2:** `cd apps/web && npx vitest run src/lib/varredura-acessibilidade.test.ts` → FAIL listando os botões.
- [ ] **Step 3: Implement** os `aria-label`.
- [ ] **Step 4:** Teste → PASS; `npm run lint` no web.
- [ ] **Step 5: Commit** `fix(web): botões só com ícone ganham nome acessível (F-04)`

### Task 6: Aviso único — remover `@radix-ui/react-toast` (F-06)

**Files:**
- Modify: `apps/web/package.json`, `package-lock.json` (`npm uninstall -w @nxt/web @radix-ui/react-toast`)
- Modify: `apps/web/src/lib/varredura-acessibilidade.test.ts` (caso: nenhum arquivo importa `@radix-ui/react-toast`)
- O padrão escrito vai em `docs/convencoes.md` (Tarefa 8).

- [ ] **Step 1:** teste "nenhum import de `@radix-ui/react-toast` e a dependência não está no package.json" → FAIL (está no package.json).
- [ ] **Step 2:** desinstalar; teste → PASS; `tsc --noEmit` do web.
- [ ] **Step 3: Commit** `chore(web): remove a biblioteca de toast sem uso; aviso é inline + diálogo (F-06)`

### Task 7: Contraste WCAG AA dos temas (F-09)

**Files:**
- Create: `apps/web/src/lib/contraste.ts` (`luminancia`, `razaoDeContraste`, `coresDosTemas(css)`) + `apps/web/src/lib/contraste.test.ts` (lê `src/app/globals.css`)
- Modify: `apps/web/src/app/globals.css` (só os tokens que reprovam)

**Interfaces:**
- Produces: `razaoDeContraste(a: string, b: string): number` (aceita trinca HSL, trinca RGB e `#hex`); `coresDosTemas(css: string): Record<IdTema, Record<string, string>>` (o tema herda `:root` e, se escuro, `.dark`).

- [ ] **Step 1: Write the failing test**: `razaoDeContraste('#000000', '#FFFFFF')` → 21; para cada um dos 8 temas de `TEMAS`, os pares de texto (`foreground`/`background`, `foreground`/`card`, `muted-foreground`/`background`, `muted-foreground`/`card`, `destructive-foreground`/`destructive`, `primary-foreground`/`primary`) ≥ 4,5. Exceção registrada no próprio teste, com motivo: `nxt-claro` `primary` (verde da marca, 3,48) exige ≥ 3 (texto grande/componente) até decisão do PO — vira risco residual no `SECURITY.md`/relatório.
- [ ] **Step 2:** → FAIL em `muted-foreground` do Nxt-Claro (4,40) e `destructive` dos temas claros (3,78).
- [ ] **Step 3: Implement**: `--muted-foreground` do `:root` para `150 8% 40%`; `--destructive` do `:root` para `0 72% 51%` (vermelho-600; os temas claros herdam).
- [ ] **Step 4:** Teste → PASS.
- [ ] **Step 5: Commit** `fix(web): contraste AA conferido em teste nos 8 temas (F-09)`

### Task 8: Convenções e decisões (A-07, A-08, A-11, F-06)

**Files:**
- Create: `docs/convencoes.md` (pastas, sufixos, nomes de banco, idioma — regra do PO —, padrão de aviso: erro inline + `confirm-dialog`, sem toast; foco no primeiro erro; `aria-label` em botão só com ícone)
- Create: `docs/decisoes/README.md` (índice e modelo) e `001-bff-token-so-no-cookie.md`, `002-sql-server-json-em-texto.md`, `003-exclusao-logica-e-trilha-imutavel.md`, `004-so-o-web-publicado.md`, `005-workflow-sem-acao-automatica.md`

- [ ] **Step 1:** conferir no código o que cada documento afirma (nomes de pasta, sufixos, `@db.NVarChar(Max)`/`Json`, `next.config`, `deploy/nginx/nxt.conf`, specs do workflow).
- [ ] **Step 2:** escrever; links relativos conferidos por script (todo `](caminho)` existe).
- [ ] **Step 3: Commit** `docs: convenções de nomes e registro de decisões de arquitetura (A-07, A-08, A-11, F-06)`

### Task 9: Incidentes, riscos residuais e relatórios de segurança (C-09, C-06, S-44c, C-05)

**Files:**
- Create: `docs/incidentes.md`, `docs/seguranca/README.md`
- Modify: `SECURITY.md` (seção "Riscos residuais" + link para `docs/seguranca/`)

- [ ] **Step 1:** levantar onde estão os logs (`C:\nxt\logs`, `journalctl`), o caminho de volta de versão e de restauração (`deploy/backup/*`), a troca de segredos (`AUTH_JWT_SECRET`, `MAIL_ENCRYPTION_KEY` com `tools/rotate-mail-key.mjs`, senha do banco) e os moderados do `npm audit --omit=dev`.
- [ ] **Step 2:** escrever: incidentes (quem acionar com campos em branco para o PO, severidade, primeiros 15 minutos, logs, voltar versão, restaurar, trocar segredos, depois do incidente); riscos residuais (tabela risco · mitigação · quem aceitou · data, com S-08, A-01, E-06, F-07, L-15, o contraste da marca e os moderados do npm); `docs/seguranca/README.md` (onde ficam os relatórios, formato, status por achado; a análise de aderência é o primeiro).
- [ ] **Step 3: Commit** `docs: resposta a incidentes, riscos residuais e índice dos relatórios de segurança (C-09, C-06, S-44c, C-05)`

### Task 10: Ambientes e nota técnica por versão (D-01)

**Files:**
- Modify: `docs/versionamento.md` (seção "Ambientes": dev, homologação, produção; passo "instalar e validar na homologação" antes da tag; nota técnica em `docs/versoes/X.Y.Z.md`)
- Create: `docs/versoes/MODELO.md`

- [ ] **Step 1:** escrever; o passo a passo numerado continua com a regra de não enviar sem o PO.
- [ ] **Step 2: Commit** `docs: três ambientes, validação na homologação e nota técnica por versão (D-01)`

### Task 11: README na raiz e CLAUDE.md (C-01, C-07)

**Files:**
- Create: `README.md`
- Modify: `CLAUDE.md` (a partir do `CLAUDE-MODELO`, adaptado; mantém a seção "Versões")

- [ ] **Step 1:** conferir os comandos reais (`package.json` da raiz e dos apps, `tools/smoke/*`, `docker-compose.yml`, `.env.example`) e os nomes das variáveis.
- [ ] **Step 2:** escrever; links conferidos por script.
- [ ] **Step 3: Commit** `docs: README na raiz e CLAUDE.md com as regras do projeto (C-01, C-07)`

### Task 12: Guia de instalação — problemas comuns `[toca E3]` (C-02)

**Files:**
- Modify: `deploy/README.md` — só a seção "Ainda não coberto" (atualizada) e uma seção nova "Problemas comuns"

- [ ] **Step 1:** escrever a partir do que os scripts fazem (BOM, porta ocupada, migração pendente, `/health`, certificado, serviço em laço de 5 tentativas).
- [ ] **Step 2:** `node tools/check-deploy-scripts.mjs` → PASS.
- [ ] **Step 3: Commit** `docs(deploy): problemas comuns e pendências atualizadas no guia de instalação [toca E3] (C-02)`

### Task 13: Fechamento da etapa

- [ ] `npx tsc --noEmit` e `npm run lint` em api e web; `npx vitest run` em api, web e nos três `*-core`; `node tools/check-deploy-scripts.mjs` → tudo verde, contagens no relatório.
- [ ] Relatório (regra 9 do roteiro). Sem `CHANGELOG.md`, sem status na análise — isso é da integração.
