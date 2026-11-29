# 004 — Só o web é publicado; a API ouve em 127.0.0.1

| Campo | Valor |
|---|---|
| Situação | Aceita (implementação na etapa 1 da aderência) |
| Data | 2026-11-29 |
| Quem decidiu | PO (quiz da análise de aderência, itens S-46 e D-16) |

## Contexto

O nginx publicava a API inteira em `/api/`. Com isso, o login do navegador (`/api/auth/login`) podia cair no NestJS em vez do BFF — ou quebrava, ou entregava os tokens ao JavaScript —, a defesa CSRF do BFF era contornável e cada rota da API ficava exposta à internet, inclusive as que só o BFF deveria chamar. O IP do cliente também era aceito de qualquer `X-Forwarded-For`.

## Decisão

- O nginx publica **só o web**. A única exceção é `GET /api/health`, para monitoramento.
- A API ouve em `127.0.0.1`; o web também ouve só em loopback, atrás do nginx.
- O servidor do web chama a API por um endereço interno lido em tempo de execução (`NXT_API_URL`), nunca embutido no bundle do navegador.
- O IP do cliente nasce no nginx (`X-Real-IP` sobrescrito) e só é aceito pela API quando a conexão vem de loopback.

## Consequências

- Todo acesso de pessoa passa pelo BFF ([001](001-bff-token-so-no-cookie.md)): uma porta, uma política.
- Integração futura com outro sistema (API pública, webhook) precisa de `location` própria no nginx, com autenticação própria — não reabrir `/api/` inteiro.
- Mais de uma instância da API exige um balanceador interno; ver "Mais de uma instância da API" em `deploy/README.md`.

## Alternativas consideradas

- **Publicar a API com uma lista de rotas permitidas**: manteria duas portas para manter em sincronia com o BFF. Recusada.
- **API em outra máquina, acessível pela rede interna**: possível no futuro; a decisão é sobre não expor a API à rede do cliente, não sobre ela estar na mesma máquina.
