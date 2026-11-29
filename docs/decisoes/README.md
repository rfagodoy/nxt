# Decisões de arquitetura

Uma decisão por arquivo, numerada em ordem (`NNN-titulo-curto.md`). O número nunca é reaproveitado. Decisão que deixa de valer não é apagada: ganha a situação **Substituída por NNN** e a nova decisão diz o que mudou.

As specs em `docs/superpowers/specs/` contam **como** uma funcionalidade foi desenhada; aqui fica **por que** o sistema é do jeito que é, para quem chegar depois não desfazer sem saber.

| # | Decisão | Situação |
|---|---|---|
| [001](001-bff-token-so-no-cookie.md) | O navegador fala só com o BFF; o token fica em cookie httpOnly | Aceita |
| [002](002-sql-server-json-em-texto.md) | SQL Server como banco único, com JSON guardado em texto | Aceita |
| [003](003-exclusao-logica-e-trilha-imutavel.md) | Excluir vira arquivar; a trilha de auditoria não se altera | Aceita |
| [004](004-so-o-web-publicado.md) | Só o web é publicado; a API ouve em 127.0.0.1 | Aceita |
| [005](005-workflow-sem-acao-automatica.md) | Toda atividade do workflow é de uma pessoa | Aceita |

## Modelo

```markdown
# NNN — Título

| Campo | Valor |
|---|---|
| Situação | Proposta · Aceita · Substituída por NNN |
| Data | AAAA-MM-DD |
| Quem decidiu | PO / time |

## Contexto
O problema e as forças em jogo.

## Decisão
O que foi decidido, numa frase, e os detalhes que importam.

## Consequências
O que fica mais fácil, o que fica mais difícil, e o que precisa ser vigiado.

## Alternativas consideradas
O que mais foi pesado e por que não foi escolhido.
```
