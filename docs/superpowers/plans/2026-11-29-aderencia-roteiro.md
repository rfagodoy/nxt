# Aderência ao padrão — roteiro das 8 etapas

**Spec:** [docs/ANALISE-DE-ADERENCIA.md](../../ANALISE-DE-ADERENCIA.md) (tabelas por item, plano em etapas e **Decisões do PO** no fim).

O PO pediu as 8 etapas juntas (29/11/2026). Cada etapa é um subsistema próprio: tem plano detalhado próprio, branch própria e um PR com um commit por tarefa. O plano de cada etapa é escrito quando ela começa, sobre o código que a etapa anterior deixou — escrever os 8 agora geraria planos que mentem sobre o código.

## Ordem e dependências

| # | Etapa | Branch | Depende de | Plano |
|---|---|---|---|---|
| 1 | Críticos de segurança da aplicação + publicação só do web | `aderencia-1-criticos` | — | [2026-11-29-aderencia-etapa-1.md](2026-11-29-aderencia-etapa-1.md) |
| 2 | Sessão (`sessionVersion`), senha gerada + troca obrigatória, declaração obrigatória de permissão, suíte IDOR | `aderencia-2-sessao-permissao` | 1 (IP confiável, rotas de auth) | a escrever |
| 3 | Instalação: conta de serviço, ACL, backup antes de migrar, volta, login de backup, checksum do WinSW | `aderencia-3-instalacao` | 1 (nginx/serviços já mexidos) | a escrever |
| 4 | Dados: exclusão lógica + trilha imutável, transações, trilha de usuários, Decimal(18,2), FKs/índices/unique, pool e timeouts | `aderencia-4-dados` | 2 (users.service mexido) | a escrever |
| 5 | Erros com referência, mensagens pt-BR, CSP com nonce, BFF recusa anônimo antes do corpo, tipo de anexo por bytes, SMTP | `aderencia-5-erros-csp` | 1 | a escrever |
| 6 | LGPD: inventário, permissão "ver dados pessoais" com máscara, mecanismo de retenção, backup cifrado, aviso de privacidade | `aderencia-6-lgpd` | 2 (modelo de permissão), 4 (exclusão lógica) | a escrever |
| 7 | CI: gitleaks, SQL Server no CI, `migrate diff`, pacote .zip + SHA-256, Playwright em master, Prettier (PR isolado), Dependabot, varredura do bundle | `aderencia-7-ci-pacote` | 3 (instalador consome o .zip) | a escrever |
| 8 | Docs e acabamento: README, `docs/versoes/`, incidentes, convenções, decisões, validação de documento no core, paginação, foco/acessibilidade, ZAP | `aderencia-8-docs-acabamento` | todas | a escrever |

O PR do Prettier (etapa 7) entra **sozinho**, sem outra mudança, e só depois de as etapas 1–6 terem sido mescladas, para não gerar conflito em todos os PRs abertos.

## Regras para todas as etapas

- Código novo em português, exceto o que o framework impõe (decorators do Nest, `GET`/`POST` do Next, nomes de models existentes).
- Cada tarefa traz teste; nenhum teste existente pode ser apagado para "passar".
- Cada PR atualiza `CHANGELOG.md` em `## [Não lançado]`, no tom de quem usa o sistema. Nenhuma tag ou release sem confirmação do PO (`docs/versionamento.md`).
- Ao fim de cada etapa, a linha correspondente em `docs/ANALISE-DE-ADERENCIA.md` muda de status, com o PR como evidência.

## Execução paralela (decisão do PO de 29/11/2026: as 8 etapas de uma vez, um PR único)

> Substitui o que está acima onde houver conflito: as etapas rodam **ao mesmo tempo**, e só a integração mexe em `CHANGELOG.md` e em `docs/ANALISE-DE-ADERENCIA.md`.

Cada etapa roda num worktree próprio, numa branch `aderencia-eN` criada a partir de `aderencia-padrao`. A integração junta as 8 em `aderencia-padrao`, resolve os conflitos, roda tudo e abre **um PR único** para o master. Só a integração mexe em `CHANGELOG.md`, `docs/ANALISE-DE-ADERENCIA.md`, nos números de versão e no Prettier geral.

### Regras para cada etapa

