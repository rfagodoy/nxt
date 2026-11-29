/*
  Sessão e acesso (aderência ao padrão, etapa 2).

  - users.sessionVersion: vai no access token e é conferida a cada requisição; inativar,
    trocar a senha ou o papel incrementa e derruba as sessões na hora (S-14, S-15, S-16).
  - users.mustChangePassword: senha provisória. Decisão do PO (29/11/2026): TODOS os
    usuários existentes trocam a senha uma vez na próxima entrada, por isso o UPDATE
    marca todo mundo (S-05).
  - refresh_tokens.sessionStartedAt: início da sessão, para o teto absoluto no refresh
    (S-17). Os tokens existentes herdam a própria data de criação.
  - user_audit_logs: trilha de papel, status e redefinição de senha (L-08). Sem FK.

  Os UPDATEs vão por EXEC porque o SQL Server compila o lote antes de a coluna existir.
*/
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[refresh_tokens] ADD [sessionStartedAt] DATETIME2 NOT NULL CONSTRAINT [refresh_tokens_sessionStartedAt_df] DEFAULT CURRENT_TIMESTAMP;

EXEC('UPDATE [dbo].[refresh_tokens] SET [sessionStartedAt] = [createdAt];');

-- AlterTable
ALTER TABLE [dbo].[users] ADD [mustChangePassword] BIT NOT NULL CONSTRAINT [users_mustChangePassword_df] DEFAULT 0,
[sessionVersion] INT NOT NULL CONSTRAINT [users_sessionVersion_df] DEFAULT 0;

EXEC('UPDATE [dbo].[users] SET [mustChangePassword] = 1;');

-- CreateTable
CREATE TABLE [dbo].[user_audit_logs] (
    [id] NVARCHAR(1000) NOT NULL,
    [organizationId] NVARCHAR(1000) NOT NULL,
    [userId] NVARCHAR(1000) NOT NULL,
    [autorId] NVARCHAR(1000),
    [autor] NVARCHAR(1000) NOT NULL,
    [evento] NVARCHAR(1000) NOT NULL,
    [changes] NVARCHAR(max) NOT NULL CONSTRAINT [user_audit_logs_changes_df] DEFAULT '[]',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [user_audit_logs_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [user_audit_logs_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [user_audit_logs_organizationId_createdAt_idx] ON [dbo].[user_audit_logs]([organizationId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [user_audit_logs_userId_idx] ON [dbo].[user_audit_logs]([userId]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
