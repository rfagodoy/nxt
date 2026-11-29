# Aderência — Etapa 7: CI, pacote e testes de ponta a ponta — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os itens da Etapa 7 de `docs/ANALISE-DE-ADERENCIA.md`: B-07, Q-04, S-40, S-40b, S-40e/A-03, R-01, R-03, R-05, R-07, R-08, R-09, D-06, D-12, A-05 (`check:versao`), A-09, A-10, Q-06, Q-07, T-04, T-05, T-06, T-08, T-10, T-11, T-12, E-04.

**Architecture:** O CI ganha, ao lado do `build-test-audit` (check obrigatório do master, **não muda de nome**), quatro jobs: `segredos` (gitleaks no histórico inteiro), `banco` (SQL Server em container, banco criado do zero, `migrate deploy` duas vezes, `migrate diff --exit-code`, seed e roteiros sem intervenção), `pacote` (monta o .zip de produção com SHA-256 e publica como artefato) e `e2e` (Playwright + axe, só em push para `master` e `workflow_dispatch`). As conferências novas são scripts `.mjs` sem dependência (`tools/check-*.mjs`, `tools/montar-pacote.mjs`), com a lógica em funções exportadas e testadas por `node --test` (`tools/test/*.test.mjs`). As regras de arquitetura do web entram no ESLint e têm teste que roda o próprio ESLint sobre trechos de código.

**Tech Stack:** GitHub Actions, SQL Server 2022 (container), Prisma 6, Node 24 (LTS ativa), ESLint 9, Vitest 4, Playwright + `@axe-core/playwright`, gitleaks.

**Spec:** `docs/ANALISE-DE-ADERENCIA.md` (itens citados + "Decisões do PO"); roteiro em `docs/superpowers/plans/2026-11-29-aderencia-roteiro.md` (seção "Execução paralela").

## Global Constraints

- Branch `aderencia-e7` (worktree `C:\sistemas\nxt-ad-e7`); um commit por tarefa; sem push nem PR.
- Banco local só `nxt_ad_e7`; api em 3171 e web em 3170 quando subir localmente.
- Não mexer em `CHANGELOG.md`, versões, `docs/ANALISE-DE-ADERENCIA.md`, `deploy/**` (E3) nem `apps/*/.env.example` e os 3 `catch {}` de rede (E5). Nada de Prettier geral.
- Nenhuma senha fixa em código de teste: E2E e smokes leem usuário e senha do ambiente.
- Código novo em português, exceto o que a ferramenta impõe.
- Fim da etapa: `tsc --noEmit` e `npm run lint` (0 erros) em api e web, `vitest` em todos os pacotes, `node --test` das ferramentas e `node tools/check-deploy-scripts.mjs` verdes.

## Review Focus

1. A segunda execução de `prisma migrate deploy` no job `banco` não aplica nada, e o `migrate diff` falha se o `schema.prisma` mudar sem migração. (Tarefa 11.)
2. O pacote não contém `devDependencies` (ex.: `vitest`, `eslint`, `@nestjs/cli`) mas contém o Prisma CLI, o client gerado e os engines, e o `.sha256` confere com o .zip. (Tarefa 9.)
3. `check-bundle-web` reprova um `.next/static` com `prisma`, `sqlserver://`, `AUTH_JWT_SECRET` ou `SELECT ... FROM`, e aprova o build atual. (Tarefa 4.)
4. Os roteiros de dados não apagam nada que não criaram: com um parceiro "DEMO …" criado à mão, `seed-demo` aborta em vez de apagá-lo. (Tarefa 6.)
5. Regras de lint: `import '@nxt/database'` e `fetch('/bff/x')` no web e `catch {}` vazio dão **erro**; variável não usada dá erro; arquivo com 801 linhas dá **aviso**. (Tarefa 5.)

---

### Task 1: Uma linha de Node só (R-03, R-09)

