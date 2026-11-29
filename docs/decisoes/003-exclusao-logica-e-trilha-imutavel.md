# 003 — Excluir vira arquivar; a trilha de auditoria não se altera

| Campo | Valor |
|---|---|
| Situação | Aceita (implementação na etapa 4 da aderência) |
| Data | 2026-11-29 |
| Quem decidiu | PO (quiz da análise de aderência, itens L-04 e L-06) |

## Contexto

A análise de aderência encontrou que excluir um contrato, parceiro ou processo apagava junto o histórico dele (`onDelete: Cascade` nas tabelas de auditoria), e que a própria exclusão não ficava registrada. Num sistema de contratos, "quem mudou o quê e quando" é o dado que se procura justamente depois de um problema.

## Decisão

- **Exclusão lógica**: o botão "Excluir" passa a ser **"Arquivar"**. O registro sai das listas, que ganham o filtro "Mostrar arquivados"; o administrador pode **restaurar**.
- **Trilha imutável**: as tabelas de auditoria recusam `UPDATE` e `DELETE` por trigger no banco, e não são apagadas junto com o registro. Arquivar e restaurar são eventos da trilha.
- A gravação e o registro na trilha acontecem **na mesma transação**.

## Consequências

- O banco cresce com o que antes era apagado; a retenção de dados pessoais (LGPD) passa a ser feita por anonimização configurável, não por exclusão (etapa 6).
- Toda consulta de lista precisa considerar o filtro de arquivados — um lugar só por listagem (ver `ondeDaListagem` em `contracts.service.ts`).
- Corrigir um registro errado da trilha não é possível; o caminho é um novo registro que explica a correção.

## Alternativas consideradas

- **Manter a exclusão física e copiar o histórico para outra tabela antes**: menos mudança de tela, mas a trilha continuaria alterável e o risco de esquecer a cópia num caminho novo ficaria. Recusada.
- **Imutabilidade só na aplicação**: mais simples, mas qualquer acesso direto ao banco (script, suporte) ainda poderia apagar. O trigger fecha esse caminho.
