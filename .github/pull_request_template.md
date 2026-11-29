## O que muda e por quê

<!-- Em uma ou duas frases, no tom de quem usa o sistema. -->

## Itens

<!-- Códigos de docs/ANALISE-DE-ADERENCIA.md, issue ou pedido do PO. -->

## Como testar

<!-- Passo a passo na tela, com o resultado esperado. -->

## Conferência

- [ ] Correção de defeito vem com **teste que reproduz o defeito** (falha antes da correção, passa depois).
- [ ] Testes, `type-check` e `lint` verdes; nenhum teste existente apagado ou afrouxado para passar.
- [ ] Mudou o `schema.prisma`? Tem migração nova, em transação, e o job `banco` passou (`migrate diff`).
- [ ] `CHANGELOG.md` atualizado em `## [Não lançado]`, no tom de quem usa.
- [ ] Nada de segredo, `.env` ou dado real no diff.

## Segurança

<!-- Mexeu em autenticação, permissão, sessão, upload, entrada de dados, CSP, cabeçalhos,
     instalação ou dependência de produção? Então é mudança de segurança. -->

- [ ] Não há mudança de segurança neste PR.
- [ ] Há mudança de segurança, revisada por: <!-- nome de quem revisou (não o autor) -->