**Files:**
- Create: `.nvmrc` (`24`)
- Modify: `package.json` (`engines.node` = `>=24 <25`)
- Modify: `.github/workflows/ci.yml` (`node-version-file: .nvmrc`) — feito junto da Tarefa 11

Hoje: `engines >=20`, CI em 22, máquina local em 24.22. Node 20 saiu de suporte em 04/2026; 24 é a LTS ativa e é a que o desenvolvimento já usa. A conferência entre `.nvmrc`, `engines` e CI fica na Tarefa 3.

- [ ] Step 1: teste da Tarefa 3 cobre (`linhaDoNode`); aqui só os arquivos.
- [ ] Step 2: Commit `chore: Node 24 em .nvmrc e engines (R-03, R-09)`

### Task 2: `.env.*` fora do Git (S-40b)

**Files:**
- Modify: `.gitignore` (`.env.*` + `!.env.example`; pasta `.nxt-roteiros/` dos registros da Tarefa 6; `e2e/relatorio`, `e2e/resultados`, `pacote/`)
- Test: `tools/test/gitignore.test.mjs`

- [ ] Step 1: teste com `git check-ignore -q`: ignora `.env`, `.env.local`, `.env.production`, `apps/api/.env.staging`; **não** ignora `apps/api/.env.example`, `apps/web/.env.example`.
- [ ] Step 2: `node --test tools/test/gitignore.test.mjs` → FAIL em `.env.production`.
- [ ] Step 3: ajustar `.gitignore` → PASS.
- [ ] Step 4: Commit `chore: .gitignore cobre todo .env.* menos o exemplo (S-40b)`

### Task 3: Conferência de versão (A-05 `check:versao`)

**Files:**
- Create: `tools/check-versao.mjs`
- Test: `tools/test/check-versao.test.mjs`
- Modify: `package.json` (`"check:versao": "node tools/check-versao.mjs"`, `"test:tools": "node --test tools/test/"`)

**Interfaces:**
- `export function conferirVersoes(pacotes: {caminho, versao}[]): string[]` — problemas; vazio = ok
- `export function conferirLinhaDoNode({ nvmrc, engines, ci }): string[]` — `.nvmrc` com major N, `engines` aceitando N e recusando N+1 e N-1, CI com `node-version-file: .nvmrc`
- CLI: lê todos os `package.json` dos workspaces + raiz, `.nvmrc` e `ci.yml`; sai 1 com a lista.

- [ ] Step 1: testes — versões iguais → `[]`; uma diferente → problema com o caminho e as duas versões; `.nvmrc` `24` com engines `>=20` → problema; com `>=24 <25` → `[]`; CI com `node-version: "22"` → problema.
- [ ] Step 2: FAIL (módulo não existe) → implementar → PASS; `node tools/check-versao.mjs` no repo → ok.
- [ ] Step 3: Commit `ci: check:versao confere a versão dos pacotes e a linha do Node (A-05, R-03)`

### Task 4: Varredura do bundle do web (A-03, S-40e)

**Files:**
- Create: `tools/check-bundle-web.mjs`
- Test: `tools/test/check-bundle-web.test.mjs`

**Interfaces:**
- `export const PROIBIDOS: { nome, regex, motivo }[]` — `@prisma/client`/`PrismaClient`, `sqlserver://`, `AUTH_JWT_SECRET`, `MAIL_ENCRYPTION_KEY`, `DATABASE_URL`, `ADMIN_PASSWORD`, SQL (`SELECT … FROM`, `INSERT INTO`, `DELETE FROM`, `UPDATE … SET`, `CREATE TABLE`) e `-----BEGIN … PRIVATE KEY-----`
- `export function varrerTexto(texto, arquivo): {arquivo, nome, trecho}[]`
- `export function varrerPasta(pasta): achados[]` (só `.js`, `.css`, `.json`, `.map` não — mapas ficam de fora porque não vão ao navegador em produção)
- CLI: `node tools/check-bundle-web.mjs [apps/web/.next/static]`; sem a pasta → erro "rode o build antes"; achado → sai 1 listando arquivo e trecho.

