/*
  Integridade no banco (B-02, B-03, B-13).

  1. FK de organização nos cadastros que não tinham (contratos, parceiros, avisos,
     configurações, telas, empresas e unidades), com NO ACTION: organização não se apaga
     pela aplicação, e um cascade apagaria contratos e trilhas de uma vez.
  2. CHECK nos domínios fechados (situação, status, papel, natureza…): o banco recusa um
     valor que nenhuma tela sabe mostrar. Os valores legados de situação do contrato
     (PENDENTE, ATIVO, REVISAO, SUSPENSO) continuam aceitos: a leitura os converte.
  3. Número do contrato e documento do parceiro únicos POR ORGANIZAÇÃO. O índice é
     FILTRADO (só valores preenchidos): contrato em rascunho sem número e parceiro
     estrangeiro sem documento continuam podendo ser vários.
  4. Os 4 índices de FK que faltavam e os das ordenações das listas principais.

  Antes de criar as regras, a migração CONFERE os dados: se houver órfão de organização
  ou número/documento repetido, ela para com uma mensagem dizendo o que corrigir e
  NADA é alterado. Corrija os registros apontados e rode a atualização de novo.
*/
BEGIN TRY

BEGIN TRAN;

/* ── conferência dos dados ─────────────────────────────────────────────────── */
DECLARE @msg NVARCHAR(2000);

SELECT @msg = STRING_AGG(CAST(t AS NVARCHAR(MAX)), N', ')
  FROM (
    SELECT N'contracts' AS t WHERE EXISTS (SELECT 1 FROM [dbo].[contracts] x WHERE NOT EXISTS (SELECT 1 FROM [dbo].[organizations] o WHERE o.[id] = x.[organizationId]))
    UNION ALL SELECT N'partners' WHERE EXISTS (SELECT 1 FROM [dbo].[partners] x WHERE NOT EXISTS (SELECT 1 FROM [dbo].[organizations] o WHERE o.[id] = x.[organizationId]))
    UNION ALL SELECT N'notifications' WHERE EXISTS (SELECT 1 FROM [dbo].[notifications] x WHERE NOT EXISTS (SELECT 1 FROM [dbo].[organizations] o WHERE o.[id] = x.[organizationId]))
    UNION ALL SELECT N'app_settings' WHERE EXISTS (SELECT 1 FROM [dbo].[app_settings] x WHERE NOT EXISTS (SELECT 1 FROM [dbo].[organizations] o WHERE o.[id] = x.[organizationId]))
    UNION ALL SELECT N'screens' WHERE EXISTS (SELECT 1 FROM [dbo].[screens] x WHERE NOT EXISTS (SELECT 1 FROM [dbo].[organizations] o WHERE o.[id] = x.[organizationId]))
    UNION ALL SELECT N'group_companies' WHERE EXISTS (SELECT 1 FROM [dbo].[group_companies] x WHERE NOT EXISTS (SELECT 1 FROM [dbo].[organizations] o WHERE o.[id] = x.[organizationId]))
    UNION ALL SELECT N'org_units' WHERE EXISTS (SELECT 1 FROM [dbo].[org_units] x WHERE NOT EXISTS (SELECT 1 FROM [dbo].[organizations] o WHERE o.[id] = x.[organizationId]))
  ) AS orfaos;
IF @msg IS NOT NULL
BEGIN
  SET @msg = N'Há registros apontando para uma organização que não existe nas tabelas: ' + @msg + N'. Nada foi alterado.';
  THROW 51050, @msg, 1;
END;

SELECT @msg = STRING_AGG(CAST(numero AS NVARCHAR(MAX)), N', ')
  FROM (SELECT TOP 20 [numero] FROM [dbo].[contracts] WHERE [numero] <> N''
         GROUP BY [organizationId], [numero] HAVING COUNT(*) > 1 ORDER BY [numero]) AS d;
IF @msg IS NOT NULL
BEGIN
  SET @msg = N'Há contratos com o MESMO número na mesma organização: ' + @msg + N'. Dê um número diferente a cada um e rode a atualização de novo. Nada foi alterado.';
  THROW 51051, @msg, 1;
END;

SELECT @msg = STRING_AGG(CAST(documento AS NVARCHAR(MAX)), N', ')
  FROM (SELECT TOP 20 [documento] FROM [dbo].[partners] WHERE [documento] IS NOT NULL AND [documento] <> N''
         GROUP BY [organizationId], [documento] HAVING COUNT(*) > 1 ORDER BY [documento]) AS d;
IF @msg IS NOT NULL
BEGIN
  SET @msg = N'Há parceiros com o MESMO CNPJ/CPF na mesma organização: ' + @msg + N'. Junte os cadastros repetidos (ou corrija o documento) e rode a atualização de novo. Nada foi alterado.';
  THROW 51052, @msg, 1;
END;

