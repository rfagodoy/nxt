/*
  Exclusão lógica (L-04, decisão do PO de 29/11/2026): "Excluir" vira "Arquivar" para
  contrato, parceiro e workflow. Nada é apagado pela aplicação.

  - arquivadoEm / arquivadoPor / arquivadoPorId: quando e por quem foi arquivado.
  - process_definitions.statusAntesDeArquivar: para onde o workflow volta ao ser restaurado.
  - Workflows que já estavam ARCHIVED (o "excluir" antigo arquivava quando havia execuções)
    recebem arquivadoEm = updatedAt e voltam, se restaurados, como INATIVOS.
  - Índice (organização, arquivadoEm): as listas filtram os arquivados por padrão.

  O UPDATE vai por EXEC porque o SQL Server compila o lote antes de a coluna existir.
*/
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[contracts] ADD [arquivadoEm] DATETIME2 NULL, [arquivadoPor] NVARCHAR(1000) NULL, [arquivadoPorId] NVARCHAR(1000) NULL;
ALTER TABLE [dbo].[partners] ADD [arquivadoEm] DATETIME2 NULL, [arquivadoPor] NVARCHAR(1000) NULL, [arquivadoPorId] NVARCHAR(1000) NULL;
ALTER TABLE [dbo].[process_definitions] ADD [arquivadoEm] DATETIME2 NULL, [arquivadoPor] NVARCHAR(1000) NULL, [arquivadoPorId] NVARCHAR(1000) NULL,
  [statusAntesDeArquivar] NVARCHAR(1000) NULL;

EXEC(N'UPDATE [dbo].[process_definitions]
          SET [arquivadoEm] = [updatedAt], [arquivadoPor] = N''Sistema'', [statusAntesDeArquivar] = N''INACTIVE''
        WHERE [status] = N''ARCHIVED'' AND [arquivadoEm] IS NULL');

CREATE NONCLUSTERED INDEX [contracts_organizationId_arquivadoEm_idx] ON [dbo].[contracts]([organizationId], [arquivadoEm]);
CREATE NONCLUSTERED INDEX [partners_organizationId_arquivadoEm_idx] ON [dbo].[partners]([organizationId], [arquivadoEm]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
