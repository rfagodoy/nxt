# 002 — SQL Server como banco único, com JSON guardado em texto

| Campo | Valor |
|---|---|
| Situação | Aceita |
| Data | 2026-06-23 (desde o primeiro commit; Postgres e Keycloak retirados depois) |
| Quem decidiu | PO / time |

## Contexto

Os clientes do Nxt já operam SQL Server, com DBA, backup e licença próprios. Pedir um segundo banco seria uma barreira de venda e de operação. O Prisma, porém, não oferece o tipo `Json` no conector do SQL Server, e partes do contrato (partes, aditivos, lançamentos, reajustes) e do parceiro (contatos, endereços, sócios) são listas aninhadas que mudam de forma com frequência.

## Decisão

- **Um banco só**: SQL Server, para dados, autenticação, travas de rotina (`scheduler_locks`) e avisos de tempo real (`realtime_events`).
- Listas aninhadas ficam em colunas `String @db.NVarChar(Max)` marcadas `// [JSON]` no `schema.prisma`. A (de)serialização é **uma só**, numa extensão do Prisma em `apps/api/src/prisma.service.ts` (`JSON_FIELDS`): quem usa o service lê e grava objetos, nunca texto.
- O que precisa de filtro, ordenação, índice ou integridade vira coluna de verdade (ex.: `organizationId`, `situacao`, `terminoVigencia`, `numero`).

## Consequências

- Filtrar ou ordenar por algo que mora no JSON não dá para fazer em SQL. É por isso que a listagem de contratos deriva colunas (término e valor vigentes, partes ao vivo) em memória; a leitura leve da paginação (E-01, [`list-query.ts`](../../apps/api/src/contracts/list-query.ts)) reduz o custo, mas não o elimina. Se uma coluna derivada virar gargalo, ela deve ser materializada em coluna real.
- Campo novo que entra em JSON precisa entrar em `JSON_FIELDS`, senão chega ao service como texto.
- Dinheiro dentro de JSON é guardado como texto decimal (decisão do PO de 29/11/2026, B-04), nunca como `float`.
- Mudança de forma dentro do JSON não tem migração: o código lê com valor padrão para registros antigos.

## Alternativas consideradas

- **Postgres com `jsonb`**: resolveria filtro e índice no JSON, mas acrescenta um banco que o cliente não tem. Recusada.
- **Normalizar tudo em tabelas**: integridade melhor, mas multiplica tabelas e migrações para estruturas que mudam a cada rodada com o PO. Adiada: vale para o que precisar de consulta.
