/*
  Registro de erros (aderência, E5, L-12): erro inesperado da API com a referência que o
  usuário viu, para o admin consultar. Retenção feita pela aplicação (ERROS_RETENCAO_DIAS).
*/
BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[erros_registrados] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [criadoEm] DATETIME2 NOT NULL,
    [referencia] NVARCHAR(64) NOT NULL,
    [organizationId] NVARCHAR(64),
    [usuarioId] NVARCHAR(64),
    [metodo] NVARCHAR(10) NOT NULL,
    [rota] NVARCHAR(400) NOT NULL,
    [status] INT NOT NULL,
    [tipo] NVARCHAR(200) NOT NULL,
    [mensagem] NVARCHAR(2000) NOT NULL,
    [pilha] NVARCHAR(max),
    CONSTRAINT [erros_registrados_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [erros_registrados_organizationId_criadoEm_idx] ON [dbo].[erros_registrados]([organizationId], [criadoEm]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [erros_registrados_criadoEm_idx] ON [dbo].[erros_registrados]([criadoEm]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [erros_registrados_referencia_idx] ON [dbo].[erros_registrados]([referencia]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
