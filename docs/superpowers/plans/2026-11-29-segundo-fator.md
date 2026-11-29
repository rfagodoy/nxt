# Segundo fator de autenticação (TOTP) — S-08

**Spec:** item S-08 de [docs/ANALISE-DE-ADERENCIA.md](../../ANALISE-DE-ADERENCIA.md). Decisão do PO (29/11/2026): entra na 3.0.0, **obrigatório para administradores, opcional para os demais**.

**Branch:** `aderencia-mfa` (a partir de `aderencia-padrao`). Um commit por tarefa.

## Desenho

- **TOTP (RFC 6238)** com `node:crypto`: HMAC-SHA1, 6 dígitos, passo de 30 s, aceita o passo anterior e o seguinte. O último passo aceito fica em `users.segundoFatorUltimoPasso`; a gravação é condicional (`ultimoPasso < passo`), então o mesmo código não vale duas vezes nem em duas requisições simultâneas.
- **Segredo**: 20 bytes aleatórios, base32. Guardado cifrado com o `secret-box` (AES-256-GCM, chave `MAIL_ENCRYPTION_KEY`, obrigatória em produção). `tools/rotate-mail-key.mjs` passa a recifrar também os segredos do segundo fator.
- **Cadastro**: `POST /auth/segundo-fator/cadastro` gera um segredo pendente (`segundoFatorPendente`) e devolve a URI `otpauth://` (emissor Nxt, conta = e-mail), o segredo para digitação e o QR em SVG. `POST /auth/segundo-fator/confirmar` exige um código do segredo pendente; só então ativa, gera 10 códigos de recuperação (mostrados uma vez, guardados com scrypt na tabela `codigos_de_recuperacao`) e encerra as sessões (a pessoa entra de novo, já com o código).
- **QR sem dependência**: codificador próprio (modo byte, correção M, versões 1–10), conferido contra matrizes geradas pela biblioteca `qrcode` (fixture no teste). O conteúdo é curto e fixo; uma dependência de runtime (com `yargs` e cia.) para isso não compensa.
- **Login em dois passos**: senha certa + segundo fator ativo → sem tokens; a API devolve um desafio opaco (5 min, uso único, só o hash em `desafios_segundo_fator`). `POST /auth/login/segundo-fator` (pública) troca desafio + código (ou código de recuperação) pelos tokens. Código errado conta como falha de login (mesmo contador e bloqueio). `login_events`: `mfa_desafio`, `mfa_ok`, `mfa_recuperacao`, `mfa_falha`, `mfa_desafio_invalido`.
- **BFF**: o desafio fica num cookie httpOnly próprio (`nxt_desafio`, 5 min, caminho `/api/auth`); o navegador só envia o código. O cookie de sessão é gravado só depois do código.
- **Obrigatório para admin**: `SegundoFatorGuard` global, depois do `TrocaDeSenhaGuard`. Admin sem segundo fator ativo recebe 403 `{codigo:'SEGUNDO_FATOR_OBRIGATORIO'}` em tudo, menos as rotas marcadas com `@PermiteSemSegundoFator()` (`/auth/me`, troca de senha, rotas do cadastro) e as públicas. O estado vem do banco (JwtStrategy). A claim `segundo_fator_pendente` do token só serve para a tela abrir o cadastro.
- **`AUTH_MFA_ADMIN_OBRIGATORIO`** (padrão `true`); `false` recusado com `NODE_ENV=production` (`ambiente.ts`). Os roteiros e o E2E existentes rodam com `false`; o roteiro novo, numa API própria com `true`.
- **Opcional**: modal "Segurança da conta" no menu do usuário (ativar, desativar com senha + código).
- **Redefinição pelo admin**: `POST /users/:id/segundo-fator/redefinir`, trilha `SEGUNDO_FATOR_REDEFINIDO` em `user_audit_logs`, `sessionVersion` incrementado e refresh revogados na mesma transação.

## Tarefas

1. Plano (este arquivo).
2. TOTP, base32, códigos de recuperação e QR em SVG — funções puras com teste (vetores da RFC 6238).
3. Migração `20261130070000_segundo_fator` + `schema.prisma`.
4. `AUTH_MFA_ADMIN_OBRIGATORIO` em `ambiente.ts` e `.env.example`.
5. Serviço e rotas do cadastro, login em dois passos, guard, redefinição pelo admin, saneamento de log, catálogo de rotas.
6. Web: BFF da etapa 2, tela de entrada com o código, cadastro obrigatório, Segurança da conta, botão na tela de Usuários.
7. Roteiro `tools/smoke/smoke-segundo-fator.mjs`, CI (`false` nos jobs, API própria para o roteiro novo) e E2E do login em dois passos.
8. Documentação: `deploy/README.md`, `SECURITY.md`, `docs/versoes/3.0.0.md`, `CHANGELOG.md`, análise de aderência.
