/*
  Importação de planilha em lote, auditada e reversível (L-09, E-05; decisão do PO de
  29/11/2026: lote + desfazer).

  importacao_lotes: quem, quando, quanto tempo, arquivo (nome + SHA-256), SHA-256 das linhas
  recebidas e contagens. importacao_registros: antes e depois de cada registro gravado.

  Imutabilidade (como a trilha de auditoria):
   - importacao_registros: só inclusão (UPDATE e DELETE recusados);
   - importacao_lotes: não se apaga; do lote só mudam as colunas de CONCLUSÃO (contagens,
     concluidoEm, duracaoMs) e de DESFAZER (desfeitoEm/Por/PorId), e um lote desfeito não
     se desfaz de novo.
*/
BEGIN TRY

BEGIN TRAN;

CREATE TABLE [dbo].[importacao_lotes] (
    [id] NVARCHAR(1000) NOT NULL,
    [organizationId] NVARCHAR(1000) NOT NULL,
    [tipo] NVARCHAR(1000) NOT NULL,
    [modo] NVARCHAR(1000) NOT NULL,
    [arquivoNome] NVARCHAR(1000) NOT NULL,
    [arquivoSha256] NVARCHAR(1000) NOT NULL,
    [conteudoSha256] NVARCHAR(1000) NOT NULL,
    [autor] NVARCHAR(1000) NOT NULL,
    [autorId] NVARCHAR(1000),
    [iniciadoEm] DATETIME2 NOT NULL,
    [concluidoEm] DATETIME2,
    [duracaoMs] INT,
    [total] INT NOT NULL CONSTRAINT [importacao_lotes_total_df] DEFAULT 0,
    [criados] INT NOT NULL CONSTRAINT [importacao_lotes_criados_df] DEFAULT 0,
    [atualizados] INT NOT NULL CONSTRAINT [importacao_lotes_atualizados_df] DEFAULT 0,
    [ignorados] INT NOT NULL CONSTRAINT [importacao_lotes_ignorados_df] DEFAULT 0,
    [erros] INT NOT NULL CONSTRAINT [importacao_lotes_erros_df] DEFAULT 0,
    [desfeitoEm] DATETIME2,
    [desfeitoPor] NVARCHAR(1000),
    [desfeitoPorId] NVARCHAR(1000),
    CONSTRAINT [importacao_lotes_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ck_importacao_lotes_tipo] CHECK ([tipo] IN (N'parceiros', N'contratos')),
    CONSTRAINT [ck_importacao_lotes_modo] CHECK ([modo] IN (N'CRIAR', N'CRIAR_E_ATUALIZAR'))
);

CREATE TABLE [dbo].[importacao_registros] (
    [id] NVARCHAR(1000) NOT NULL,
    [loteId] NVARCHAR(1000) NOT NULL,
    [linha] INT NOT NULL,
    [entidadeTipo] NVARCHAR(1000) NOT NULL,
    [entidadeId] NVARCHAR(1000) NOT NULL,
    [acao] NVARCHAR(1000) NOT NULL,
    [antes] NVARCHAR(max),
    [depois] NVARCHAR(max) NOT NULL,
    [versaoDepois] DATETIME2 NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [importacao_registros_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [importacao_registros_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ck_importacao_registros_entidadeTipo] CHECK ([entidadeTipo] IN (N'CONTRATO', N'PARCEIRO')),
    CONSTRAINT [ck_importacao_registros_acao] CHECK ([acao] IN (N'CRIAR', N'ATUALIZAR'))
);

CREATE NONCLUSTERED INDEX [importacao_lotes_organizationId_iniciadoEm_idx] ON [dbo].[importacao_lotes]([organizationId], [iniciadoEm]);
CREATE NONCLUSTERED INDEX [importacao_registros_loteId_idx] ON [dbo].[importacao_registros]([loteId]);

ALTER TABLE [dbo].[importacao_lotes] ADD CONSTRAINT [importacao_lotes_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[organizations]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[importacao_registros] ADD CONSTRAINT [importacao_registros_loteId_fkey] FOREIGN KEY ([loteId]) REFERENCES [dbo].[importacao_lotes]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[tr_importacao_registros_somente_inclusao] ON [dbo].[importacao_registros]
AFTER UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted)
    THROW 51061, N''O registro da importação não pode ser alterado nem apagado.'', 1;
END');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[tr_importacao_lotes_protegido] ON [dbo].[importacao_lotes]
AFTER UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted) AND NOT EXISTS (SELECT 1 FROM inserted)
    THROW 51062, N''O lote de importação não pode ser apagado.'', 1;
  IF UPDATE([id]) OR UPDATE([organizationId]) OR UPDATE([tipo]) OR UPDATE([modo]) OR UPDATE([arquivoNome])
     OR UPDATE([arquivoSha256]) OR UPDATE([conteudoSha256]) OR UPDATE([autor]) OR UPDATE([autorId]) OR UPDATE([iniciadoEm])
    THROW 51062, N''O lote de importação não pode ser alterado: só a conclusão e o desfazer são registrados nele.'', 1;
  IF EXISTS (SELECT 1 FROM deleted d JOIN inserted i ON i.[id] = d.[id] WHERE d.[desfeitoEm] IS NOT NULL)
    THROW 51062, N''Este lote já foi desfeito e não pode ser alterado.'', 1;
END');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
