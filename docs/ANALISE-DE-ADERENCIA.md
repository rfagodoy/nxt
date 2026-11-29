# Análise de aderência ao padrão de desenvolvimento

| Campo | Valor |
|---|---|
| Sistema e versão | Nxt 2.3.0 (Boole), branch `master`, commit `226d0ce` |
| Data | 29/11/2026 |
| Padrão usado | `docs/padroes/PADRAO-DE-DESENVOLVIMENTO.docx` e `CHECKLIST-DE-QUALIDADE.docx` (extraídos do Gestão de Conexos 1.4.34) |
| Como foi feita | Leitura do código, sem alterar nada. Comandos executados: `tsc --noEmit` (api e web), `eslint`, `prettier --check`, `npm audit --omit=dev`, `vitest run` em todos os pacotes |
| Quem conferiu | Claude Code, a pedido do PO |

## Como ler

- **Status**: Conforme, Parcial, Ausente, N.A. (não se aplica) ou Não verificado.
- **Prioridade**: Crítico (corrigir antes de qualquer produção), Alto, Médio, Baixo.
- O padrão veio de um sistema com outra stack. Cada regra foi traduzida para o equivalente no Nxt (NestJS + Next.js com BFF + Prisma + SQL Server). Exemplo: "função de servidor declara permissão" virou "rota Nest com `@Roles`/`@Public`".
- `[O]` é item obrigatório do checklist; `[R]` é recomendado.
- Cada item tem um código (ex.: **S-04**) para o plano e o quiz se referirem a ele.

## Resultado das verificações automáticas

| Verificação | Resultado |
|---|---|
| Tipos (`tsc --noEmit`) | api e web sem erros |
| Lint (`eslint`) | 0 erros, 1 aviso (`perguntas-da-etapa.tsx:557`) |
| Formatação (`prettier --check apps/api/src`) | 178 de 203 arquivos fora do padrão |
| Testes unitários (`vitest run`) | 1.681 testes em 135 arquivos, todos passando, menos de 4 s por pacote |
| Vulnerabilidades (`npm audit --omit=dev`) | 0 crítica, 0 alta, 5 moderadas (next, exceljs, archiver, minimatch, readdir-glob) |

---

## Resumo executivo

> Os percentuais contam Conforme como 1 e Parcial como 0,5, sobre os itens verificáveis (sem N.A. e sem "Não verificado").

| Área | Itens | Conforme | Parcial | Ausente | N.A./Não verif. | Conformidade | Críticos | Altos |
|---|---|---|---|---|---|---|---|---|
| 1. Arquitetura e organização | 11 | 1 | 5 | 5 | 0 | **32%** | 0 | 4 |
| 2. Segurança | 65 | 17 | 29 | 18 | 1 | **49%** | 4 | 20 |
| 3. Banco de dados | 21 | 4 | 12 | 5 | 0 | **48%** | 2 | 8 |
| 4. Logs, auditoria e monitoramento | 15 | 2 | 8 | 5 | 0 | **40%** | 1 | 5 |
| 5. Qualidade de código | 8 | 3 | 3 | 2 | 0 | **56%** | 0 | 2 |
| 6. Testes | 12 | 1 | 6 | 4 | 1 | **36%** | 0 | 7 |
| 7. Dependências | 9 | 2 | 2 | 5 | 0 | **33%** | 0 | 4 |
| 8. Configuração e deploy | 16 | 3 | 7 | 3 | 3 | **50%** | 2 | 8 |
| 9. Front-end e experiência de uso | 9 | 2 | 6 | 0 | 1 | **62%** | 0 | 4 |
| 10. LGPD e privacidade | 11 | 2 | 2 | 6 | 1 | **30%** | 1 | 4 |
| 11. Desempenho | 10 | 1 | 4 | 5 | 0 | **30%** | 0 | 2 |
| 12. Documentação | 10 | 2 | 6 | 2 | 0 | **50%** | 0 | 3 |
| **Total** | **197** | 40 | 90 | 60 | 7 | **45%** | **10** | **71** |

### O que já está bom

O Nxt tem base sólida em vários pontos que o padrão considera difíceis:

- senha com scrypt e sal;
- refresh token opaco de 256 bits, guardado só como hash, com rotação e detecção de reuso;
- BFF que mantém o token fora do JavaScript;
- isolamento por organização vindo do token;
- `ValidationPipe` com lista branca;
- log estruturado com `requestId`;
- portão de vulnerabilidades no CI;
- backup com `CHECKSUM` + `VERIFYONLY` e teste de restauração mensal agendado;
- tipagem estrita sem erros e 1.681 testes passando.

### Os 10 maiores riscos

| # | Risco | Itens | Por que é grave |
|---|---|---|---|
| 1 | **Redirecionamento aberto e XSS no login** | S-28, S-26 | `?callbackUrl=javascript:...` roda script logo após o login, com a sessão do usuário. A CSP com `unsafe-inline` não impede |
| 2 | **IP do cliente forjável** | S-04 | O primeiro item do `X-Forwarded-For` é aceito sem conferir a origem. Isso anula o limite por IP no login e falseia a auditoria |
| 3 | **Nginx publica a API inteira em `/api/`** | S-46 | O login do navegador (`/api/auth/login`) cai no NestJS em vez do BFF: o login quebra ou os tokens vão para o JavaScript. Também contorna a defesa CSRF do BFF |
| 4 | **Serviço Windows como LocalSystem e pasta `C:\nxt` sem ACL própria** | D-07, D-08 | Um usuário local pode trocar o JS da API e ganhar privilégio de SYSTEM no servidor |
| 5 | **Trilha de auditoria apagada junto com o registro** | L-06, L-04 | O `onDelete: Cascade` apaga o histórico de contratos, parceiros e processos. A exclusão em si não é registrada |
| 6 | **Dinheiro em `Float`** | B-04 | `valorTotal` e `valorParcela` têm erro de arredondamento. Valores de pagamentos, aditivos e reajustes ficam em JSON livre |
| 7 | **Atualização migra o banco sem backup antes e sem volta** | B-08, D-09 | Uma migração com defeito em produção não tem caminho de volta garantido |
| 8 | **Dados pessoais de parceiros visíveis a qualquer usuário** | P-03, P-01, P-02 | CPF, RG e nascimento aparecem em tela, histórico e exportação para todos, sem inventário nem retenção definidos |
| 9 | **Sessão e permissão não são reconferidas** | S-14, S-15, S-16, S-17, S-18 | Um admin rebaixado ou um usuário inativado segue com acesso por até 15 min. Várias rotas de escrita (excluir contrato/parceiro, Responsáveis globais) não declaram permissão |
| 10 | **Sem troca obrigatória de senha e com senha padrão no seed** | S-05, S-06 | A senha criada ou redefinida pelo admin vale para sempre. Rodar o seed de novo reativa e promove o admin |

---

