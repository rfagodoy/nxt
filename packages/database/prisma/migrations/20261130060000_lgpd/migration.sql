/*
  LGPD (Etapa 6 da aderência, 29/11/2026).
  - users.podeVerDadosPessoais: quem pode ver CPF, RG, nascimento, contatos, endereços,
    bancos e sócios de parceiros. Nasce 0 para TODOS os usuários existentes (decisão do
    PO); o admin vê sempre, pela regra da aplicação, sem depender da marca.
  - partners.anonimizadoEm: quando os dados pessoais do parceiro foram eliminados.
  - lgpd_registros: registro das operações de LGPD, imutável por trigger. O trigger vai
    por EXEC porque o SQL Server exige CREATE TRIGGER sozinho no lote.
  - lgpd_retencao: prazos de retenção por organização, todos nulos (desligados) até a
    decisão do encarregado de dados.
*/
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[users] ADD [podeVerDadosPessoais] BIT NOT NULL CONSTRAINT [users_podeVerDadosPessoais_df] DEFAULT 0;

-- AlterTable
ALTER TABLE [dbo].[partners] ADD [anonimizadoEm] DATETIME2;

-- CreateTable
CREATE TABLE [dbo].[lgpd_registros] (
    [id] NVARCHAR(1000) NOT NULL,
    [organizationId] NVARCHAR(1000) NOT NULL,
    [tipo] NVARCHAR(1000) NOT NULL,
    [autorId] NVARCHAR(1000),
    [autorNome] NVARCHAR(1000) NOT NULL,
    [alvoTipo] NVARCHAR(1000) NOT NULL,
    [alvoId] NVARCHAR(1000),
    [detalhe] NVARCHAR(max) NOT NULL CONSTRAINT [lgpd_registros_detalhe_df] DEFAULT '{}',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [lgpd_registros_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [lgpd_registros_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[lgpd_retencao] (
    [organizationId] NVARCHAR(1000) NOT NULL,
    [parceiroInativoDias] INT,
    [trilhaDias] INT,
    [anexosDias] INT,
    [atualizadoPor] NVARCHAR(1000),
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [lgpd_retencao_pkey] PRIMARY KEY CLUSTERED ([organizationId])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [lgpd_registros_organizationId_createdAt_idx] ON [dbo].[lgpd_registros]([organizationId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [lgpd_registros_alvoTipo_alvoId_idx] ON [dbo].[lgpd_registros]([alvoTipo], [alvoId]);

-- Registro de LGPD imutável: é a prova do que foi feito; ninguém o corrige pela aplicação.
EXEC('CREATE TRIGGER [dbo].[lgpd_registros_imutavel] ON [dbo].[lgpd_registros]
INSTEAD OF UPDATE, DELETE
AS
BEGIN
  SET NOCOUNT ON;
  THROW 51060, ''O registro de LGPD não pode ser alterado nem apagado.'', 1;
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