/* ── FKs de organização (B-02) ─────────────────────────────────────────────── */
ALTER TABLE [dbo].[partners] ADD CONSTRAINT [partners_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[organizations]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[contracts] ADD CONSTRAINT [contracts_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[organizations]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[notifications] ADD CONSTRAINT [notifications_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[organizations]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[app_settings] ADD CONSTRAINT [app_settings_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[organizations]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[screens] ADD CONSTRAINT [screens_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[organizations]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[group_companies] ADD CONSTRAINT [group_companies_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[organizations]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[org_units] ADD CONSTRAINT [org_units_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[organizations]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

/* ── domínios fechados (B-03) ──────────────────────────────────────────────── */
ALTER TABLE [dbo].[contracts] ADD CONSTRAINT [ck_contracts_situacao]
  CHECK ([situacao] IN (N'EM_CADASTRO', N'VIGENTE', N'ENCERRADO', N'RESCINDIDO', N'CANCELADO', N'PENDENTE', N'ATIVO', N'REVISAO', N'SUSPENSO'));
ALTER TABLE [dbo].[contracts] ADD CONSTRAINT [ck_contracts_natureza]
  CHECK ([natureza] IS NULL OR [natureza] IN (N'', N'DESPESA', N'RECEITA', N'AMBOS'));
ALTER TABLE [dbo].[partners] ADD CONSTRAINT [ck_partners_status]
  CHECK ([status] IN (N'EM_CADASTRAMENTO', N'ATIVO', N'INATIVO'));
ALTER TABLE [dbo].[partners] ADD CONSTRAINT [ck_partners_categoria]
  CHECK ([categoria] IN (N'PJ_BR', N'PJ_EST', N'PF_BR', N'PF_EST'));
ALTER TABLE [dbo].[users] ADD CONSTRAINT [ck_users_role]
  CHECK ([role] IN (N'admin', N'user'));
ALTER TABLE [dbo].[users] ADD CONSTRAINT [ck_users_status]
  CHECK ([status] IN (N'ATIVO', N'INATIVO'));
ALTER TABLE [dbo].[process_definitions] ADD CONSTRAINT [ck_process_definitions_status]
  CHECK ([status] IN (N'DRAFT', N'ACTIVE', N'INACTIVE', N'ARCHIVED'));
ALTER TABLE [dbo].[process_definitions] ADD CONSTRAINT [ck_process_definitions_kind]
  CHECK ([kind] IN (N'CONTRATO', N'ADITIVO', N'DISTRATO', N'PARCEIRO'));
ALTER TABLE [dbo].[process_instances] ADD CONSTRAINT [ck_process_instances_status]
  CHECK ([status] IN (N'RUNNING', N'COMPLETED', N'CANCELLED', N'ERROR', N'ENDED_INCOMPLETE'));
ALTER TABLE [dbo].[workflow_tasks] ADD CONSTRAINT [ck_workflow_tasks_status]
  CHECK ([status] IN (N'PENDING', N'DONE', N'CANCELED', N'RETURNED'));
ALTER TABLE [dbo].[group_companies] ADD CONSTRAINT [ck_group_companies_status]
  CHECK ([status] IN (N'ATIVA', N'INATIVA'));
ALTER TABLE [dbo].[org_units] ADD CONSTRAINT [ck_org_units_status]
  CHECK ([status] IN (N'ATIVA', N'INATIVA'));
ALTER TABLE [dbo].[org_units] ADD CONSTRAINT [ck_org_units_natureza]
  CHECK ([natureza] IN (N'ADMINISTRATIVA', N'CENTRO_CUSTO', N'CENTRO_LUCRO'));
ALTER TABLE [dbo].[notifications] ADD CONSTRAINT [ck_notifications_severidade]
  CHECK ([severidade] IN (N'INFO', N'ALERTA', N'CRITICO'));
ALTER TABLE [dbo].[screens] ADD CONSTRAINT [ck_screens_status]
  CHECK ([status] IN (N'DRAFT', N'ACTIVE', N'ARCHIVED'));
ALTER TABLE [dbo].[screens] ADD CONSTRAINT [ck_screens_subjectType]
  CHECK ([subjectType] IN (N'FORNECEDOR', N'CONTRATO', N'GENERICA'));

/* ── unicidade por organização (B-03) ──────────────────────────────────────── */
CREATE UNIQUE NONCLUSTERED INDEX [ux_contracts_org_numero] ON [dbo].[contracts]([organizationId], [numero])
  WHERE [numero] <> N'';
CREATE UNIQUE NONCLUSTERED INDEX [ux_partners_org_documento] ON [dbo].[partners]([organizationId], [documento])
  WHERE [documento] IS NOT NULL AND [documento] <> N'';

/* ── índices de FK e das listas (B-13) ─────────────────────────────────────── */
CREATE NONCLUSTERED INDEX [process_definitions_organizationId_createdAt_idx] ON [dbo].[process_definitions]([organizationId], [createdAt]);
CREATE NONCLUSTERED INDEX [process_instances_processDefinitionId_idx] ON [dbo].[process_instances]([processDefinitionId]);
CREATE NONCLUSTERED INDEX [process_instances_startedAt_idx] ON [dbo].[process_instances]([startedAt]);
CREATE NONCLUSTERED INDEX [notifications_contractId_idx] ON [dbo].[notifications]([contractId]);
CREATE NONCLUSTERED INDEX [org_units_parentId_idx] ON [dbo].[org_units]([parentId]);
CREATE NONCLUSTERED INDEX [contracts_organizationId_createdAt_idx] ON [dbo].[contracts]([organizationId], [createdAt]);
CREATE NONCLUSTERED INDEX [partners_organizationId_createdAt_idx] ON [dbo].[partners]([organizationId], [createdAt]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
