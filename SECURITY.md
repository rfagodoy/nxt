# Segurança do Nxt

Resumo da postura de segurança e **checklist obrigatório antes de produção**.

## O que já está implementado (no código)

- **Autenticação própria**: access token JWT curto (15 min) + refresh opaco (7 dias) com rotação e **detecção de reuso**; senha em `scrypt` + `timingSafeEqual`; lockout de conta (5 falhas) + throttle por IP no login; auditoria de login e de ações (autor vindo do token, não forjável).
- **Segundo fator (TOTP, RFC 6238)**: obrigatório para administrador, opcional para os demais (S-08). Senha certa de quem tem o aplicativo não abre sessão: devolve um desafio de 5 minutos e uso único (só o hash no banco, cookie `httpOnly` no BFF), trocado pelos tokens junto com o código. Código errado conta como falha de login (mesmo bloqueio); o mesmo código não vale duas vezes (último passo aceito gravado). Segredo cifrado com AES-256-GCM (`MAIL_ENCRYPTION_KEY`); 10 códigos de recuperação de uso único, só com hash `scrypt`. Admin sem segundo fator só consegue cadastrá-lo (403 `SEGUNDO_FATOR_OBRIGATORIO` no resto, imposto no servidor). O administrador redefine o de outra pessoa com trilha em `user_audit_logs`. `AUTH_MFA_ADMIN_OBRIGATORIO=false` só fora de produção (a API recusa subir assim em produção).
- **BFF**: o browser fala só com `/bff/*` (mesma origem); o access token vive só em cookie `httpOnly` e é anexado no servidor — **fora do alcance do JavaScript**. Refresh com **single-flight**. Mutações exigem **`Origin` same-origin** (CSRF).
- **Isolamento multi-tenant**: toda consulta é escopada por `organizationId` do token; RBAC (`@Roles('admin')`) nas operações administrativas; DTOs com whitelist (`forbidNonWhitelisted`).
- **Headers**: `helmet` na API; CSP + `X-Frame-Options: DENY` + `Referrer-Policy` + `Permissions-Policy` no web; `connect-src 'self'`.
- **Arquivos**: upload sanitiza nome + limite 25 MB; download bloqueia path traversal, valida a org dona da key e serve só `Content-Type` de allow-list segura (anti-XSS armazenado).
- **Rate-limit global** (`@nestjs/throttler`) como rede de segurança.
- **CI**: `.github/workflows/ci.yml` roda build + testes + portão de auditoria (`npm run audit:gate`). **Falha em qualquer HIGH/CRITICAL de runtime** que não esteja nomeado em `security/audit-allowlist.json` com justificativa e data de revisão — advisory novo reprova, conhecido passa e aparece no relatório. Devdeps ficam de fora do bloqueio (CVE de ferramenta de build não chega ao cliente) e saem no passo informativo.

## ✅ Checklist PRÉ-PRODUÇÃO (itens de deploy — obrigatórios)

### Segredos
- [ ] `AUTH_JWT_SECRET` **único por ambiente**, aleatório 64+ chars (`openssl rand -base64 48`). Nunca reutilizar entre ambientes; nunca commitar.
- [x] Senha do banco: usuário **least-privilege** (NÃO usar `sa`) — script pronto e verificado em `deploy/sql/criar-usuario-aplicacao.sql`. **Falta aplicar** nos ambientes: a criação do usuário é do DBA do cliente.
- [ ] Chaves de storage (R2/S3) e demais segredos via **cofre/variáveis de ambiente** do orquestrador — nunca no repositório nem em imagem.

### Transporte
- [ ] **TLS/HTTPS** terminado no reverse proxy; redirect http→https. (O `Strict-Transport-Security` só tem efeito sob HTTPS.)
- [ ] `secure: true` nos cookies (já ligado quando `NODE_ENV=production`).

### Dados
- [x] **Backup** automatizado do banco + teste de restauração — `deploy/backup/` (backup + `test-restore`, exercitado de verdade). O instalador **agenda** as duas rotinas, e `-CopiaPara`/`COPIA_PARA` leva a cópia para um segundo destino, com conferência de tamanho. **Falta** apontar esse destino para fora do prédio (fita/nuvem) e **cifrar o `.bak`**, que é decisão de infraestrutura do cliente.
- [ ] **Encryption at rest** do banco e do storage de anexos.
- [ ] Retenção/limpeza de PII (LGPD): política para dados de parceiros e logs de auditoria.

