# Smokes de fluxo (workflow)

Roteiros que exercitam o motor **de ponta a ponta contra a API rodando**: iniciar
processo, delegar, cancelar, varrer prazos.

**No CI** (job `banco`, todo PR, desde 29/11/2026 — B-07): SQL Server em contêiner, banco
criado do zero, migrações duas vezes, `migrate diff`, seed, `seed-demo` e os roteiros que
rodam sem intervenção: `smoke-import`, `smoke-reset-senha`, `smoke-segundo-fator`, `smoke-alertas-contrato`,
`smoke-escala 300` e `smoke-rollback`. Os demais ficam manuais: `seed-notificacoes` e
`smoke-auditoria-custom` estão desatualizados com o schema (Prisma recusa o `create`),
`smoke-ativar-tipo` ainda cria workflow sem tipo (hoje obrigatório) e os que dependem do
`seed-notificacoes` (`smoke-notificacoes`, `smoke-prazos`, `smoke-reabrir`) herdam isso.

O que dá para verificar **sem** banco já é teste automatizado e roda no CI:

| Regra | Onde |
|---|---|
| Quem recebe o aviso, dedup, e-mail sim/não | `apps/api/src/notifications/notification-rules.test.ts` |
| Parâmetros de prazo e reaviso | `apps/api/src/notifications/notification-params.test.ts` |
| Quem pode cancelar uma instância | `apps/api/src/instances/instance-access.test.ts` |
| Tempo útil até o vencimento | `packages/workflow-core/test/business-time.test.ts` |
| Rótulos de pontualidade e histórico | `apps/web/src/lib/processos-ui.test.ts` |

## Como rodar

Com a API em `http://localhost:3001` e o banco no ar:

```bash
# 1) semeia o workflow de teste e um segundo usuário
node tools/smoke/run-with-env.mjs tools/smoke/seed-notificacoes.mjs

# 2) bordas: aviso, delegação, cancelamento com motivo  (20 verificações)
node tools/smoke/smoke-notificacoes.mjs

# 3) prazos: preventivo, vencido, idempotência, parâmetro desligado  (8 verificações)
node tools/smoke/run-with-env.mjs tools/smoke/smoke-prazos.mjs

# 4) ativação exige tipo do workflow  (5 verificações)
node tools/smoke/smoke-ativar-tipo.mjs

# 5) recuperação de senha  (14 verificações)
node tools/smoke/run-with-env.mjs tools/smoke/smoke-reset-senha.mjs

# 6) importação de planilha  (22 verificações)
node tools/smoke/run-with-env.mjs tools/smoke/smoke-import.mjs

# 7) ESCALA — gera massa, mede e limpa (padrão 2000; passe outro número)
node tools/smoke/run-with-env.mjs tools/smoke/smoke-escala.mjs 2000

# 8) auditoria de campos personalizados  (11 verificações)
node tools/smoke/run-with-env.mjs tools/smoke/smoke-auditoria-custom.mjs

# 5b) segundo fator (S-08) — numa API com AUTH_MFA_ADMIN_OBRIGATORIO ligada (padrão)  (36 verificações)
SMOKE_API=http://localhost:3002 node tools/smoke/run-with-env.mjs tools/smoke/smoke-segundo-fator.mjs

# 9) PROVA DE SEGURANÇA por chamada direta: sem sessão, papel, outra organização,
#    campo fora da lista branca, senha provisória, sessão derrubada  (42 verificações)
node tools/smoke/run-with-env.mjs tools/smoke/provar-seguranca.mjs
```

O roteiro 9 cria duas organizações de prova (marca `PROVA-SEG`) e remove tudo no fim.
A suíte de IDOR em `apps/api/src/seguranca/idor.integracao.test.ts` cobre o mesmo
risco com mais cadastros; ela roda no vitest quando `NXT_TESTE_API` e `DATABASE_URL`
estão definidas, e é pulada sem elas. Os dois usam `NXT_API`/`NXT_TESTE_API` para
apontar a API (padrão `http://127.0.0.1:3001/api`).

