# Carga simultânea (E-04)

`tools/smoke/smoke-escala.mjs` mede **volume** (milhares de contratos, um usuário).
`carga-simples.mjs` mede **simultaneidade**: N conexões abertas ao mesmo tempo nas
leituras que todo mundo faz ao abrir o sistema — lista de contratos, lista de
parceiros, painel e caixa de tarefas. Usa o [autocannon](https://github.com/mcollina/autocannon)
por `npx` (não é dependência do projeto). Opcional; não roda no CI.

## Como rodar

1. Banco de **teste** com massa (`tools/seed-demo.mjs`, ou `smoke-escala.mjs` para volume).
2. API de teste com o limitador folgado — todas as conexões saem do mesmo IP, e o
   padrão (300 requisições/min por IP) faria o teste medir o 429 do limitador:

   ```bash
   THROTTLE_LIMIT=1000000 PORT=3001 node apps/api/dist/apps/api/src/main
   ```

3. A carga:

   ```bash
   NXT_API=http://localhost:3001 NXT_USUARIO=admin@nxt.local NXT_SENHA=... \
   CONEXOES=20 DURACAO=15 LIMITE_MS=2000 node tools/carga/carga-simples.mjs
   ```

Sai 1 se alguma rota passar do limite no p97,5 ou tiver erro/resposta fora de 2xx (a
coluna final mostra os códigos, ex.: `429×7338`).

## Referência

29/11/2026, máquina de desenvolvimento, SQL Server em contêiner, massa do `seed-demo`
(45 parceiros, 59 contratos), 20 conexões por 10 s:

| Rota | req/s | p50 | p97,5 | p99 |
|---|---|---|---|---|
| lista de contratos | 200 | 96 ms | 140 ms | 186 ms |
| lista de parceiros | 327 | 60 ms | 73 ms | 78 ms |
| painel | 158 | 122 ms | 171 ms | 265 ms |
| caixa de tarefas | 417 | 46 ms | 70 ms | 80 ms |

Com o limitador no padrão, 10 conexões do mesmo IP recebem 429 em quase tudo depois
das primeiras 300 requisições do minuto — é o esperado para um cliente só, mas vale
lembrar se vários usuários chegarem à API pelo mesmo IP (proxy sem `X-Real-IP`).
