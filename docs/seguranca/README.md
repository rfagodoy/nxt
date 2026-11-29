# Relatórios de segurança

Toda avaliação de segurança do Nxt — interna ou de terceiro, manual ou automática — deixa um relatório aqui, com a **situação de cada achado**. Achado sem situação é achado esquecido.

O que já está implementado e o checklist antes de produção ficam no [SECURITY.md](../../SECURITY.md); os riscos que ficam em aberto, na seção "Riscos residuais" de lá. Resposta a incidentes: [docs/incidentes.md](../incidentes.md).

## Relatórios

| Data | Avaliação | Quem fez | Relatório | Achados (crít./altos) | Situação |
|---|---|---|---|---|---|
| 2026-11-29 | Análise de aderência ao padrão de desenvolvimento (197 itens: arquitetura, segurança, banco, logs, testes, dependências, deploy, front-end, LGPD, desempenho, documentação) | Claude Code, a pedido do PO | [docs/ANALISE-DE-ADERENCIA.md](../ANALISE-DE-ADERENCIA.md) | 10 / 71 | Correção em 8 etapas, num PR único (roteiro em `docs/superpowers/plans/2026-11-29-aderencia-roteiro.md`) |
| 2026-08-21 | Auditoria interna citada nos comentários do código ("auditoria 2026-08-21") | Time | Sem relatório escrito | — | As correções estão no código; não há lista de achados para conferir |
| 2026-11-29 | Varredura OWASP ZAP autenticada (DAST), versão 3.0.0 | GitHub Actions (`zap.yml`), a pedido do PO | [2026-11-29-zap.md](2026-11-29-zap.md) | 0 / 0 (3 médios, 1 baixo) | 1 corrigido, 2 riscos residuais, 1 falso positivo |
| — | Teste de invasão por terceiro | — | Planejado antes do GA (decisão do PO, S-44b) | — | Pendente — ver risco residual 2 no `SECURITY.md` |

A análise de aderência é o primeiro relatório no formato abaixo: cada item tem código, situação, evidência e prioridade, e a coluna de situação muda com o PR que o corrige.

## Formato de um relatório

Um arquivo por avaliação, nesta pasta, chamado `AAAA-MM-DD-<tipo>.md` (ex.: `2026-12-05-zap.md`, `2027-01-20-pentest.md`). O relatório bruto da ferramenta ou do fornecedor (PDF, HTML) fica ao lado, com o mesmo nome.

```markdown
# <Tipo da avaliação> — AAAA-MM-DD

| Campo | Valor |
|---|---|
| Versão avaliada | X.Y.Z (commit) |
| Ambiente | homologação / local — nunca produção sem autorização por escrito |
| Quem fez | pessoa ou empresa |
| Escopo | o que entrou e o que ficou de fora |
| Como | ferramenta, perfil, com ou sem login |

## Achados

| Código | Achado | Severidade | Situação | Evidência da correção |
|---|---|---|---|---|
| ZAP-01 | … | Alta | Corrigido · Em correção · Aceito · Falso positivo | PR #N / risco residual N do SECURITY.md / motivo |
```

## Situação de um achado

| Situação | Quando | O que precisa ter |
|---|---|---|
| **Corrigido** | A correção entrou numa versão | O PR e, quando der, o teste que reproduz o achado |
| **Em correção** | Há trabalho aberto | O PR ou a etapa |
| **Aceito** | Decidiu-se conviver com o risco | Uma linha em "Riscos residuais" no `SECURITY.md`, com quem aceitou e a data |
| **Falso positivo** | A ferramenta errou | Por que não se aplica ao Nxt |

Regras:

- Achado **crítico ou alto** não fica "Aceito" sem nome e data de quem aceitou, e impede a publicação em produção enquanto estiver "Em correção".
- Avaliação de segurança só no ambiente local ou de homologação. Ambiente de cliente, só com autorização por escrito.
- O relatório não traz senha, token, endereço de conexão nem dado pessoal real; quando a evidência precisar, ela é mascarada.