- [ ] Step 1: testes com pasta temporária — limpa → `[]`; um `.js` com `new PrismaClient(`, outro com `"sqlserver://x"`, outro com `process.env.AUTH_JWT_SECRET`, outro com `select id from users` → 4 achados; palavra "prisma" solta em texto de interface ("prismático") não reprova.
- [ ] Step 2: FAIL → implementar → PASS; rodar contra o build real do web → 0 achados.
- [ ] Step 3: Commit `ci: varredura do bundle do web atrás de servidor e segredo (A-03, S-40e)`

### Task 5: Regras de lint (A-09, Q-06, Q-07, A-10, no-empty)

**Files:**
- Modify: `apps/web/eslint.config.mjs`, `apps/api/eslint.config.mjs`
- Test: `apps/web/src/lint-regras.test.ts`, `apps/api/src/lint-regras.test.ts` (rodam `new ESLint().lintText(...)` com a config do pacote)
- Modify: `apps/web/src/components/processes/perguntas-da-etapa.tsx:557` (o único não usado), os `catch {}` de `localStorage` (comentário do motivo)

Regras:
- web: `no-restricted-imports` de `@nxt/database`, `@prisma/*`, `prisma` (A-09); `no-restricted-syntax` para `fetch('/bff…')` e ``fetch(`/bff…`)`` fora de `src/lib/http.ts` (Q-06, use `apiFetch`)
- web e api: `no-empty` com `allowEmptyCatch: false`; `@typescript-eslint/no-unused-vars` **erro** (Q-07); `max-lines` 800 (sem brancos/comentários) **warn** (A-10)
- Os 3 `catch {}` de rede (`contract-detail-view.tsx`, `contract-new-form.tsx`, `partner-detail-view.tsx`) são da E5: ficam num bloco de exceção **temporário** (`no-empty: warn` só nesses 3 arquivos), com comentário para a integração remover quando a E5 entrar.

- [ ] Step 1: testes — `import { prisma } from '@nxt/database'` → erro `no-restricted-imports`; `fetch('/bff/x')` em `src/app/x.tsx` → erro; o mesmo em `src/lib/http.ts` → sem erro; `try { a() } catch {}` → erro `no-empty`; `try { a() } catch { /* motivo */ }` → sem erro; `const x = 1` não usado → severidade 2; arquivo de 801 linhas → severidade 1 `max-lines`.
- [ ] Step 2: FAIL → configs → PASS; corrigir o código até `npm run lint` dar 0 erros nos dois.
- [ ] Step 3: Commit `chore(lint): regras de arquitetura e catch vazio viram erro (A-09, Q-06, Q-07, A-10)`

### Task 6: Roteiros apagam só o que criaram (T-05)

**Files:**
- Create: `tools/smoke/registro-de-criados.mjs`
- Test: `tools/test/registro-de-criados.test.mjs`
- Modify: `tools/smoke/smoke-escala.mjs`, `tools/smoke/smoke-import.mjs`, `tools/seed-demo.mjs`, `tools/smoke/README.md`

**Interfaces:**
- `export function novoRegistro(nome, { pasta = '.nxt-roteiros' } = {})` → `{ anotar(modelo, ids), ids(modelo), salvar(), apagarArquivo(), vazio() }`; `carregarRegistro(nome)` lê o que um `seed-demo` anterior gravou (o `--limpar` roda em outro processo)
- `export async function apagarCriados(prisma, registro, ordem)` — apaga por `id in [...]` na ordem dada (filhos antes), em fatias de 1000 (limite de parâmetros do SQL Server)
- `export async function exigirMarcaLivre(contagens)` — recebe `{ descricao: n }`; se algum > 0, lança erro dizendo o que existe e como limpar

