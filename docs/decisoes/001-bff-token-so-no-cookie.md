# 001 — O navegador fala só com o BFF; o token fica em cookie httpOnly

| Campo | Valor |
|---|---|
| Situação | Aceita |
| Data | 2026-07-13 (commit `f216caa`; CSRF em `a70aed0`) |
| Quem decidiu | Time, na revisão de segurança |

## Contexto

O web chamava a API direto do navegador, com o access token guardado onde o JavaScript alcançava. Qualquer XSS — inclusive vindo de uma dependência — poderia ler o token e usá-lo fora do navegador da pessoa.

## Decisão

- O navegador só chama `/bff/*` e `/api/auth/*`, na **mesma origem** do web. Quem fala com a API é o servidor do Next (`apps/web/src/app/bff/[...path]/route.ts`).
- O access token (curto) e o refresh token (opaco, com rotação e detecção de reuso) vivem só em cookies `httpOnly`, `SameSite=Lax` e `Secure` em produção (`apps/web/src/lib/auth-cookies.ts`, com `import 'server-only'`). O BFF lê o cookie e anexa `Authorization: Bearer` no servidor.
- Mutação pelo BFF exige `Origin` igual ao `Host` (defesa contra CSRF além do `SameSite`).
- O refresh acontece no BFF, uma vez só por vez (*single-flight*).

## Consequências

- Um XSS ainda pode agir na sessão enquanto a página está aberta, mas não leva o token embora. A CSP é a outra metade da defesa.
- Toda rota nova da API é usada pelo web através do BFF; nada de chamar a API direto do componente.
- O BFF é ponto único: cabeçalhos repassados, tamanho de corpo e recusa de anônimo ficam nele.
- Com a [004](004-so-o-web-publicado.md), a API nem é alcançável de fora: o BFF é o único cliente.

## Alternativas consideradas

- **Token em `localStorage` ou memória do JavaScript**: simples, mas exposto a XSS. Recusada.
- **Sessão de servidor clássica (id de sessão no banco)**: segura, mas exigiria reescrever a autenticação da API, que já usa JWT curto + refresh opaco. O BFF dá o mesmo efeito para o navegador sem mudar a API.
