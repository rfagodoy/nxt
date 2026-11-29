# Ponta a ponta (Playwright + axe)

Fluxos principais num navegador de verdade (T-06, T-11) e varredura de acessibilidade
(T-12). Roda no CI em push para `master` e no botão "Run workflow" (job `e2e`); não roda
em todo PR, por decisão do PO.

| Spec | O que prova |
|---|---|
| `login.spec.ts` | senha errada não entra; senha certa entra; página interna sem sessão volta ao login |
| `contrato.spec.ts` | cria contrato em rascunho e o acha na lista |
| `parceiro.spec.ts` | cria parceiro PJ em rascunho e o acha na lista |
| `tarefa.spec.ts` | tarefa aparece na caixa, é concluída e o processo termina |
| `importar-exportar.spec.ts` | importa parceiro pela planilha modelo (conferir → importar) e exporta a lista de contratos |
| `segundo-fator.spec.ts` | uma pessoa ativa o segundo fator na Segurança da conta e passa a entrar em dois passos; sem cookie de sessão antes do código; código errado recusado |
| `acessibilidade.spec.ts` | axe (WCAG 2 A/AA) em login, painel, contratos, parceiros, tarefas e importação |

Cada spec cria o que usa, com a marca `E2E-…-<hora>`, e não depende de outro. **Use um
banco de teste**: os specs criam registros e não os apagam.

## Rodar localmente

Com a API e o web no ar (produção: `next start`), apontando para um banco de teste:

```bash
npx playwright install chromium        # uma vez
NXT_E2E_URL=http://localhost:3000 NXT_E2E_USUARIO=admin@nxt.local NXT_E2E_SENHA=... npm run e2e
```

A API do E2E roda com `AUTH_MFA_ADMIN_OBRIGATORIO=false` (e, por isso, fora de `NODE_ENV=production`): o admin do seed entra sem aplicativo autenticador. A senha vem só do ambiente — não há padrão no código. Banco novo, com a senha provisória
do seed: troque-a antes com `SENHA_INICIAL=... SMOKE_PASS=... node tools/smoke/preparar-admin.mjs`.

Saídas (fora do Git): `e2e/relatorio/` (HTML, `npx playwright show-report e2e/relatorio`),
`e2e/resultados/` (trace e print das falhas), `e2e/.sessao/` (cookies do login).

## Acessibilidade

Violação crítica ou séria reprova, **exceto** os tipos já conhecidos da primeira
varredura (29/11/2026), listados em `CONHECIDAS` no spec: contraste da paleta
(`color-contrast`), campo/select sem rótulo (`label`, `select-name`) e link sem texto
(`link-name`). Eles continuam no relatório (anotações `axe`). Corrigiu um tipo? Tire-o
de `CONHECIDAS` no mesmo PR, para ele não voltar.
