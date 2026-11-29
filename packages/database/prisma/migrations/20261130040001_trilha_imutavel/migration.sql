/*
  Trilha de auditoria imutável (L-06, decisão do PO de 29/11/2026).

  1. As trilhas de contrato, parceiro e workflow deixam de ter FK com ON DELETE CASCADE
     para o registro: o cascade apagava o histórico junto com o contrato. Sem FK, a
     trilha sobrevive ao registro (o motivo está escrito no schema.prisma, como no
     LoginEvent). A exclusão física deixou de existir na aplicação (vira Arquivar).
  2. Trigger em cada trilha que recusa UPDATE e DELETE: só se acrescenta linha. Protege
     de um defeito da aplicação e de uma chamada direta ao banco. Corrigir uma linha
     errada é acrescentar outra, não reescrever a anterior.
  3. Índice (registro, data): o histórico de cada registro é lido em ordem de data.

  Os triggers são criados por EXEC porque CREATE TRIGGER precisa ser o primeiro comando
  do seu lote.
*/
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[contract_audit_logs] DROP CONSTRAINT [contract_audit_logs_contractId_fkey];
ALTER TABLE [dbo].[partner_audit_logs] DROP CONSTRAINT [partner_audit_logs_partnerId_fkey];
ALTER TABLE [dbo].[process_audit_logs] DROP CONSTRAINT [process_audit_logs_processId_fkey];

DROP INDEX [contract_audit_logs_contractId_idx] ON [dbo].[contract_audit_logs];
DROP INDEX [partner_audit_logs_partnerId_idx] ON [dbo].[partner_audit_logs];
DROP INDEX [process_audit_logs_processId_idx] ON [dbo].[process_audit_logs];
CREATE NONCLUSTERED INDEX [contract_audit_logs_contractId_createdAt_idx] ON [dbo].[contract_audit_logs]([contractId], [createdAt]);
CREATE NONCLUSTERED INDEX [partner_audit_logs_partnerId_createdAt_idx] ON [dbo].[partner_audit_logs]([partnerId], [createdAt]);
CREATE NONCLUSTERED INDEX [process_audit_logs_processId_createdAt_idx] ON [dbo].[process_audit_logs]([processId], [createdAt]);

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[tr_contract_audit_logs_somente_inclusao] ON [dbo].[contract_audit_logs]
AFTER UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted)
    THROW 51060, N''A trilha de auditoria não pode ser alterada nem apagada.'', 1;
END');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[tr_partner_audit_logs_somente_inclusao] ON [dbo].[partner_audit_logs]
AFTER UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted)
    THROW 51060, N''A trilha de auditoria não pode ser alterada nem apagada.'', 1;
END');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[tr_process_audit_logs_somente_inclusao] ON [dbo].[process_audit_logs]
AFTER UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted)
    THROW 51060, N''A trilha de auditoria não pode ser alterada nem apagada.'', 1;
END');

EXEC(N'CREATE OR ALTER TRIGGER [dbo].[tr_login_events_somente_inclusao] ON [dbo].[login_events]
AFTER UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted)
    THROW 51060, N''A trilha de auditoria não pode ser alterada nem apagada.'', 1;
END');

/* Trilha de usuários e papéis (L-08, Etapa 2): a tabela nasce na migração 20261130020000,
   que roda antes desta. O IF deixa esta migração valer também numa base sem ela. */
IF OBJECT_ID(N'dbo.user_audit_logs', N'U') IS NOT NULL
  EXEC(N'CREATE OR ALTER TRIGGER [dbo].[tr_user_audit_logs_somente_inclusao] ON [dbo].[user_audit_logs]
AFTER UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted)
    THROW 51060, N''A trilha de auditoria não pode ser alterada nem apagada.'', 1;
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