Comportamento novo:
- `smoke-escala`: aborta se já houver parceiro/contrato com `ESCALA-TESTE`; anota os ids (`findMany` pelos documentos/números que ele mesmo gerou, logo depois de importar) e apaga só esses no fim e no erro.
- `smoke-import`: aborta se os CNPJs reservados ou o número `SMOKE-IMP-001` já existirem; apaga pelos ids.
- `seed-demo`: aborta se houver `DEMO …` sem registro; grava o registro em `.nxt-roteiros/seed-demo.json`; `--limpar` apaga só os ids do registro.

- [ ] Step 1: testes com um `prisma` falso (objetos com `deleteMany`/`count` que registram as chamadas): `apagarCriados` chama `deleteMany({ where: { id: { in: [...] } } })` na ordem, em fatias de 1000 para 2500 ids; nunca chama com `in: []`; `exigirMarcaLivre({ 'parceiros DEMO': 2 })` lança com "2 parceiros DEMO"; registro salvo e recarregado devolve os mesmos ids.
- [ ] Step 2: FAIL → implementar → PASS; rodar `seed-demo` duas vezes e `--limpar` no `nxt_ad_e7`.
- [ ] Step 3: Commit `fix(tools): roteiros apagam pelo id do que criaram e abortam se a marca existir (T-05)`

### Task 7: Rollback provocado (T-04)

**Files:**
- Create: `tools/smoke/smoke-rollback.mjs`
- Modify: `tools/smoke/README.md`

O roteiro instala, no banco de teste, um **gatilho temporário** que lança erro no meio da gravação (`THROW` em `AFTER INSERT`), roda a operação pela API e confere que nada ficou pela metade; o gatilho sai no `finally`:
1. **Importação:** gatilho em `partner_audit_logs` que falha quando o parceiro tem a marca `ROLLBACK-FALHA`. Importa 3 parceiros (2 bons, 1 marcado). Confere: nenhum parceiro marcado gravado sem trilha; todo parceiro gravado tem a sua linha de trilha.
2. **Ativação:** gatilho em `process_definition_versions` que falha para o id do workflow de teste. Ativa um workflow em rascunho. Confere: a resposta é erro; o workflow continua `DRAFT`, `version` e `compiledGraph` iguais aos de antes; nenhuma trilha `ATIVADO` nova.
Hoje as duas gravações não são transacionais (`import.service.ts` grava parceiro e trilha em comandos separados; `processes.service.ts#activate` faz `update` → `retratar` → `auditar`), então o roteiro **reproduz o defeito** e deve falhar até a E4 (transações) entrar. Abortar se o banco não se chamar `nxt_ad_*`, `nxt_ci*` ou `*_teste`.

- [ ] Step 1: escrever o roteiro; rodar no `nxt_ad_e7` → FAIL esperado (registrar a saída).
- [ ] Step 2: Commit `test(tools): roteiro que interrompe importação e ativação e confere o rollback (T-04)`

### Task 8: Carga simples (E-04)

**Files:**
- Create: `tools/carga/carga-simples.mjs`, `tools/carga/README.md`

`autocannon` via `npx` (sem virar dependência): o roteiro faz login, pega o token e dispara N conexões simultâneas por D segundos contra 4 rotas de leitura (lista de contratos, de parceiros, dashboard, caixa de tarefas), imprimindo p50/p97,5/p99, req/s e erros, e sai 1 se o p97,5 passar do limite. Parâmetros por env (`NXT_API`, `NXT_USUARIO`, `NXT_SENHA`, `CONEXOES`, `DURACAO`). Opcional: não entra no CI.

- [ ] Step 1: rodar contra a api local (3171) com 10 conexões / 10 s; registrar números no relatório.
- [ ] Step 2: Commit `test(tools): roteiro de carga simultânea com autocannon (E-04)`

