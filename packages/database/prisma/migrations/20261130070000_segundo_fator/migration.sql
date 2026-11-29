/*
  Segundo fator de autenticação (S-08, decisão do PO de 29/11/2026: obrigatório para
  administradores, opcional para os demais).
  - users.segundoFator*: segredo TOTP ativo e pendente (cifrados pela aplicação com
    AES-256-GCM, chave MAIL_ENCRYPTION_KEY), quando foi ativado e o último passo de 30 s
    aceito (impede reusar o mesmo código). Todos nulos: ninguém nasce com segundo fator.
  - codigos_de_recuperacao: dez por ativação, uso único, só o hash scrypt.
  - desafios_segundo_fator: o desafio do login em dois passos (5 min, uso único, só o
    hash sha256).
*/
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[users] ADD [segundoFatorAtivadoEm] DATETIME2,
[segundoFatorPendente] NVARCHAR(1000),
[segundoFatorSegredo] NVARCHAR(1000),
[segundoFatorUltimoPasso] INT;

-- CreateTable
CREATE TABLE [dbo].[codigos_de_recuperacao] (
    [id] NVARCHAR(1000) NOT NULL,
    [userId] NVARCHAR(1000) NOT NULL,
    [codigoHash] NVARCHAR(1000) NOT NULL,
    [usadoEm] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [codigos_de_recuperacao_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [codigos_de_recuperacao_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[desafios_segundo_fator] (
    [id] NVARCHAR(1000) NOT NULL,
    [userId] NVARCHAR(1000) NOT NULL,
    [tokenHash] NVARCHAR(1000) NOT NULL,
    [expiresAt] DATETIME2 NOT NULL,
    [usadoEm] DATETIME2,
    [ipAddress] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [desafios_segundo_fator_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [desafios_segundo_fator_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [desafios_segundo_fator_tokenHash_key] UNIQUE NONCLUSTERED ([tokenHash])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [codigos_de_recuperacao_userId_idx] ON [dbo].[codigos_de_recuperacao]([userId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [desafios_segundo_fator_userId_idx] ON [dbo].[desafios_segundo_fator]([userId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [desafios_segundo_fator_expiresAt_idx] ON [dbo].[desafios_segundo_fator]([expiresAt]);

-- AddForeignKey
ALTER TABLE [dbo].[codigos_de_recuperacao] ADD CONSTRAINT [codigos_de_recuperacao_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[desafios_segundo_fator] ADD CONSTRAINT [desafios_segundo_fator_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