1. Leia: este roteiro, `docs/ANALISE-DE-ADERENCIA.md` (itens, decisões do PO e definições da segunda rodada) e o padrão de referência em texto: `C:\Users\RAFAEL~1.GOD\AppData\Local\Temp\claude\1c9b79f78119c546\93400129-590c-44f4-9437-49412ca2951a\scratchpad\PADRAO-DE-DESENVOLVIMENTO.txt` e `CHECKLIST-DE-QUALIDADE.txt` (mesma pasta).
2. **Primeiro escreva o plano** da sua etapa em `docs/superpowers/plans/2026-11-29-aderencia-etapa-N.md`, no formato do plano da Etapa 1 (tarefas com arquivos, interfaces, teste antes do código). A Etapa 1 já tem plano: siga-o, com o ajuste de dono abaixo.
3. TDD: teste que falha → código → teste passa → commit. Um commit por tarefa, mensagem em português no formato `tipo(escopo): o quê (códigos dos itens)`, terminando com a linha `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
4. Mexa **só nos arquivos da sua etapa** (tabela de donos). Precisou de algo no arquivo de outra etapa? Faça a menor mudança possível, num commit separado com `[toca EN]` no título, e relate.
5. Migrações: pasta própria `packages/database/prisma/migrations/202611300N00SS_<nome>` (N = número da etapa, SS = sequência 00, 01…; ex.: E2 → `20261130020000_versao_de_sessao`), em transação, como as existentes. No `schema.prisma`, edite só os models/campos da sua etapa.
6. Banco: **nunca** use o banco do `DATABASE_URL` original. Copie `apps/api/.env` e `apps/web/.env.local` do repositório principal (`C:\sistemas\nxt-contratos`) para o worktree e troque **só o nome do banco** para `nxt_ad_eN`. Crie-o vazio, aplique `npm run db:deploy`, rode o seed e o `tools/seed-demo.mjs`. Nunca imprima o conteúdo do `.env` em log, commit ou relatório.
7. Antes de cada commit: `npx vitest run` no pacote mexido. No fim da etapa: `npx tsc --noEmit` e `npm run lint` em api e web, `vitest` em todos os pacotes e `node tools/check-deploy-scripts.mjs` — tudo verde.
8. Não mexa em `CHANGELOG.md`, em números de versão nem em `docs/ANALISE-DE-ADERENCIA.md`; não rode o Prettier em arquivos que não criou; não faça push nem abra PR.
9. Termine com um relatório: branch, commits, itens fechados (código + status novo), itens que ficaram de fora e por quê, comandos rodados com resultado, notas para o CHANGELOG (no tom de quem usa) e o que o PO precisa testar na mão.

### Donos dos itens e dos arquivos

| Etapa | Itens | Arquivos principais (dono) |
|---|---|---|
| E1 Críticos | S-28, S-04, S-46, D-16 (só o `listen`), S-33, S-36 (nginx), S-29, S-34, S-45, S-23, S-02, S-03 | `apps/api/src/auth/request-context.ts`, `auth.service.ts` (só `login()`), `settings/*`, `role-assignments/*`, `apps/web/src/lib/{destino-interno,api-interna}.ts`, redirect de `lib/http.ts`, `apps/web/src/app/api/auth/*`, linhas de IP/URL do BFF, `sign-in`, `deploy/nginx/nxt.conf`, `main.ts` (`listen` e CORS), seção nginx do `deploy/README.md`, `tools/check-deploy-scripts.mjs`. **Ajuste ao plano:** os argumentos `-H 127.0.0.1` dos serviços do web e o `NXT_API_URL` nos instaladores passam para a **E3**; a E1 mantém no `check-deploy-scripts` a checagem que reprova `NEXT_PUBLIC_API_URL` em `deploy/**` |
| E2 Sessão e acesso | S-05, S-06, S-10 (seed), S-14, S-15, S-16, S-17, S-18, S-19, S-24, S-25b, S-25c, S-09, S-47, L-08, C-08 | `jwt.strategy.ts`, guards e decorators de auth (`@Autenticado`, `RolesGuard` global que nega sem declaração), declaração em **todos** os controllers, `auth.service.ts` (fora do `login()`), `users/*`, model `User` (`mustChangePassword`, `sessionVersion`; teto absoluto da sessão no refresh), `packages/database/prisma/seed.mjs`, `tools/smoke/provar-seguranca.mjs`, tela de troca obrigatória no web. Usuários existentes: **todos** com troca obrigatória (migração). O seed gera a senha do admin quando `ADMIN_PASSWORD` falta e a imprime uma vez. S-47: e-mail em mais de uma organização recusa o login (resposta genérica) e a criação de usuário recusa e-mail já usado em outra organização |
| E3 Instalação | D-07, D-08, D-09, D-10 (roteiro), D-11, D-16 (serviços do web), B-08, B-14, B-15, B-18, B-19, P-10, R-04, L-02 | `deploy/windows/*`, `deploy/linux/*`, `deploy/backup/*`, `deploy/sql/*`, demais seções do `deploy/README.md`. O instalador aceita como origem a pasta do **pacote** que a E7 monta (mesmo layout de hoje, só dependências de produção); grava `NXT_API_URL=http://127.0.0.1:3001` no web.env e remove `NEXT_PUBLIC_API_URL`; serviços do web com `-H 127.0.0.1`; mostra a senha gerada do admin na 1ª instalação |
| E4 Dados | B-02, B-03, B-04, B-09, B-10, B-11, B-13, B-16, B-21, E-02, E-05, E-10, L-04, L-05, L-06, L-09, S-22 | `schema.prisma` (Contract, Partner, ProcessDefinition, trilhas, índices, FKs), migrações com trigger de imutabilidade, `prisma.service.ts`, `contracts.service.ts` e `partners.service.ts` (gravar, arquivar, restaurar, transações — **não** a listagem paginada), `processes.service.ts` (arquivar), `import/*` (lote + desfazer), telas de Arquivar / Mostrar arquivados / Restaurar / Desfazer importação, cálculo monetário em decimal |
| E5 Erros e CSP | S-26, S-32, S-35, S-21, S-30, S-39, S-39c, S-39d, S-40c, S-41, S-42, S-43, A-05/D-03/D-04 (schema de env), A-06, L-03, L-07, L-11, L-12, L-14, E-03, F-01, Q-03, T-01 (files) | filtro global de exceção (`APP_FILTER`), tabela e tela de erros do admin, `/health/ready`, `next.config.ts`, `middleware.ts` (nonce), `app/layout.tsx`, recusa de anônimo antes do corpo no BFF, `files/*`, `notifications/*` (SMTP), DTOs (mensagens pt-BR), `observability/*`, `apps/*/.env.example`, `motivoDoErro` em `lib/http.ts`, os 3 `catch {}` de rede |
| E6 LGPD | P-01, P-02 (mecanismo, prazos em branco), P-03, P-05, P-07 (registro), P-08, P-09, P-11 | `docs/lgpd/*`, campo `podeVerDadosPessoais` no `User` (existentes começam **sem**; admin sempre vê), máscara no servidor em parceiros (leitura, filtro, ordenação, histórico) e na exportação, chave na tela de usuários, rotina de retenção configurável, página de aviso de privacidade com link no login (sem tocar no `callbackUrl` da E1) |
| E7 CI e pacote | B-07, Q-04, S-40, S-40b, S-40e/A-03, R-01, R-03, R-05, R-07, R-08, R-09, D-06, D-12, A-05 (`check:versao`), A-09, A-10, Q-06, Q-07, T-04, T-05, T-06, T-08, T-10, T-11, T-12, E-04 | `.github/*` (CI com SQL Server e migrações duas vezes, `migrate diff`, gitleaks, Playwright em master, cobertura informativa, dependabot, modelo de PR), `.gitignore`, `.nvmrc`, `engines`, `tools/montar-pacote.*` (.zip + SHA-256), `tools/check-bundle-web.mjs`, `tools/check-versao.mjs`, configs de ESLint, `e2e/` (Playwright + axe), correção dos smokes que apagam por prefixo. **Não** roda o Prettier geral |
| E8 Docs e acabamento | C-01, C-02, C-05, C-06, C-07, C-09, A-04, A-07, A-08 (regra), A-11, D-01, E-01, F-02, F-04, F-06, F-09, S-44c, T-01 (organization) | `README.md`, `docs/convencoes.md`, `docs/decisoes/*`, `docs/incidentes.md`, `docs/versoes/` (modelo), `CLAUDE.md`, `SECURITY.md` (riscos residuais), `docs/versionamento.md` (homologação + nota técnica), validação de documento no `contracts-core`, paginação no servidor de contratos e instâncias (só as funções de listagem), foco no primeiro erro e `aria-label`/`aria-invalid` |

Fora do escopo agora (registrar no relatório final): S-08 segundo fator, A-01 reorganizar `web/src/lib`, E-06 relatórios em segundo plano, F-07, L-15 métricas — todos Médio ou Baixo.

A integração (sessão principal) faz: merge das 8 branches, conflitos, Prettier geral em commit isolado, versão 3.0.0 — Codd, `CHANGELOG.md`, `docs/versoes/3.0.0.md`, banco `nxt_aderencia` novo para o teste do PO, ZAP autenticado, push e o PR único.