O smoke 7 é o único que **cria milhares de registros**. Ele apaga o que criou ao final (marca
`ESCALA-TESTE`), mas leva alguns minutos e não deve rodar em base real. Medições com
2000 contratos + 2000 parceiros (máquina de desenvolvimento, SQL Server em contêiner):
listagem 1,3s · dashboard 260ms · relatório completo 263ms · import ~40ms por registro.

Segundo fator (S-08): os roteiros e o E2E usam o admin do seed, sem aplicativo autenticador, e por isso rodam com a API em `AUTH_MFA_ADMIN_OBRIGATORIO=false` (aceito só fora de produção). O `smoke-segundo-fator` precisa do contrário — obrigação ligada —, então no CI ele usa uma segunda API na porta 3002. Ele cria um admin de prova (`smoke-mfa-<hora>@nxt-smoke.com.br`) e o apaga pelo id no fim.

O smoke 5 cria e **remove** o próprio usuário de teste, e não envia e-mail: insere o
token direto no banco, como o serviço faria. Mandar mensagem de verdade para um
endereço inventado geraria quique e sujaria a reputação do remetente.

`run-with-env.mjs` existe porque o Prisma standalone não enxerga o `.env` do app:
ele carrega o `DATABASE_URL` de `apps/api/.env` antes de chamar o script. Os smokes
que só falam HTTP (2 e 4) dispensam esse embrulho.

A senha do admin vem de `SMOKE_PASS`, **sem padrão** (a senha publicada `Nxt@2026` deixou de existir: o seed gera a do admin). Sem ela o roteiro para. Banco novo, com a senha provisória do seed e troca obrigatória: rode antes `SENHA_INICIAL=<a do seed> SMOKE_PASS=<a dos roteiros> node tools/smoke/preparar-admin.mjs`, que troca a senha uma vez.
**Não** aponte estes scripts para uma base real: eles criam,
cancelam e apagam registros.

## Limpeza

O seed é idempotente — rodar de novo recria o workflow `ZZ Notificacoes (SMOKE)` e
apaga a execução anterior. O usuário `bruno.teste@nxt.local` permanece; remova-o pela
tela de Usuários quando não precisar mais.

### Apagar só o que criou (T-05)

`smoke-escala`, `smoke-import` e `tools/seed-demo.mjs` anotam o **id** de cada registro
que criam (`tools/smoke/registro-de-criados.mjs`) e apagam só esses ids — nunca "tudo
que começa com DEMO" ou "o parceiro com o CNPJ X". Antes de criar, conferem que a marca
está livre: se já houver um parceiro `DEMO …`, um contrato `ESCALA-TESTE…` ou os CNPJs
reservados do `smoke-import`, o roteiro **para** e diz o que encontrou, em vez de apagar
ou misturar com dado de alguém.

O `seed-demo` grava os ids em `.nxt-roteiros/seed-demo.json` (fora do Git) para o
`--limpar` rodado depois. Sem esse arquivo, `--limpar` não apaga nada.

O endereço da API vem de `SMOKE_API` (padrão `http://localhost:3001`).

### Rollback com falha provocada (T-04)

```bash
SMOKE_PASS=... node tools/smoke/run-with-env.mjs tools/smoke/smoke-rollback.mjs
```

Instala por alguns segundos um gatilho no banco que faz falhar a gravação da trilha no
meio de uma importação e de uma ativação de workflow, e confere que nada ficou pela
metade (parceiro sem trilha, workflow ativo sem registro de quem ativou). Remove os
gatilhos e o que criou no fim. Só roda em banco com nome `nxt_ad_*`, `nxt_ci*` ou
`*_teste`. **Falha hoje de propósito**: importação e ativação ainda não gravam em
transação — é o teste que a etapa de transações tem de fazer passar.