## 1. Arquitetura e organização

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| A-01 | [O] Pastas por domínio | Parcial | Conforme na api (`apps/api/src/contracts`, `partners`…). `apps/web/src/lib/` é plano, com cerca de 50 arquivos de vários assuntos | Médio | Agrupar `web/src/lib` por domínio |
| A-02 | [O] Código de servidor fora do navegador | Conforme | O web não depende de `@nxt/database` nem de prisma. Fala com a api pelo BFF | — | — |
| A-03 | [O] Verificação automática no build | Parcial | `import 'server-only'` em `apps/web/src/lib/http-server.ts:1` e `auth-cookies.ts`. Não há varredura de `.next/static` | Alto | `tools/check-bundle-web.mjs` no CI procurando prisma, SQL e nomes de segredo |
| A-04 | [O] Regra pura compartilhada por tela e servidor | Parcial | Os pacotes `*-core` são usados pelos dois lados. A validação de CPF/CNPJ está duplicada: `apps/web/src/lib/doc-validation.ts` e `apps/api/src/partners/doc-validation.ts`. Há também `web/src/lib/contract-numbering.ts` | Alto | Levar para `contracts-core`, com teste |
| A-05 | [O] Fonte única de versão e de variáveis de ambiente | Parcial | Os 7 `package.json` estão em 2.3.0, mas nada confere isso. O Swagger fixa `'1.0'` (`apps/api/src/main.ts:77`). `process.env` é lido em 16 arquivos | Alto | `check:versao` no CI; `apps/api/src/config/env.ts` com schema validado na subida |
| A-06 | [O] Módulo único para banco, permissão e erro | Parcial | `PrismaService` e `JwtAuthGuard` global existem. Não há `ExceptionFilter` global; P2002 é tratado caso a caso (`realtime/trava.service.ts:50`, `screens.service.ts:102`) | Alto | `APP_FILTER` global (ver S-41) |
| A-07 | [R] Convenções de nomes escritas | Ausente | O `CLAUDE.md` só trata de versões | Médio | Escrever as convenções |
| A-08 | [R] Um idioma só nos nomes | Ausente | Mistura de idiomas: `contracts.service.ts` ao lado de `trava.service.ts`; `gaveta-padrao.tsx`; campos `contatos`/`enderecos` em `Partner` | Baixo | Decisão do PO (quiz) |
| A-09 | [R] Lint proíbe import de servidor no web | Ausente | `apps/web/eslint.config.mjs` sem `no-restricted-imports` | Médio | Proibir `@nxt/database` e `@prisma/*` no web |
| A-10 | [R] Nenhum arquivo acima de 800 linhas | Ausente | São 8 arquivos. Os maiores: `contract-fields.tsx` (2660), `instances.service.ts` (2349), `process-flow.tsx` (1804), `canvas-bpmn.tsx` (1597) | Médio | `max-lines` e quebra gradual |
| A-11 | [R] Decisões de arquitetura registradas | Ausente | Não há `docs/adr`; só specs em `docs/superpowers/` | Baixo | `docs/decisoes/NNN-*.md` |

## 2. Segurança

### Autenticação

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| S-01 | [O] Senha com hash lento e sal | Conforme | `apps/api/src/auth/password.ts:15-19` (scrypt, sal de 16 B, `timingSafeEqual`) | — | — |
| S-02 | [O] Mesma resposta e mesmo tempo para usuário inexistente e senha errada | Parcial | `auth.service.ts:81-83`: usuário inexistente sai sem rodar o scrypt (responde mais rápido). `:87-92`: conta bloqueada devolve 423 com outra mensagem | Alto | Rodar o scrypt contra um hash descartável; responder 401 igual nos dois casos |
| S-03 | [O] Limite por conta (no banco) e por IP | Parcial | Por conta: `auth.service.ts:112-120`. Por IP: em memória (`ip-throttle.service.ts:11`) e burlável (S-04). E-mail inexistente não conta falha | Alto | Corrigir S-04; contar falha também por e-mail |
| S-04 | [O] IP do cabeçalho só vale vindo do proxy local | Ausente | `apps/api/src/auth/request-context.ts:13` usa o **primeiro** item do `X-Forwarded-For`. O nginx (`nxt.conf:61`) preserva o valor do cliente. O BFF repassa o cabeçalho do cliente (`app/api/auth/login/route.ts:18`, `bff/[...path]/route.ts:52`) | **Crítico** | Aceitar só se `remoteAddress` for local; usar o último item ou `X-Real-IP`; o BFF monta o cabeçalho com o IP real |
| S-05 | [O] Senha inicial ou definida pelo admin obriga troca, imposta pelo servidor | Ausente | Não há campo `mustChangePassword` (`schema.prisma:38-59`). `users.service.ts:57-68` e `:92-98` gravam a senha como definitiva | **Crítico** | Marca no usuário e no JWT; guard que responde 403 em tudo, menos na troca de senha, em `/auth/me` e no logout |
| S-06 | [O] Nenhuma senha padrão funciona após a instalação | Parcial | `packages/database/prisma/seed.mjs:22` tem a senha padrão. Ela só é recusada com `NODE_ENV=production` (`:42-55`). Rodar o seed de novo reativa e promove o admin | Alto | Gerar a senha na instalação (ver S-10); não reativar nem promover no seed |
| S-07 | [O] Login federado com PKCE, state e nonce | N.A. | Não há IdP. Sobrou a variável `OIDC_ORG_CLAIM` (`current-org.decorator.ts:4`) | Baixo | Remover a variável, que permite trocar a claim do tenant por configuração |
| S-08 | [R] Segundo fator, ao menos para admin | Feito (29/11/2026): TOTP obrigatório para admin, opcional para os demais | `apps/api/src/auth/segundo-fator/`, `tools/smoke/smoke-segundo-fator.mjs` | Médio | Quiz |
| S-09 | [R] Senha conferida contra lista de vazadas | Parcial | `password-policy.ts:5-18` tem só uma lista curta | Baixo | Lista maior embarcada |
| S-10 | [R] Senha inicial gerada na instalação, única por ambiente | Ausente | `seed.mjs:25` usa a do ambiente ou a padrão | Médio | Gerar, mostrar uma vez e exigir troca |

### Sessão

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| S-11 | [O] Identificador aleatório com 128 bits ou mais | Conforme | `token.util.ts:6` (256 bits, `randomBytes`) | — | — |
| S-12 | [O] Banco guarda só o hash | Conforme | `token.util.ts:10` (sha256), `RefreshToken.tokenHash` | — | — |
| S-13 | [O] Cookie HttpOnly, SameSite e Secure | Conforme | `apps/web/src/lib/auth-cookies.ts:18-25`. Secure depende de `NODE_ENV`, não do protocolo; não usa o prefixo `__Host-` | Baixo | Secure por `X-Forwarded-Proto`; prefixo `__Host-` |
| S-14 | [O] Sessão expira e é conferida no servidor a cada requisição | Parcial | O access token de 15 min é validado só pela assinatura (`jwt.strategy.ts:40`). Só o refresh consulta o banco | Alto | `sessionVersion` no usuário, conferida no `validate` (quiz) |
| S-15 | [O] Inativar ou trocar a senha encerra as sessões | Parcial | Os refresh são revogados (`users.service.ts:88, 98`), mas o access token segue válido por até 15 min | Alto | Mesma ação de S-14 |
| S-16 | [O] Mudança de perfil vale na requisição seguinte | Ausente | O papel vai no JWT (`auth.service.ts:326`) e o guard lê do token (`roles.guard.ts:22`). Trocar o papel não revoga nada (`users.service.ts:75-89`) | Alto | Revogar as sessões na troca de papel + S-14 |
| S-17 | [R] Expiração por inatividade e teto absoluto | Parcial | O refresh de 7 dias é renovado a cada rotação, sem teto absoluto | Médio | `sessionStartedAt` com teto (ex.: 12 h) |