### Escala (só se multi-nó)
- [ ] Throttle por IP e o global migram para **storage compartilhado (Redis)** — o atual é in-memory (ok para VM única).

### Operação
- [ ] **Monitoramento/alerta** sobre anomalias de auth: usar `LoginEvent` (falhas, lockouts) e hits de throttle.
- [ ] Rodar o CI (dependency scanning) em todo push/PR; revisar `npm audit` periodicamente.
- [ ] **Pentest formal** antes do GA — a auditoria interna cobriu as classes principais, mas não substitui teste independente.

## Vulnerabilidades de dependência (aceitas conscientemente)
A lista viva, com justificativa e prazo de revisão por item, está em
**`security/audit-allowlist.json`** — é ela que o portão do CI consulta.

**Revisão de 2026-07-27: produção está sem NENHUM advisory `high`.** A lista caiu de 9
itens para 1 (`uuid`, moderate, que não bloqueia o portão).

O que mudou: a cadeia toda vinha de versões antigas que o `exceljs` fixa. Forçar por
`overrides` o `archiver` 8 e o `unzipper` 0.12 — que ele consome — eliminou de uma vez
`archiver`, `archiver-utils`, `zip-stream`, `readdir-glob`, `glob`, `rimraf`,
`minimatch` e `brace-expansion`. Escrita e releitura de `.xlsx` foram verificadas
(valores, números e formatação preservados).

Fica a lição para a próxima revisão: os itens estavam marcados como "sem correção
possível", e a correção existia — só não vinha do mantenedor do `exceljs` (parado na
4.4.0 desde dezembro/2024), e sim de atualizar o que **ele consome**.

⚠️ **NUNCA rodar `npm audit fix --force`** neste repositório: ele propõe downgrade
destrutivo (`next`→9, `exceljs`→3).

⚠️ `overrides` do npm só entram numa árvore realmente nova — é preciso apagar
`node_modules` **e** `package-lock.json` juntos. Com um dos dois no lugar, o npm
reaproveita a resolução antiga **em silêncio**, sem erro nem aviso.

## Riscos residuais (aceitos ou em aberto)

O que o Nxt **não** resolve hoje, sabendo disso. Cada linha diz o risco, o que o reduz e quem aceitou conviver com ele. Linha sem "Quem aceitou" é risco **em aberto**: um item obrigatório pendente impede a publicação em produção até alguém responsável aceitar ou até ser corrigido (`CHECKLIST-DE-QUALIDADE`, "Antes de produção").

Itens com código vêm de `docs/ANALISE-DE-ADERENCIA.md`. Registrados em 29/11/2026; a lista é revista a cada versão MAJOR e sempre que um item mudar.