### Task 9: Pacote de produção (D-06, D-12, R-01, R-05)

**Files:**
- Create: `tools/montar-pacote.mjs`
- Test: `tools/test/montar-pacote.test.mjs`
- Modify: `packages/database/package.json` (`prisma` de `devDependencies` para `dependencies`: o instalador roda `prisma migrate deploy` na máquina do cliente), `package-lock.json`

**Interfaces:**
- `export const LAYOUT = ['apps/api', 'apps/web', 'packages', 'deploy', 'tools', 'node_modules', 'package.json', 'package-lock.json']` (o mesmo de `deploy/windows/install-nxt.ps1:146`)
- `export function deveCopiar(caminhoRelativo): boolean` — fora: `node_modules` dos fontes (vem do `npm ci` limpo), `.env*` (menos `.env.example`), `.next/cache`, `.turbo`, `uploads`, `*.test.*`, `src/` do web (o Next roda do `.next`), `scratchpad`
- `export function sha256DoArquivo(caminho): Promise<string>`; `export function linhaSha256(hash, nome)` → `"<hash>  <nome>\n"` (formato do `sha256sum`)
- CLI: `node tools/montar-pacote.mjs [--sem-build] [--saida pacote]`:
  1. falha se a árvore tiver mudança não commitada (pacote tem de corresponder a um commit), exceto com `--permitir-sujo`;
  2. `npm ci` + `prisma generate` + `npm run build` (build limpo; `--sem-build` reaproveita o do CI);
  3. copia o layout para `pacote/nxt-<versao>-<plataforma>/` com `deveCopiar`;
  4. dentro da cópia: `npm ci --omit=dev --ignore-scripts`; depois `prisma generate` com o CLI da própria cópia e o download dos engines (`@prisma/engines` postinstall), que o `--ignore-scripts` pulou;
  5. confere: sem `node_modules/vitest`, `eslint`, `@nestjs/cli`, `turbo`; com `node_modules/.prisma/client` e o `schema-engine`;
  6. grava `VERSAO.txt` (versão, commit, data, plataforma, Node) e zipa (`tar -a` no Windows, `zip -r` no Linux);
  7. grava `<zip>.sha256` ao lado.
- O pacote é por plataforma (engines do Prisma e binários nativos): o CI monta em `windows-latest` (o instalador principal) e em `ubuntu-latest`.

- [ ] Step 1: testes de `deveCopiar` (casos acima) e de `sha256DoArquivo`/`linhaSha256` com arquivo temporário de conteúdo conhecido (`abc` → `ba7816bf…`).
- [ ] Step 2: FAIL → implementar → PASS; `npm run audit:gate` continua verde com o `prisma` em `dependencies`; montar o pacote localmente e conferir o passo 5.
- [ ] Step 3: Commit `build: pacote .zip de produção montado por script, com SHA-256 (D-06, D-12, R-01, R-05)`

### Task 10: Ponta a ponta com navegador (T-06, T-11, T-12)

**Files:**
- Create: `e2e/playwright.config.ts`, `e2e/ambiente.ts`, `e2e/login.spec.ts`, `e2e/contrato.spec.ts`, `e2e/parceiro.spec.ts`, `e2e/tarefa.spec.ts`, `e2e/importar-exportar.spec.ts`, `e2e/acessibilidade.spec.ts`, `e2e/README.md`
- Modify: `package.json` (devDependencies `@playwright/test`, `@axe-core/playwright`; script `"e2e": "playwright test -c e2e"`)

- `ambiente.ts` lê `NXT_E2E_URL` (padrão `http://localhost:3000`), `NXT_E2E_USUARIO`, `NXT_E2E_SENHA` — sem padrão para a senha: faltou, o teste aborta com a explicação.
- Login uma vez (`globalSetup` → `storageState`), specs reaproveitam a sessão; o spec de login testa a senha errada e a certa.
- Cada spec cria com a marca `E2E-<timestamp>` e não depende de dado de outro spec. A tarefa usa um workflow criado pelo próprio spec via BFF (desenho mínimo de uma atividade).
- Acessibilidade: `AxeBuilder` com tags `wcag2a`, `wcag2aa` em login, painel, contratos, parceiros, tarefas e importação; reprova violação `critical`/`serious`, lista as demais.