### Autorização

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| S-18 | [O] Toda rota declara a permissão; as públicas declaram que são públicas | Parcial | O JWT guard é global (`app.module.ts:71-72`), mas o `RolesGuard` libera quando não há `@Roles` (`roles.guard.ts:19`). Não declaram nada: contracts, partners (inclusive o DELETE em `contracts.controller.ts:94-98` e `partners.controller.ts:85-89`), reports, dashboard, settings, role-assignments, cep, cnpj | Alto | Declaração obrigatória (quiz) |
| S-19 | [O] CI reprova rota sem declaração | Parcial | `auth/rbac-coverage.test.ts:36-41` cobre só 4 controllers, em lista fixa | Alto | Teste que varre os metadados de **todos** os controllers |
| S-20 | [O] Sessão exigida antes de ler a entrada | Conforme | O guard do Nest roda antes dos pipes; `@Public` está espalhado, sem lista central | Baixo | Lista central de públicas conferida por teste |
| S-21 | [O] Lista branca de campos por operação | Parcial | `ValidationPipe` com `whitelist` e `forbidNonWhitelisted` (`main.ts:59-65`). Corpos tipados como interface escapam: e-mail (`notifications.controller.ts:84`), calendário, import, duplicar tela | Médio | Trocar por DTOs de classe |
| S-22 | [O] Servidor valida com as regras do formulário | Parcial | Contratos e parceiros conferem a tela pelo `screens-core`. O import e os conectores chamam o service direto, sem essa conferência | Médio | Mover a conferência para o service |
| S-23 | [O] Ninguém concede o que não tem nem amplia o próprio perfil | Parcial | Só admin gerencia usuários. Mas em `PUT /role-assignments` qualquer usuário substitui os Responsáveis de qualquer entidade, inclusive a global, e pode se nomear responsável (`role-assignments.service.ts:32-60`) | Alto | Exigir admin no global; conferir `userId`/`papelId` da organização |
| S-24 | [O] Sempre há admin ativo | Parcial | `assertNotLastAdmin` (`users.service.ts:111-127`) roda fora de transação, então duas operações simultâneas passam | Médio | `$transaction` serializável |
| S-25 | [O] Operações sobre o próprio usuário usam o id da sessão | Conforme | `auth.controller.ts:65-68`, `settings.controller.ts:17-22` | — | — |
| S-25b | [O] Trocar o id no pedido não dá acesso a outro registro (testado) | Parcial | A organização vem do token (`@CurrentOrg`). Há conferência de dono em users, files e instances. Não há teste de IDOR entre organizações | Alto | Suíte com 2 organizações e 2 usuários |
| S-25c | [O] Prova por chamada direta ao servidor (6.4) | Ausente | `tools/smoke/*` testam funcionalidade, não recusas | Alto | `tools/smoke/provar-seguranca.mjs` |

### Entradas e saídas

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| S-26 | [O] CSP ativa sem script embutido | Ausente | `script-src 'self' 'unsafe-inline'`, sem nonce (`apps/web/next.config.ts:37`) | Alto | Nonce por requisição no `middleware.ts` (quiz) |
| S-27 | [O] Valor sempre vai ao banco como parâmetro | Conforme | Prisma ORM. Os 2 `$queryRawUnsafe` (`migrations-guard.ts:66`, `partners.service.ts:458`) usam constante ou parâmetro | Baixo | Lint contra `*Unsafe` novo |
| S-27b | [O] Nomes dinâmicos por lista de permitidos | Conforme | `JSON_FILTER` fixo e `SORT_FIELD` com valor padrão (`partners.service.ts:244-248, 311-316`) | — | — |
| S-27c | [O] Nenhum HTML montado com conteúdo do usuário | Conforme | O único `dangerouslySetInnerHTML` é constante (`app/layout.tsx:25`). Os e-mails usam `escapeHtml` | — | — |
| S-28 | [O] Redirecionamento só para caminho interno | Ausente | `callbackUrl` vai direto para `window.location.href` (`apps/web/src/app/(auth)/sign-in/[[...sign-in]]/page.tsx:11, 36`). Aceita `https://site-falso` e `javascript:` | **Crítico** | `destinoInterno()` com regex `^/(?![/\\])` + testes; aplicar também em `lib/http.ts:22` |
| S-29 | [O] Gravação de outra origem recusada (CSRF) | Parcial | O BFF exige `Origin` igual ao host (`bff/[...path]/route.ts:27-49`). As rotas `/api/auth/*` (login, logout, refresh, reset) não conferem | Médio | Mesma conferência nas rotas de auth |
| S-30 | [O] Conexão de saída configurável com destino restrito | Parcial | CEP e CNPJ usam host fixo. O SMTP aceita qualquer host e porta e **mantém a senha guardada** quando o host muda (`mail-settings.service.ts:144-158`). Um admin pode mandar a senha para um servidor dele ou varrer a rede interna | Alto | Apagar a senha ao mudar host, porta ou usuário; limitar as portas (quiz) |
| S-31 | [O] Exportação sem execução de fórmula | Conforme | `apps/web/src/lib/export-excel.ts:87-96`: o ExcelJS só cria fórmula a partir de `{formula}` | Baixo | Teste com `=HYPERLINK(...)` |

### Entrada do servidor

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| S-32 | [O] Cabeçalhos de segurança em toda resposta | Parcial | Web: CSP, XFO, nosniff, Referrer e Permissions (`next.config.ts:46-55`). API: helmet. Faltam COOP e CORP no web. O HSTS do nginx está comentado (`nxt.conf:51`) | Médio | Acrescentar COOP/CORP; ligar o HSTS após validar o certificado |
| S-33 | [O] Métodos HTTP não usados recusados | Ausente | Não há recusa de TRACE ou CONNECT no nginx nem na API | Médio | Filtro de métodos no nginx |
| S-34 | [O] CORS desligado ou com lista sem curinga | Parcial | `enableCors({ origin: WEB_URL })` (`main.ts:67-70`), sem curinga, mas desnecessário com o BFF | Baixo | Remover o `enableCors` |
| S-35 | [O] Limite de corpo menor para anônimo, com a sessão conferida antes de ler | Parcial | A API aceita 12 MB em `/api/import` antes da autenticação (`main.ts:33-35`). O BFF faz `req.arrayBuffer()` sem conferir sessão nem tamanho (`route.ts:64`) | Alto | O BFF responde 401 sem cookie antes de ler o corpo e limita pelo `content-length` |
| S-36 | [O] Versão não divulgada na rede | Parcial | `/health` e Swagger estão ok. Falta `server_tokens off` no nginx; `NEXT_PUBLIC_NXT_VERSAO` vai num chunk público | Médio | `server_tokens off;` |
| S-37 | [R] Limite de taxa geral | Conforme | `ThrottlerGuard` global (`app.module.ts:44`), em memória | Baixo | Redis se houver mais de um nó |
| S-38 | [R] CSP sem `unsafe-inline` em estilo | Ausente | `next.config.ts:36` | Baixo | Depois do script |