| # | Risco | Mitigação hoje | Prioridade | Quem aceitou | Data |
|---|---|---|---|---|---|
| 1 | **S-08 (parte) — Segundo fator opcional para quem não é administrador.** Senha vazada de um usuário comum sem o aplicativo dá acesso à conta dele (não às funções de administrador, que exigem o segundo fator desde a 3.0.0) | Segundo fator disponível para todos em Segurança da conta; bloqueio por conta e por IP no login; registro de toda entrada em `login_events`; sessão derrubada ao trocar senha ou papel. Decisão do PO (29/11/2026): obrigatório só para admin | Baixo | PO | 29/11/2026 |
| 2 | **S-44b — Teste de invasão por terceiro ainda não feito** | Análise de aderência interna (29/11/2026) e varredura ZAP autenticada interna antes da versão; decisão do PO: pentest de terceiro **antes do GA** | Alto | | |
| 3 | **Dependências com vulnerabilidade moderada** (`npm audit --omit=dev`, 29/11/2026): `next`, `exceljs`, `archiver`, `minimatch`, `readdir-glob`. Nenhuma alta ou crítica | Portão do CI reprova alta/crítica (`npm run audit:gate`); `exceljs` só gera planilha de exportação a partir de dados do próprio sistema; `archiver`/`minimatch`/`readdir-glob` vêm do `exceljs`; `next` acompanha as versões de correção. A revisão de 27/07/2026 (abaixo) dava `archiver` e `minimatch` como eliminados: voltaram como moderados em advisories novos | Médio | | |
| 4 | **L-15 — Sem métricas nem alerta automático** de indisponibilidade ou de ataque ao login | `GET /api/health` aberto para monitoramento externo do cliente; serviços com teto de 5 reinícios (parado aparece, em laço não); `login_events` consultável; procedimento em `docs/incidentes.md` | Baixo | | |
| 5 | **E-01 (parte) — Lista de contratos com busca ou filtro deriva todas as linhas em memória.** Com muitos milhares de contratos, a busca fica lenta | Lista ao abrir, indicadores e ordenação por coluna gravada leem só o necessário do banco; página no máximo 1.000 linhas; colunas derivadas (valor e término vigentes, partes) não existem no banco ([decisão 002](docs/decisoes/002-sql-server-json-em-texto.md)) | Baixo | | |
| 6 | **Lista de processos traz as 1.000 instâncias mais recentes** (E-01). Instâncias mais antigas não aparecem na tela de Processos | A instância continua acessível pelo contrato e pela caixa de tarefas; o painel conta todas | Baixo | | |
| 7 | **E-06 — Relatórios gerados na hora**, no mesmo pedido. Relatório grande ocupa a API enquanto roda | Volume atual pequeno; limite global de requisições; tempo limite do nginx | Baixo | | |
| 8 | **F-09 (parte) — Verde da marca no tema Nxt-Claro com texto branco tem contraste 3,48:1**, abaixo do AA para texto normal (4,5:1) | Passa para texto grande e componentes (3:1); os outros 7 temas passam no AA; o teste `contraste.test.ts` trava a exceção em ≥ 3:1. Trocar o tom é decisão de identidade visual | Baixo | | |
| 9 | **F-09 (parte) — Cores fixas do Tailwind** usadas direto nas telas (ex.: `text-red-500`, `text-amber-700`), fora dos tokens do tema, não são conferidas pelo teste de contraste | Os tokens de texto e fundo de todos os temas são conferidos; as cores fixas aparecem em avisos com ícone e texto, não só cor | Baixo | | |
| 10 | **F-07 — Estados de carregamento e de lista vazia sem padrão único** (`empty-state.tsx` em poucas telas) | Listas mostram "Nenhum resultado" ou o indicador de carregamento próprio de cada tela | Baixo | | |
| 11 | **A-01 — `apps/web/src/lib` sem pastas por assunto** (cerca de 50 arquivos). Não é falha de segurança; aumenta o risco de regra duplicada ou esquecida | Convenção escrita (`docs/convencoes.md`): regra compartilhada vai para os `*-core`; reorganização gradual | Médio | | |
| 13 | **P-03 (parte) — CPF da parte dentro do contrato e campos personalizados das Telas não são mascarados** para quem não tem "ver dados pessoais" | Máscara no servidor em todas as saídas de parceiros; o contrato mostra a parte para quem já trabalha no contrato | Médio | PO (quiz de 29/11/2026) | 2026-11-29 |
| 14 | **T-12 (parte) — Acessibilidade conhecida**: contraste de cores fixas do Tailwind fora dos tokens, rótulo de alguns campos e selects, link sem texto. O axe do CI aceita esses tipos | Botões de ícone com nome, foco no primeiro erro, contraste dos tokens testado | Baixo | | |
| 15 | **S-38 — CSP de estilo com `'unsafe-inline'`** (ZAP de 29/11/2026, médio). O Next e as bibliotecas de interface usam atributo `style`, que não aceita nonce | `script-src` sem `unsafe-inline` (nonce + `strict-dynamic`): script injetado não roda; conteúdo do usuário entra só como texto | Médio | | |
| 16 | **COEP ausente** (ZAP de 29/11/2026, baixo). `require-corp` bloquearia as fontes do Google na pré-visualização de documentos | COOP e CORP `same-origin` já isolam a página de outras origens | Baixo | | |

Relatórios de avaliação de segurança, com a situação de cada achado: [docs/seguranca/](docs/seguranca/README.md). Resposta a incidentes: [docs/incidentes.md](docs/incidentes.md).
