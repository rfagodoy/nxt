# Retenção de dados pessoais (P-02)

> Mecanismo entregue na Etapa 6 (29/11/2026). **Os prazos nascem em branco**: até o encarregado de dados decidir
> ([decisoes.md](decisoes.md), itens 2 a 4), a rotina roda todo dia, não altera nada e registra que não fez nada.

## Onde se configura

**Sistema → Privacidade (LGPD)**, só para administradores (API: `GET/PUT /lgpd/retencao`). Três prazos, em dias;
vazio = desligado:

| Prazo | O que a rotina faz quando ligado |
|---|---|
| Parceiro inativo (X dias) | **Anonimiza** o parceiro `INATIVO` (ou arquivado) que está sem alteração há mais de X dias e que não é parte de nenhum contrato em andamento. PF: nome vira "Titular anonimizado …", somem documento, RG, órgão, nascimento, contatos, endereços, bancos e sócios. PJ: ficam CNPJ e razão social, somem contatos, endereços, bancos e sócios. Grava o evento `ANONIMIZADO` na trilha e marca `partners.anonimizadoEm` |
| Trilha (Y dias) | **Só conta** as linhas de `partner_audit_logs`, `contract_audit_logs` e `process_audit_logs` mais antigas que Y. A trilha é imutável (Etapa 4): a aplicação não a altera. A eliminação é o procedimento do DBA abaixo |
| Anexos de contrato encerrado (Z dias) | **Só conta** os contratos encerrados/rescindidos/cancelados sem alteração há mais de Z dias. Eliminar anexos é o procedimento do DBA abaixo |

A rotina roda uma vez por dia (trava entre instâncias `retencao-lgpd`) e também pelo botão **Executar agora**
(`POST /lgpd/retencao/executar`). Cada rodada deixa uma linha `RETENCAO_EXECUCAO` no registro de LGPD com as
contagens — nunca o dado pessoal. Mudança de prazo deixa `RETENCAO_CONFIGURADA` com o antes e o depois.

Por rodada, no máximo 500 parceiros; o restante entra na rodada seguinte.

## O que a rotina NÃO faz (e por quê)

- **Não altera nem apaga a trilha.** Ela é a prova do que aconteceu e é protegida por trigger. Contornar o trigger pela
  aplicação tiraria a garantia de que ninguém reescreve a história pelo sistema.
- **Não apaga anexos.** As chaves dos anexos moram nos campos do contrato, que também têm trilha; apagar o arquivo sem
  registro deixaria o contrato apontando para o nada.
- **Não mexe nos snapshots das partes dos contratos** (nome e documento copiados ao escolher a parte) — ver
  [decisoes.md](decisoes.md), item 6.
- **Não mexe nos campos personalizados das Telas** — item 5.

## Procedimento do DBA — trilha

Quando o encarregado aprovar a eliminação (por prazo ou por pedido do titular), o DBA executa, **numa janela combinada,
com backup recente e em transação**. O nome do trigger de imutabilidade das trilhas é o da migração da Etapa 4
(conferir com `SELECT name FROM sys.triggers`).

```sql
-- 1) Conferir o que vai sair (a rotina informa a mesma contagem no registro de LGPD)
DECLARE @limite DATETIME2 = DATEADD(DAY, -3650, SYSUTCDATETIME());   -- Y dias aprovados
SELECT COUNT(*) FROM dbo.partner_audit_logs WHERE createdAt < @limite;

-- 2) Eliminar, com o trigger desligado só dentro da transação
BEGIN TRAN;
  DISABLE TRIGGER ALL ON dbo.partner_audit_logs;
  DELETE FROM dbo.partner_audit_logs WHERE createdAt < @limite;
  ENABLE TRIGGER ALL ON dbo.partner_audit_logs;
  -- repetir para contract_audit_logs e process_audit_logs, se aprovado
COMMIT;
```

**Trilha de parceiro anonimizado** (pedido do titular ou retenção): as linhas antigas ainda guardam os valores. Para
apagar só os valores e manter o "quem e quando":

```sql
BEGIN TRAN;
  DISABLE TRIGGER ALL ON dbo.partner_audit_logs;
  UPDATE l SET changes = '[{"field":"lgpd","label":"Dados pessoais","before":"(eliminado)","after":"(eliminado)"}]'
    FROM dbo.partner_audit_logs l
    JOIN dbo.partners p ON p.id = l.partnerId
   WHERE p.anonimizadoEm IS NOT NULL AND l.event <> 'ANONIMIZADO';
  ENABLE TRIGGER ALL ON dbo.partner_audit_logs;
COMMIT;
```

Depois de cada execução, o DBA registra no chamado/ata: data, quem executou, quem aprovou e as contagens. O registro de
LGPD do sistema (`lgpd_registros`) também é imutável e **não** deve ser apagado.

## Procedimento do DBA — anexos

1. Listar os contratos encerrados no prazo (a contagem está no registro de LGPD da última rodada).
2. Para cada contrato aprovado, remover o anexo pela tela do contrato (fica na trilha) **ou**, em lote, apagar os
   arquivos em `STORAGE_DIR` e rodar `apps/api/scripts/limpar-anexos-orfaos.mjs` para conferir.
3. Registrar no chamado/ata como acima.

## Ligar os prazos

1. O encarregado decide os três prazos e preenche [decisoes.md](decisoes.md).
2. O admin preenche os prazos em **Sistema → Privacidade (LGPD)** e clica em **Executar agora**.
3. Conferir no registro da mesma tela a linha da rodada com as contagens.
