# Nxt

Sistema web de **gestão de contratos**: cadastro de contratos e parceiros, vigência, valores, aditivos, reajustes, pagamentos e recebimentos, avisos de vencimento e **workflows de aprovação** desenhados pela própria empresa. Usado pelas equipes de contratos, jurídico e financeiro de cada organização cliente, instalado no servidor do cliente (Windows ou Linux).

Versão e histórico: [CHANGELOG.md](CHANGELOG.md) · como as versões são numeradas: [docs/versionamento.md](docs/versionamento.md).

## Stack

| Camada | Tecnologia |
|---|---|
| Linguagem | TypeScript (estrito) em todo o projeto |
| Tela | Next.js 15 (App Router) + React 19, Tailwind, Radix |
| Servidor do web | Route handlers do Next como **BFF**: o navegador fala só com ele, e o token fica em cookie `httpOnly` ([decisão 001](docs/decisoes/001-bff-token-so-no-cookie.md)) |
| API | NestJS 11 |
| Banco | SQL Server, via Prisma 6 ([decisão 002](docs/decisoes/002-sql-server-json-em-texto.md)) |
| Regras compartilhadas | `packages/*-core`, usados pela tela e pela API |
| Testes | Vitest; smokes de fluxo em `tools/smoke/`; E2E com Playwright |
| Monorepo | npm workspaces + Turborepo |

## Estrutura

```
apps/
  api/                 NestJS — um módulo por assunto (contracts, partners, instances…)
  web/                 Next.js — telas (app/), componentes, BFF (app/bff, app/api/auth)
packages/
  contracts-core/      regras do contrato, CPF/CNPJ e numeração (puras)
  workflow-core/       motor de workflow (puro)
  screens-core/        Telas configuráveis: campos, travas, obrigatórios (puro)
  database/            schema.prisma, migrações e seed
  types/               tipos compartilhados
tools/                 scripts de desenvolvimento e CI (check-*, smoke/, seed-demo)
deploy/                instaladores Windows/Linux, serviços, nginx, backup
docs/                  documentação (ver abaixo)
security/              lista de vulnerabilidades aceitas (portão do CI)
```

Detalhes de pastas, nomes e idioma: [docs/convencoes.md](docs/convencoes.md).

## Como subir em desenvolvimento

Pré-requisitos: Node 20 ou mais novo, npm, e um SQL Server (local ou pelo Docker).

1. **Dependências**

   ```bash
   npm ci
   npm run db:generate --workspace @nxt/database
   ```

2. **Banco**: use um SQL Server local ou suba o do projeto:

   ```bash
   docker compose up -d      # SQL Server 2022 + criação do banco `nxt`
   ```

3. **Configuração**: copie os modelos e preencha. Os modelos listam todas as variáveis; nunca faça commit dos arquivos preenchidos.

   ```bash
   cp apps/api/.env.example apps/api/.env
   cp apps/web/.env.example apps/web/.env.local
   ```

   As essenciais: na API, `DATABASE_URL` (conexão com o banco), `AUTH_JWT_SECRET` (aleatório, 64+ caracteres), `PORT` e `WEB_URL`; no web, o endereço da API (`NXT_API_URL`). Para e-mail e anexos, veja os comentários do `.env.example`.

4. **Migrações e dados iniciais**

   ```bash
   npm run db:deploy                                                     # aplica as migrações
   node tools/smoke/run-with-env.mjs packages/database/prisma/seed.mjs   # organização e administrador
   node tools/smoke/run-with-env.mjs tools/seed-demo.mjs                 # opcional: parceiros e contratos de exemplo
   ```

   O seed mostra no terminal o e-mail do administrador e como entrar. `seed-demo` é só para desenvolvimento; `--limpar` remove o que ele criou.

5. **Rodar**

   ```bash
   npm run dev
   ```

   Web em `http://localhost:3000`, API em `http://localhost:3001` (com a documentação Swagger fora de produção).

Use um banco próprio para cada branch em paralelo e **nunca** o de homologação ou produção ([ambientes](docs/versionamento.md#ambientes)).

## Verificações

Antes de abrir um PR, tudo verde:

| O quê | Comando |
|---|---|
| Tipos | `npm run type-check` |
| Lint | `npm run lint` |
| Testes unitários (todos os pacotes) | `npm test` — ou `npx vitest run` dentro de um pacote |
| Build | `npm run build` |
| Scripts de implantação (BOM e fim de linha) | `node tools/check-deploy-scripts.mjs` |
| Vulnerabilidades de dependência | `npm run audit:gate` (reprova alta e crítica fora de `security/audit-allowlist.json`) |
| Smokes de fluxo (com API e banco no ar) | ver [tools/smoke/README.md](tools/smoke/README.md) |
| E2E (Playwright) | pasta `e2e/`, com as instruções dela |

O CI (`.github/workflows/ci.yml`) roda as mesmas verificações em todo PR.

## Instalação no cliente

Instalador idempotente para Windows e Linux, serviços, nginx com TLS e backup com teste de restauração: [deploy/README.md](deploy/README.md).

## Documentação

| Documento | O que tem |
|---|---|
| [SECURITY.md](SECURITY.md) | Postura de segurança, checklist antes de produção e riscos residuais |
| [docs/convencoes.md](docs/convencoes.md) | Pastas, nomes, idioma, padrão de aviso e acessibilidade |
| [docs/versionamento.md](docs/versionamento.md) | SemVer com codinomes, ambientes e passo a passo de uma versão |
| [docs/versoes/](docs/versoes/MODELO.md) | Nota técnica de cada versão (modelo em `MODELO.md`) |
| [docs/decisoes/](docs/decisoes/README.md) | Decisões de arquitetura e o porquê delas |
| [docs/incidentes.md](docs/incidentes.md) | O que fazer quando algo dá errado em produção |
| [docs/seguranca/](docs/seguranca/README.md) | Relatórios de avaliação de segurança e a situação de cada achado |
| [docs/ANALISE-DE-ADERENCIA.md](docs/ANALISE-DE-ADERENCIA.md) | Análise do sistema contra o padrão de desenvolvimento |
| `docs/superpowers/` | Specs e planos de implementação das funcionalidades |
| [CLAUDE.md](CLAUDE.md) | Regras para quem desenvolve com o Claude Code |