### Arquivos enviados

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| S-39 | [O] Tipo conferido pelo conteúdo | Ausente | O upload grava o `mimetype` declarado pelo cliente (`files.controller.ts:42-53`). O download mitiga com lista de tipos + `attachment` + `nosniff` | Alto | Conferir os bytes iniciais e recusar quando não bater (quiz) |
| S-39b | [O] Limite por arquivo e por requisição | Conforme | Multer de 25 MB (`files.controller.ts:14, 40`), nginx de 25 MB | — | — |
| S-39c | [O] Teto real na descompactação | Parcial | O `.xlsx` é aberto no navegador, sem teto de tamanho (`settings/importacao/page.tsx:113`) | Baixo | Limitar `file.size` antes do `load` |
| S-39d | [O] Imagens por lista de tipos, sem SVG | Parcial | O SVG é aceito, mas servido como download | Médio | Recusar SVG, HTML e XML no envio |
| S-39e | [O] Nome do arquivo nunca vira caminho | Conforme | Chave `org__uuid__nome` sanitizada; o download recusa `..`, `/` e `\` (`files.controller.ts:43-44, 84-91`) | — | — |
| S-39f | [R] Conteúdo real das imagens conferido | Ausente | Ver S-39 | Baixo | Mesma ação |

### Segredos e criptografia

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| S-40 | [O] Nenhum segredo no código nem no histórico (busca automática) | Parcial | `git grep` e `git log` não acharam segredo real nem `.env` commitado. Não há gitleaks no CI | Alto | gitleaks no CI, varrendo o histórico |
| S-40b | [O] Arquivo de segredos fora do Git | Parcial | O `.gitignore` cobre `.env` e `.env.local`, mas não `.env.production` (`.gitignore:20-22`) | Médio | `.env.*` + `!.env.example` |
| S-40c | [O] Segredo no banco cifrado com algoritmo autenticado | Conforme | AES-256-GCM (`notifications/secret-box.ts:22-44`). Ressalva: sem `MAIL_ENCRYPTION_KEY`, usa o segredo do JWT | Baixo | Exigir chave própria em produção |
| S-40d | [O] Configuração legível só por admin e pelo serviço | Conforme | Linux: `640 root:nxt`. Windows: `icacls` em `config\` | Baixo | — |
| S-40e | [O] Nada de segredo no bundle (verificação automática) | Parcial | `NEXT_PUBLIC_*` sem segredo, mas não há verificação | Médio | Ver A-03 |
| S-40f | [O] Aleatórios de fonte criptográfica | Conforme | `randomBytes`/`randomUUID`; `Math.random` só em ids de interface | — | — |
| S-40g | [R] Sem chave, recusa gravar o segredo | Conforme | `mail-settings.service.ts:148-149` | — | — |
| S-45 | Configurações da organização legíveis por qualquer usuário (fora do checklist) | Ausente | `GET /settings/:key` não restringe a leitura (`settings.controller.ts:49-57`): qualquer usuário lê `nxt:settings:smtp`. O `PUT` aceita chaves arbitrárias fora do prefixo | Alto | Lista branca de chaves legíveis/graváveis por papel; nunca devolver `passwordEnc` |

### Erros

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| S-41 | [O] Erro inesperado com frase genérica e código de referência | Parcial | Não há filtro global. O `x-request-id` existe (`request-log.middleware.ts:27`), mas o BFF não repassa e a tela não mostra | Alto | Filtro global `{message, referencia}`; o BFF repassa `x-request-id` |
| S-42 | [O] 4xx para o esperado, 500 para o inesperado | Parcial | P2002/P2025 viram 500 fora de 2 pontos | Médio | Mapear no filtro global |
| S-43 | [O] Nenhuma mensagem do banco ou pilha na tela | Parcial | O texto do Prisma vai para a tela no relatório de importação (`import.service.ts:223`); `e.message` cru em `instances.service.ts:592` e `notifications.controller.ts:88` | Médio | Frase genérica + referência |

### Avaliações

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| S-44 | [O] Varredura automática com login (DAST) | Ausente | O CI só roda o `audit:gate` | Alto | ZAP autenticado na versão candidata (quiz) |
| S-44b | [O] Teste de invasão feito, com achados altos e médios corrigidos | Ausente | O `SECURITY.md` registra o pentest como pendente | Alto | Quiz |
| S-44c | [O] Riscos residuais registrados, com quem aceitou | Parcial | Só para dependências (`security/audit-allowlist.json`) | Médio | Registro de riscos de aplicação |
| S-44d | [R] Pentest por terceiro | Ausente | — | Baixo | Quiz |

### Fora do checklist, mas crítico

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| S-46 | API publicada inteira pelo nginx, em conflito com as rotas de auth do Next | Ausente | `deploy/nginx/nxt.conf:67` manda todo `/api/` para a API, que usa `setGlobalPrefix('api')` (`main.ts:57`). As rotas Next `/api/auth/*` (login, refresh, logout, que gravam o cookie httpOnly) ficam inacessíveis atrás do nginx: o navegador cai no `@Controller('auth')` da API, que devolve os tokens em JSON. Não testado em ambiente com nginx | **Crítico** | Quiz: publicar só o web, ou mudar o prefixo |
| S-47 | Login por e-mail sem organização | Ausente | `findFirst({ where: { email } })` (`auth.service.ts:80`), mas o e-mail é único só por organização (`schema.prisma:57`) | Médio | Definir a regra: e-mail único global ou escolha da organização |

## 3. Banco de dados

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| B-01 | [O] PK em toda tabela | Conforme | Todos os 31 models têm `@id` | — | — |
| B-02 | [O] FK em todo vínculo ou motivo escrito | Parcial | `organizationId` sem FK nem motivo em Partner, Contract, Notification, AppSetting, Screen, GroupCompany e OrgUnit | Alto | FK ou motivo escrito |
| B-03 | [O] CHECK e unicidade no banco | Parcial | Nenhum `CHECK`. Faltam unique em `Contract.numero` e `Partner.documento` por organização, que o import procura com `findFirst` | Alto | Índice único filtrado; CHECK nos domínios fechados |
| B-04 | [O] Dinheiro em decimal fixo | Ausente | `valorTotal Float` e `valorParcela Float?` (`schema.prisma:455-456`); pagamentos, aditivos e reajustes em JSON (`:465-470`) | **Crítico** | Quiz |
| B-05 | [O] Migração numerada com tabela de controle | Conforme | 17 migrations + `_prisma_migrations`; a API recusa subir com pendência (`migrations-guard.ts:57`) | — | — |
| B-06 | [O] Migração em transação e idempotente | Parcial | Todas com `BEGIN TRAN`/`ROLLBACK`; sem `IF NOT EXISTS`, só o controle do Prisma evita reaplicar | Médio | Aceitar o controle do Prisma como equivalente (registrar) |
| B-07 | [O] CI sobe o banco do zero e aplica as migrations duas vezes | Ausente | `ci.yml` sem `services:` mssql nem `migrate deploy` | Alto | Job com container mssql + `migrate diff` |
| B-08 | [O] Backup antes de migrar, parando se falhar | Ausente | `install-nxt.ps1:193` e `install-nxt.sh:160` migram direto | **Crítico** | Backup obrigatório antes do `migrate deploy` |
| B-09 | [O] Limite de conexões e tempo máximo de consulta | Ausente | `prisma.service.ts:109` sem opções; `$transaction` sem timeout | Alto | `connection_limit`/`pool_timeout`; timeout nas transações |
| B-10 | [O] Operações conjuntas em transação | Parcial | Ok no motor de workflow. Contrato e parceiro + auditoria e o import ficam fora de transação (`contracts.service.ts:296-305, 483-512`) | Alto | `$transaction` |
| B-11 | [O] Conexão cifrada com certificado validado | Parcial | O modelo de produção tem `encrypt=true`. O `.env.example` usa `trustServerCertificate=true`; o backup usa `sqlcmd -C` | Médio | Recusar `trust=true` em produção |
| B-12 | [O] Login próprio sem admin do servidor | Conforme | `deploy/sql/criar-usuario-aplicacao.sql:71-79` | — | — |
| B-13 | [O] Índice em toda FK e nas ordenações | Parcial | 4 FKs sem índice: `process_definitions.organizationId`, `process_instances.processDefinitionId`, `notifications.contractId`, `org_units.parentId`. Faltam índices das listas | Alto | Migration com os índices |
| B-14 | [O] Backup diário verificado, com retenção e aviso | Parcial | `CHECKSUM` + `VERIFYONLY`, 14 dias, agendado. A falha só aparece no log. Provável falha de permissão: o `nxt_app` não tem `db_backupoperator` | Alto | Login de backup próprio; aviso por e-mail |
| B-15 | [O] Restauração escrita e executada | Parcial | Há script e teste mensal, sem evidência de execução; precisa de `CREATE DATABASE` | Alto | Executar uma vez e registrar |
| B-16 | [R] Controle de edição simultânea | Parcial | Só em `ProcessInstance.revision`; Contract e Partner gravam sem versão | Médio | Quiz |
| B-17 | [R] Índices medidos com volume real | Parcial | `smoke-escala.mjs` mede telas, sem registro por índice | Baixo | Registrar na migration |
| B-18 | [R] Papel mais restrito que o dono | Parcial | `ddladmin` permanente; `nxt_migrate` só sugerido | Baixo | Quiz |
| B-19 | [R] Cópia do backup fora do servidor | Parcial | `-CopiaPara` opcional | Médio | Obrigatória em produção |
| B-20 | [R] Teste de restauração periódico | Conforme | Tarefa mensal `nxt-restore-teste` | — | — |
| B-21 | [R] Plano de volta por migração | Ausente | — | Baixo | Procedimento: restaurar o backup pré-migração |

## 4. Logs, auditoria e monitoramento

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| L-01 | [O] Log estruturado | Conforme | `observability/structured-logger.ts`, JSON em produção, com `requestId` | — | — |
| L-02 | [O] Rotação e retenção | Parcial | Windows: 10 MB, 14 arquivos (`nxt-api.xml:35-41`). Linux: journald sem retenção definida | Médio | Definir a retenção no Linux |
| L-03 | [O] Ponto central de erro com origem, usuário e referência | Parcial | Sem filtro global; o usuário não é registrado | Alto | Filtro global (S-41) |
| L-04 | [O] Toda inclusão, alteração e exclusão com antes e depois | Parcial | O update de Contract e Partner tem diff. A criação registra pouco; **a exclusão não registra nada**; User, papel, estrutura e configurações não têm trilha | Alto | Cobrir a exclusão e os cadastros administrativos |
| L-05 | [O] Trilha na mesma transação | Ausente | `contracts.service.ts:296-305, 483-512`, `import.service.ts:261-268` | Alto | `$transaction` |
| L-06 | [O] Trilha imutável pela aplicação | Ausente | O `onDelete: Cascade` apaga a trilha junto (`schema.prisma:179, 407, 491`); não há trigger | **Crítico** | Trilha sem FK cascade + trigger que recusa UPDATE/DELETE (quiz sobre exclusão) |
| L-07 | [O] Segredos fora de log e trilha, com teste | Parcial | `sanear` testado, mas só age em `extra`, que o logger não preenche; a mensagem livre vai sem filtro | Médio | Filtrar mensagem e trilha |
| L-08 | [O] Login, falha, bloqueio e mudança de permissão registrados | Parcial | `LoginEvent` cobre login e falhas. A troca de papel ou status não é auditada (`users.service.ts:82`) | Alto | Trilha em users |
| L-09 | [O] Cargas auditadas e reversíveis | Ausente | O import grava linha a linha, sem lote, hash ou desfazer (`import.service.ts:329-338`) | Alto | Quiz |
| L-10 | [O] `/health` aberto, sem dado sensível | Conforme | `health.controller.ts:17-22` | — | — |
| L-11 | [O] Anônimo não enche o registro de erros | Parcial | 4xx saem como `warn` no log de acesso; throttler a 300/min | Baixo | Amostrar 401/404 anônimos |
| L-12 | [R] Tela de erros para o admin | Ausente | — | Médio | Tabela de erros + tela |
| L-13 | [R] Dados pessoais mascarados no log | Parcial | cpf, cnpj e documento no `sanear`, com a limitação de L-07 | Baixo | Incluir rg, e-mail e telefone |
| L-14 | [R] Prontidão com banco | Parcial | Só no diagnóstico de admin | Baixo | `/health/ready` com `SELECT 1` |
| L-15 | [R] Métricas e alerta | Ausente | — | Baixo | — |

## 5. Qualidade de código

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| Q-01 | [O] Tipagem estrita sem erros | Conforme | `tsconfig.base.json:6`; tsc sem erros; no CI | — | — |
| Q-02 | [O] Lint e formatação automáticos | Parcial | Lint no CI sem erros. Prettier fora do CI: 178 arquivos fora do padrão só em `apps/api/src` | Alto | Quiz |
| Q-03 | [O] Erros tipados, nenhum catch silencioso | Parcial | 12 `catch {}` sem comentário no web; 3 engolem falha de rede (`contract-detail-view.tsx:123`, `contract-new-form.tsx:144`, `partner-detail-view.tsx:239`), o padrão que a auditoria de 21/08 tinha removido | Alto | Mostrar o erro (`components/list/load-error.tsx`); `no-empty` no lint |
| Q-04 | [O] Arquivos gerados com comando de conferência | Parcial | `prisma generate` no CI; não há `migrate diff` | Médio | `prisma migrate diff --exit-code` |
| Q-05 | [R] Comentários explicam o porquê | Conforme | `main.ts:20-32`, `ci.yml:43-56`, `rbac-coverage.test.ts:1-13` | — | — |
| Q-06 | [R] Módulos centrais impostos por lint | Ausente | Sem `no-restricted-imports` | Médio | Proibir `fetch` direto no lugar de `apiFetch` etc. |
| Q-07 | [R] Não usados reprovam a compilação | Ausente | Sem `noUnusedLocals`; o lint só avisa | Médio | Subir para erro (hoje há 1 ocorrência) |
| Q-08 | [R] TODO/FIXME sem dono | Conforme | 0 pendências reais | — | — |

## 6. Testes

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| T-01 | [O] Regra pura com teste unitário | Parcial | 135 arquivos e 1.681 testes. 7 domínios da api sem nenhum teste: files, organization, organizations, catalogs, cep, health, workflow-roles | Alto | Começar por files e organization |
| T-02 | [O] Unitários sem banco e em menos de 1 min | Conforme | Menos de 4 s por pacote | — | — |
| T-03 | [O] O que depende do banco é testado contra banco real | Parcial | Os smokes rodam contra SQL Server, mas à mão (`tools/smoke/README.md:4`) | Alto | Quiz (banco no CI) |
| T-04 | [O] Caminhos de falha com a falha provocada | Parcial | Há recusas nos smokes; nenhum interrompe uma transação no meio | Alto | Roteiro de rollback do import e da ativação |
| T-05 | [O] Roteiros apagam só o que criaram | Parcial | Por prefixo em `smoke-escala.mjs:76-77` e `seed-demo.mjs:84`; por CNPJ fixo em `smoke-import.mjs:53` | Alto | Apagar pelo id exato; abortar se a marca já existir |
| T-06 | [O] Fluxos principais em ponta a ponta com navegador real | Ausente | Não há Playwright nem Cypress | Alto | Quiz |
| T-07 | [O] Tudo verde na candidata, com lacunas nas notas | Parcial | Unitários verdes; os smokes não são registrados nas notas | Alto | Registro nas notas (D-12) |
| T-08 | [O] Defeito corrigido ganha teste | Parcial | Há exemplos (`rbac-coverage.test.ts:3-7`), mas não como regra | Alto | Regra no template de PR |
| T-09 | [R] Revisão independente de mudança de segurança | Não verificado | — | Médio | Registrar no PR |
| T-10 | [R] Cobertura medida | Ausente | Sem `@vitest/coverage` | Médio | Cobertura informativa no CI |
| T-11 | [R] E2E no CI | Ausente | — | Médio | Depende de T-06 |
| T-12 | [R] Teste automático de acessibilidade | Ausente | — | Baixo | axe com Playwright |

## 7. Dependências

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| R-01 | [O] Lockfile versionado e instalação que o respeita | Parcial | O CI usa `npm ci`; a produção copia o `node_modules` da máquina de origem (`install-nxt.ps1:146`) | Alto | Ver R-05 |
| R-02 | [O] Nenhuma vulnerabilidade alta ou crítica | Conforme | 0 alta e 0 crítica; 5 moderadas | — | Conferir: o `SECURITY.md` dava archiver como eliminado |
| R-03 | [O] Runtime na versão de segurança mais recente | Parcial | `engines >=20`, CI em 22, máquina local em 24, cliente com "Node 20+" | Médio | Fixar uma linha só |
| R-04 | [O] Executáveis de terceiros com checksum | Ausente | `WinSW.exe` copiado sem hash (`install-services.ps1:41, 64`) | Alto | SHA-256 fixo |
| R-05 | [O] Pacote de produção sem devDependencies | Ausente | Copia o `node_modules` inteiro; o próprio `deploy/README.md:254` admite | Alto | Quiz (forma de entrega) |
| R-06 | [O] Auditoria de vulnerabilidades no CI | Conforme | `ci.yml:57-62` + `tools/audit-gate.mjs` | — | — |
| R-07 | [O] Busca de segredos no CI | Ausente | — | Alto | gitleaks (S-40) |
| R-08 | [R] Atualização automática de dependências | Ausente | Sem dependabot | Médio | Dependabot semanal |
| R-09 | [R] Runtime fixado para o desenvolvimento | Ausente | Sem `.nvmrc` | Baixo | `.nvmrc` |

## 8. Configuração e deploy

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| D-01 | [O] Dev, homologação e produção separados | Parcial | Citados de passagem em `deploy/README.md:215`; o `versionamento.md` não tem a etapa de homologação | Alto | Documentar os 3 ambientes |
| D-02 | [O] Candidata validada na homologação | Não verificado | — | Alto | Registro por versão |
| D-03 | [O] Configuração por variável com modelo sem valores reais | Parcial | O `.env.example` tem 15 chaves contra cerca de 29 lidas pelo código, e usa `user=sa` | Médio | Completar e conferir por teste |
| D-04 | [O] Variáveis obrigatórias conferidas na subida | Parcial | Só o JWT e as migrations; `ConfigModule` sem schema (`app.module.ts:43`) | Alto | Schema de env (A-05) |
| D-05 | [O] CI em toda mudança | Conforme | `ci.yml:3-6` | — | — |
| D-06 | [O] Pacote montado por script a partir de build limpo | Ausente | Copia a pasta construída (`deploy/README.md:250-255`) | Alto | Quiz |
| D-07 | [O] Serviço com conta de privilégio mínimo | Parcial | Linux conforme (`User=nxt`, `ProtectSystem=strict`). No Windows, `nxt-api.xml`/`nxt-web.xml` sem `<serviceaccount>` roda como LocalSystem | **Crítico** | Conta virtual `NT SERVICE\nxt-api` |
| D-08 | [O] Pasta do sistema alterável só por admin | Parcial | `C:\nxt` herda a ACL de `C:\` (`install-nxt.ps1:131`); só `config\` é restrita | **Crítico** | `icacls /inheritance:r`; o serviço com RX, e M só em logs, storage e backup |
| D-09 | [O] Atualização com backup, versão anterior e volta | Ausente | `robocopy /MIR` por cima e migrate sem backup | Alto | Quiz |
| D-10 | [O] Instalação do zero e atualização testadas com o pacote final | Não verificado | — | Alto | VM de teste por versão |
| D-11 | [O] Verificação pós-instalação objetiva | Parcial | Só orientação manual; há `/health/diagnostico` (admin) | Alto | `verificar-instalacao.ps1/.sh` |
| D-12 | [O] Versão com número, notas e checksum | Parcial | `CHANGELOG.md` e `versionamento.md` existem; sem SHA-256 | Médio | Com o pacote (D-06) |
| D-13 | [R] Regras de defeito viraram verificação | Conforme | `check-deploy-scripts.mjs`, `audit-gate.mjs`, `rbac-coverage.test.ts` | — | — |
| D-14 | [R] Dev reprodutível | Conforme | `docker-compose.yml`; o comentário da linha 9 cita `db:push`, que o README proíbe | Baixo | Corrigir o comentário |
| D-15 | [R] Instalador assinado | N.A. | Não há instalador | — | — |
| D-16 | API ouve em todas as interfaces (infra) | Ausente | `app.listen(port)` sem host (`main.ts:86`) | Alto | Ouvir em 127.0.0.1 por padrão |

## 9. Front-end e experiência de uso

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| F-01 | [O] Erro sem termo técnico, dizendo o que fazer | Parcial | Cerca de 520 validações class-validator e só 11 com `message:`, então chegam frases em inglês ("must be a string"). `e.message` cru em `contract-fields.tsx:829, 855, 2014, 2031, 2364` e `importacao/page.tsx:158`; o 500 sai como "Internal server error" | Alto | Mensagens pt-BR nos DTOs (ou tradução central); frase fixa + referência |
| F-02 | [O] Foco no primeiro campo inválido | Parcial | Rola até a seção (`workflow-screen-task.tsx:134-141`), mas não foca o campo; `aria-invalid` tem 0 ocorrências | Alto | `focarPrimeiroErro` + `aria-invalid` |
| F-03 | [O] Esconde o que não pode fazer, e o servidor recusa | Conforme | `lib/nav-visibility.ts` + RolesGuard (com a ressalva de S-18) | — | — |
| F-04 | [O] lang, rótulo de ícone e campo rotulado | Parcial | `lang="pt-BR"` ok. Cerca de 39 botões só com ícone sem `aria-label`; só 31 `htmlFor` | Alto | aria-label + `jsx-a11y` |
| F-05 | [O] Utilizável só com teclado | Não verificado | — | Alto | Roteiro manual ou Playwright |
| F-06 | [R] Módulo único de aviso | Parcial | Erro inline + `confirm-dialog`; `@radix-ui/react-toast` instalado sem uso central | Médio | Formalizar o padrão; remover a dependência sem uso |
| F-07 | [R] Estados de carregamento e lista vazia | Parcial | `empty-state.tsx` usado em só 4 arquivos | Baixo | Padronizar |
| F-08 | [R] Tema claro e escuro com variáveis | Conforme | `app/globals.css`, `lib/temas.ts` | — | — |
| F-09 | [R] Contraste conferido | Parcial | `lib/cor-do-tema.test.ts` existe | Baixo | Conferir o WCAG AA nos temas |

## 10. LGPD e privacidade

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| P-01 | [O] Inventário dos dados pessoais | Ausente | Não há documento. Dados: documento (CPF/CNPJ), rg, órgão expedidor, nascimento, contatos, endereços, bancos e sócios (`schema.prisma:366-390`); e-mail dos usuários | Alto | `docs/lgpd-inventario.md` (rascunho técnico para o DPO validar) |
| P-02 | [O] Retenção e expurgo por conjunto | Parcial | Só os avisos lidos têm expurgo (365 dias). Parceiros, trilhas, contratos e anexos ficam para sempre | Alto | Quiz |
| P-03 | [O] Documentos só para quem tem permissão, em todas as saídas | Ausente | `partners.controller.ts:47-68` sem `@Roles`: todo usuário vê CPF, RG e nascimento, inclusive no histórico (`partners.service.ts:89-140`) e no Excel | **Crítico** | Quiz |
| P-04 | [O] Temporários com dado pessoal em pasta restrita | Conforme | Import em JSON e export no cliente; os anexos no Windows dependem de D-08 | Alto (anexos no Windows) | Ver D-08 |
| P-05 | [O] Tráfego só cifrado | Parcial | TLS no nginx e `encrypt=true` no banco; o CNPJ é consultado na ReceitaWS | Médio | Registrar no inventário |
| P-06 | [O] Sem dado pessoal real em dev | Conforme | `seed-demo.mjs` gera dados sintéticos | — | Escrever a regra |
| P-07 | [O] Decisões validadas com o encarregado | Não verificado | — | Alto | — |
| P-08 | [R] Exportar, corrigir e eliminar dados do titular | Ausente | — | Médio | Depois de P-01 |
| P-09 | [R] Demais dados pessoais restritos | Ausente | Contatos, endereços, bancos e sócios visíveis a todos | Médio | Mesmo mecanismo de P-03 |
| P-10 | [R] Backups cifrados | Ausente | `deploy/README.md:200-202` | Médio | `BACKUP ... WITH ENCRYPTION` |
| P-11 | [R] Aviso de privacidade | Ausente | — | Médio | Página com link no login |

## 11. Desempenho

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| E-01 | [O] Paginação no servidor com ordenação estável | Parcial | Parceiros paginam no banco, sem desempate por id. Contratos carregam tudo e fatiam em memória, com `pageSize` até 10000 (`contracts.service.ts:392-396`). `listInstances` sem `take` | Alto | Paginação no banco; desempate por `id`; teto de pageSize |
| E-02 | [O] Toda consulta com tempo máximo | Ausente | Ver B-09 | Alto | Ver B-09 |
| E-03 | [O] Dados sem cache, só estáticos imutáveis | Parcial | Estáticos ok (`nxt.conf:82`). A API não manda `no-store` | Médio | Middleware `Cache-Control: no-store` |
| E-04 | [O] Medido com volume e usuários previstos | Parcial | `smoke-escala.mjs` mede 2000 contratos, mas não a simultaneidade | Médio | Medir a concorrência |
| E-05 | [R] Gravação em lotes | Ausente | O import faz N+1 por linha | Médio | Junto com L-09 |
| E-06 | [R] Operações longas em segundo plano | Ausente | Relatório síncrono (`reports.service.ts:61`) | Baixo | Quando o volume pedir |
| E-07 | [R] Cancelamento de consulta | Parcial | O BFF repassa o `signal`; o Prisma não cancela | Baixo | Aceitar a limitação |
| E-08 | [R] Bibliotecas pesadas sob demanda | Conforme | exceljs por `await import`; xyflow só nas rotas de workflow | — | — |
| E-09 | [R] Teste de carga automatizado | Ausente | — | Baixo | k6 opcional |
| E-10 | Leitura que não espera gravação (11.8) | Ausente | Sem `READ_COMMITTED_SNAPSHOT` | Médio | Ligar no banco (migration) |

## 12. Documentação

| Código | Item | Status | Evidência | Prioridade | Ação sugerida |
|---|---|---|---|---|---|
| C-01 | [O] README na raiz | Ausente | Não existe `README.md` na raiz | Alto | Criar |
| C-02 | [O] Guia de instalação | Parcial | `deploy/README.md` completo, sem "problemas comuns". As linhas `:250-255` estão desatualizadas | Médio | Completar |
| C-03 | [O] Roteiro de backup e restauração | Conforme | `deploy/backup/*`, `deploy/README.md:140-200` | — | — |
| C-04 | [O] Notas da versão em formato fixo | Parcial | `CHANGELOG.md` voltado ao usuário, sem dados, como atualizar, o que conferir e o que não foi testado | Alto | Quiz |
| C-05 | [O] Relatórios de segurança com a situação de cada achado | Parcial | `SECURITY.md` e o guia pré-produção; as auditorias citadas no código (21/08) não têm relatório | Alto | `docs/seguranca/` com achado, situação e PR (este documento é o primeiro) |
| C-06 | [R] Documento de evidências | Parcial | O `SECURITY.md` não tem riscos aceitos nem limites | Médio | Completar |
| C-07 | [R] CLAUDE.md na raiz | Parcial | Existe, só com versões | Baixo | Ampliar a partir do `CLAUDE-MODELO` |
| C-08 | [R] Catálogo de rotas com permissão | Parcial | Swagger só em dev; não há catálogo rota × permissão | Médio | Gerar a partir dos metadados (junto com S-19) |
| C-09 | [R] Resposta a incidentes | Ausente | — | Médio | `docs/incidentes.md` |
| C-10 | Cabeçalho em todo script | Conforme | `tools/*.mjs`; alguns smokes sem a linha "Uso:" | Baixo | — |

## Entrada em produção: o que o repositório apoia

| Item | Situação no repositório |
|---|---|
| HTTPS com TLS 1.2+ | Documentado: `nginx/nxt.conf:30-42` |
| Proxy informa HTTPS | Documentado: `X-Forwarded-Proto`; o HSTS está comentado de propósito |
| Porta do sistema só pelo proxy | **Não apoiado**: a API ouve em todas as interfaces (D-16) |
| Porta do banco restrita | Parcial: o usuário é mínimo, mas a regra de rede não está documentada |
| SO, banco e acesso remoto atualizados e restritos | Não documentado |
| Pasta de backup só para admin | Linux ok; Windows herda a ACL (D-08) |
| Teste de restauração | Apoiado: `test-restore` mensal |
| Monitoramento no `/health` | Apoiado |
| Checksum do instalador | Não apoiado (D-06/D-12) |
| Verificação pós-instalação | Parcial (D-11) |
| Senha inicial trocada, sem contas de teste | Parcial (S-05, S-06); o smoke cria um usuário de teste |
| Plano de volta | Não apoiado (D-09) |
| Proxy não divulga versão | Ausente (`server_tokens off`) |

---

## Plano de correção em etapas

Cada etapa vira um ou mais PRs, com testes, seguindo o fluxo de sempre (branch → PR → revisão). Nenhuma mudança é feita sem aprovação.

### Etapa 1: Críticos de segurança da aplicação (pequenos e cirúrgicos)
- **S-28** `destinoInterno()` no login + testes.
- **S-04** IP do cliente só pelo proxy local (API, BFF e nginx).
- **S-46** Arranjo do nginx × rotas `/api/auth` (conforme o quiz).
- **S-45** Leitura e gravação de `/settings` por lista branca e papel.
- **S-23** `PUT /role-assignments` restrito.
- **S-02/S-03** Login com o mesmo tempo e a mesma resposta; falha contada por e-mail.

### Etapa 2: Sessão, senha e permissão declarada
- **S-05/S-06/S-10** Troca obrigatória de senha e senha inicial gerada.
- **S-14/S-15/S-16** `sessionVersion` (conforme o quiz).
- **S-18/S-19/C-08** Declaração obrigatória em toda rota + teste de varredura + catálogo.
- **S-25b/S-25c** Suíte de IDOR com 2 organizações e o roteiro `provar-seguranca`.

### Etapa 3: Instalação e servidor (Windows e Linux)
- **D-07/D-08** Conta de serviço mínima e ACL da pasta.
- **B-08/D-09** Backup antes de migrar, versão anterior e volta.
- **D-16** API em 127.0.0.1; **S-33/S-36** métodos e `server_tokens` no nginx.
- **B-14/B-15** Login de backup e restauração executada uma vez, com registro.
- **R-04** Checksum do WinSW.

### Etapa 4: Integridade dos dados e trilha de auditoria
- **L-06/L-04** Trilha que sobrevive à exclusão, registro da exclusão e trigger de imutabilidade.
- **B-10/L-05** Gravação + trilha na mesma transação.
- **L-08** Trilha de usuários e papéis.
- **B-04** Dinheiro em Decimal (conforme o quiz).
- **B-02/B-03/B-13** FKs, unicidade e índices que faltam.
- **B-09/E-02** Pool e timeouts.

### Etapa 5: Erros, mensagens e CSP
- **S-41/S-42/S-43/A-06/L-03** Filtro global de erro com referência; P2002 → 409 e P2025 → 404.
- **F-01** Mensagens pt-BR nas validações.
- **Q-03** Os 3 `catch {}` de rede.
- **S-26** CSP com nonce (conforme o quiz).
- **S-35** BFF recusa anônimo antes de ler o corpo.
- **S-39** Tipo do anexo pelo conteúdo.
- **S-30** SMTP.

### Etapa 6: LGPD
- **P-01** Rascunho do inventário para o DPO.
- **P-03/P-09** Permissão para ver dados pessoais (conforme o quiz).
- **P-02** Retenção.
- **P-10/P-11** Backup cifrado e aviso de privacidade.

### Etapa 7: CI, pacote e testes de ponta a ponta
- **S-40/R-07** gitleaks.
- **B-07/T-03** SQL Server no CI + `migrate diff`.
- **R-05/D-06/D-12/R-01** Pacote montado por script com SHA-256.
- **T-06** Playwright.
- **Q-02** Prettier.
- **R-08** Dependabot.
- **A-03** Varredura do bundle.

### Etapa 8: Documentação, organização e acabamento
- **C-01** README; **C-04** notas de versão; **C-09** incidentes; **A-07** convenções; **A-11** decisões.
- **A-04** Validação de documento no core.
- **E-01** Paginação de contratos e instâncias.
- **F-02/F-04** Foco e acessibilidade.
- **A-10** Arquivos grandes.
- **S-44** Varredura DAST e pentest.

---

## Decisões do PO (quiz de 29/11/2026)

| Tema | Itens | Decisão |
|---|---|---|
| Nginx × API | S-46, D-16 | **Só o web publicado.** A API ouve em 127.0.0.1 e todo acesso passa pelo BFF |
| Sessão | S-14, S-15, S-16 | **`sessionVersion` no usuário**, conferida a cada requisição com cache curto. Inativar, trocar senha ou papel derruba na hora |
| Permissões | S-18, S-19, S-23 | **Declaração obrigatória** (`@Public`, `@Autenticado`, `@Roles`) com guard global que nega sem declaração, mais teste no CI. Excluir contrato/parceiro e editar Responsáveis globais ficam só para admin |
| Senha | S-05, S-06, S-10 | **Senha do admin gerada na instalação**, mostrada uma vez. Toda senha definida pelo admin obriga a troca, imposta pelo servidor |
| Dinheiro | B-04 | **Decimal(18,2)** em `valorTotal`/`valorParcela`, cálculo em decimal ponta a ponta; os JSONs guardam o valor como texto decimal |
| Exclusão | L-04, L-06 | **Exclusão lógica** (inativar/arquivar). A trilha fica imutável, com trigger que recusa UPDATE/DELETE |
| Dados pessoais | P-03, P-09 | **Permissão "ver dados pessoais"** aplicada no servidor. Quem não tem vê mascarado em tela, histórico, filtro e export |
| Importação | L-09, E-05 | **Lote + desfazer.** Registro do lote (quem, quando, arquivo, hash, contagens), antes e depois por registro, gravação em pacotes com transação |
| Entrega | D-06, D-09, R-05, D-12 | **Pacote .zip montado no CI** só com dependências de produção e SHA-256. A atualização faz backup, guarda a versão anterior, espera o `/health` e oferece voltar |
| CSP | S-26 | **Nonce por requisição**, sem `unsafe-inline` no script |
| Avaliação | S-44, S-44b | **ZAP autenticado interno** depois das correções e **pentest de terceiro antes do GA** |
| CI | B-07, T-03, T-06 | **SQL Server no CI em todo PR** (migrations duas vezes + roteiros) e **Playwright em push para master** e antes de cada versão |
| Prettier | Q-02 | **Formatar tudo num PR isolado**, registrado em `.git-blame-ignore-revs`, e `prettier --check` no CI |
| Idioma | A-08 | **Português no código novo**, exceto o que o framework impõe. Nada existente é renomeado |
| Notas de versão | C-04 | **CHANGELOG para o usuário + `docs/versoes/X.Y.Z.md` técnico** |
| Execução | — | **Todas as etapas juntas** |

### Itens sem pergunta: padrão adotado (o PO pode mudar)

| Item | Padrão adotado |
|---|---|
| S-08 Segundo fator | Fica para depois: compensado por S-04 corrigido e pelo alerta de login. Registrado como risco residual |
| S-30 SMTP | Apagar a senha guardada ao mudar host, porta ou usuário; portas 25, 465, 587 e 2525 |
| S-39 Anexos | Lista fechada conferida pelos bytes (PDF, imagens raster, Office, txt, csv, zip); SVG, HTML e XML recusados |
| B-16 Edição simultânea | Contrato e parceiro, com 409 e a mensagem de quem alterou |
| B-18 Privilégio do banco | Separar `nxt_app` (dados) de `nxt_migrate` (DDL e backup), como o script já sugere |
| A-10 Arquivos grandes | `max-lines` 800 como aviso; quebra gradual |
| P-02 Retenção | Mecanismo de anonimização pronto e configurável, **com os prazos em branco até a decisão do encarregado de dados** |
| Permissão de dados pessoais | Como o modelo continua admin/user, vira uma marca por usuário (`podeVerDadosPessoais`); o admin sempre tem |

### Definições para a execução (29/11/2026, segunda rodada)

| Tema | Decisão |
|---|---|
| Entrega | **Um PR único** com as 8 etapas; o merge no master fica com o PO |
| Banco de teste | **Banco novo e vazio** (seed + seed-demo); o banco de trabalho do PO não é tocado |
| Dados pessoais | Usuários existentes **começam sem** a permissão; o admin libera |
| Troca de senha | **Todos os usuários existentes trocam uma vez** na próxima entrada |
| Exclusão lógica | "Excluir" vira **"Arquivar"**, com filtro "Mostrar arquivados" e restauração pelo admin |
| Versão | Preparar **3.0.0 — Codd** (sem tag nem release sem confirmação do PO) |
| Ambiente | Liberado ligar o Docker (ZAP, SQL Server em container), instalar o Playwright, fazer push e abrir o PR |
| Ritmo | **As 8 etapas em paralelo** |

---

## Situação depois da correção — versão 3.0.0 — Codd (29/11/2026)

As 8 etapas foram executadas em paralelo e integradas na branch `aderencia-padrao` (um PR único, decisão do PO). As tabelas acima ficam como o retrato **antes** da correção; esta seção registra o **depois**.

**Resultado:** dos 197 itens, todos os 10 críticos e os altos foram tratados. Restam os itens abaixo, todos registrados como risco residual no `SECURITY.md` ou dependentes de ação fora do código. Estimativa de conformidade: **cerca de 90%** (antes: 45%), contando como "Parcial" o que depende da homologação.

### Verificado na integração

- Tipos e lint sem erro; testes unitários: API 893, web 731, contracts-core 205, screens-core 86, workflow-core 456, database 4, ferramentas 71.
- Banco novo: migrações aplicadas duas vezes, `migrate diff` sem diferença.
- Sistema integrado no ar (API + web): `provar-seguranca` 42/42, `provar-integridade-dos-dados` 16/16, `smoke-import` 22/22, `smoke-rollback` 8/8, `smoke-reset-senha` 14/14, `smoke-alertas-contrato` 9/9; E2E no navegador 16/16.
- Defeitos que só apareceram na integração e foram corrigidos: importação de parceiro impossível sem endereço (S-22 × planilha; resolvido com colunas de endereço na planilha, decisão do PO abaixo), seção "Importações feitas" cobrindo o botão Importar, retenção de LGPD sem achar parceiros arquivados, roteiros antigos incompatíveis com arquivamento e trilha imutável.

### O que continua aberto

| Item | Situação | Por quê / próximo passo |
|---|---|---|
| S-44 | Conforme | ZAP autenticado no GitHub Actions em 29/11/2026: 0 falhas, 4 avisos (1 corrigido, 2 riscos residuais, 1 falso positivo) — `docs/seguranca/2026-11-29-zap.md` |
| S-44b, S-44d | Pendente | Pentest de terceiro antes do GA (decisão do PO) |
| B-15, D-02, D-10 | Parcial / Não verificado | Restauração, instalação do zero e atualização no Windows Server real: `deploy/ROTEIRO-DE-TESTE-NA-VM.md` |
| P-02, P-07 | Parcial | Prazos de retenção e validação das decisões com o encarregado de dados (`docs/lgpd/decisoes.md`) |
| P-03 (parte) | Parcial | CPF da parte dentro do contrato e campos personalizados das Telas não mascarados (risco 13) |
| S-45 (parte) | Parcial | `nxt:fields:`/`nxt:sections:` graváveis por qualquer usuário (risco 12) |
| S-08 | Aceito para depois | Segundo fator (risco residual) |
| S-38 | Ausente | CSP de estilo ainda com `unsafe-inline` (Tailwind e `style=`); o de script foi resolvido |
| S-36 (parte) | Parcial | Versão do sistema ainda no bundle do web (`NEXT_PUBLIC_NXT_VERSAO`) |
| L-04 (parte) | Parcial | Trilha dos cadastros administrativos (estrutura, configurações) |
| L-15, E-06, F-07, A-01 | Ausente | Médio/Baixo, fora do escopo desta rodada (riscos residuais) |
| A-10, T-12, F-04 (parte), F-09 (parte) | Parcial | Arquivos grandes em quebra gradual; tipos de violação de acessibilidade conhecidos (risco 14); verde da marca é decisão de identidade visual |
| F-05, T-09 | Não verificado | Uso só com teclado e revisão independente de mudanças de segurança |

### Decisões do PO depois da integração (quiz de 29/11/2026)

| Tema | Decisão |
|---|---|
| Campos e seções da organização (`nxt:fields:`, `nxt:sections:`) | **Só admin altera**; preferências pessoais seguem livres |
| CPF da parte dentro do contrato e campos personalizados | **Mantém visível** — risco aceito pelo PO (risco 13 do `SECURITY.md`) |
| Contraste do verde da marca no Nxt-Claro | **Escurecer o verde** até passar de 4,5:1 |
| Checks obrigatórios do master | **`banco` e `segredos`**, além do `build-test-audit` |
| Importação de parceiros | **A planilha ganha colunas de endereço**, e o endereço volta a ser exigido também na importação (feito: reimportar sem endereço mantém o cadastrado; com endereço, troca o principal) |
| OWASP ZAP | **Rodar nesta máquina**, parando temporariamente os containers dos outros projetos |
| Segundo fator (S-08) | **Ainda nesta versão**: TOTP obrigatório para admin, opcional para os demais |
| Sobras de teste | Apagar worktrees, branches `aderencia-e*` e bancos `nxt_ad_*`; manter `nxt_aderencia` |