- [ ] Step 1: escrever os specs; rodar contra api 3171 / web 3170 no `nxt_ad_e7`; ajustar seletores pelo que a tela oferece.
- [ ] Step 2: Commit `test(e2e): Playwright com login, contrato, parceiro, tarefa, importação e axe (T-06, T-11, T-12)`

### Task 11: CI, Dependabot e modelo de PR (B-07, Q-04, S-40, R-07, R-08, T-08, T-10, T-11, D-06)

**Files:**
- Modify: `.github/workflows/ci.yml`
- Create: `.github/dependabot.yml`, `.github/pull_request_template.md`, `.gitleaks.toml`
- Modify: `package.json` (devDependency `@vitest/coverage-v8`), `apps/api/vitest.config.ts`, `apps/web/vitest.config.ts` (bloco `coverage` com `reporter: ['text-summary']`, sem limite)

Jobs:
- `build-test-audit` (mesmo nome): `node-version-file: .nvmrc`; + `check:versao`, `test:tools`, `check-bundle-web` depois do build; cobertura `continue-on-error: true` no resumo do job (T-10).
- `segredos`: `actions/checkout` com `fetch-depth: 0` + gitleaks (binário fixado por versão e conferido por SHA-256, sem a action paga) `gitleaks git --redact --config .gitleaks.toml` (S-40, R-07).
- `banco` (todo PR): `services: mssql` (`mcr.microsoft.com/mssql/server:2022-latest`, healthcheck com `sqlcmd`); cria `nxt_ci` com `sqlcmd`; `migrate deploy` → `migrate deploy` de novo (a saída tem de dizer "No pending migrations") → `migrate diff --from-migrations --to-schema-datamodel --shadow-database-url … --exit-code` (Q-04) → seed com senha gerada no job → `seed-demo` (e `--limpar`) → sobe a api → `smoke-ativar-tipo`, `smoke-import`, `smoke-auditoria-custom`, `smoke-reset-senha`, `smoke-rollback` (B-07).
- `pacote` (matriz windows/ubuntu, depende de `build-test-audit`): `node tools/montar-pacote.mjs`; `actions/upload-artifact` do .zip e do .sha256 (D-06).
- `e2e` (só `push` em master e `workflow_dispatch`): mssql + api + web em produção (`next start`), `npx playwright install --with-deps chromium`, `npm run e2e`; relatório como artefato (T-06, T-11, T-12).
- `dependabot.yml`: `npm` (raiz) e `github-actions`, semanal, agrupando minor/patch (R-08).
- PR template: o quê/por quê, itens, como testar, checklist com "correção vem com teste que reproduz o defeito" e "quem revisou mudanças de segurança" (T-08).

- [ ] Step 1: `node --test tools/test/ci.test.mjs` — lê o `ci.yml` e confere: job `build-test-audit` existe; `banco` roda `migrate deploy` 2× e `migrate diff --exit-code`; `segredos` com `fetch-depth: 0`; `e2e` só com `push`/`workflow_dispatch`; `node-version-file: .nvmrc` em todos os `setup-node`. FAIL → editar → PASS.
- [ ] Step 2: rodar localmente o que o job `banco` faz (banco `nxt_ad_e7_ci` novo, deploy 2×, diff) e o gitleaks, se instalável.
- [ ] Step 3: Commit `ci: banco do zero com migrações 2x, migrate diff, gitleaks, pacote, e2e e dependabot (B-07, Q-04, S-40, R-07, R-08, T-08, T-10)`
