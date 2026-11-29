/* Certificado que CIFRA os backups do Nxt (P-10).
 *
 * O .bak tem todos os dados do sistema, inclusive os pessoais. Comprimido não é
 * cifrado: quem pega o arquivo (na cópia externa, num disco descartado, num
 * compartilhamento mal configurado) lê tudo. Com BACKUP ... WITH ENCRYPTION, o arquivo
 * só abre num SQL Server que tenha este certificado COM a chave privada.
 *
 * ⚠️ A CONTRAPARTIDA, que não tem volta: sem o certificado, o backup cifrado é
 *    IRRECUPERÁVEL. Perder o servidor sem ter guardado o certificado fora dele é perder
 *    todos os backups junto. Por isso este script já exporta o certificado e a chave
 *    privada — e o roteiro de guarda (deploy/README.md, "Backup cifrado") manda tirá-los
 *    do servidor no mesmo dia.
 *
 * O que faz (rodar uma vez, como administrador da instância; rodar de novo é seguro):
 *   1. Chave mestra do banco master, se ainda não existe (protege a chave privada).
 *   2. O certificado, se ainda não existe.
 *   3. Permissão para o login de manutenção usar o certificado no BACKUP.
 *   4. Exporta certificado (.cer) e chave privada (.pvk, cifrada com SENHA_DA_COPIA)
 *      para PASTA — vista pelo SERVIÇO do SQL Server.
 *
 * Uso:
 *   SQLCMDPASSWORD='<senha do sa>' sqlcmd -S SERVIDOR -U sa -C -f i:65001 -i criar-certificado-backup.sql \
 *     -v CERTIFICADO="NxtBackup" LOGIN_MIGRACAO="nxt_migrate" \
 *        SENHA_CHAVE_MESTRA="<senha forte>" PASTA="D:\guarda\" SENHA_DA_COPIA="<outra senha forte>"
 *
 * Depois: BACKUP_CERTIFICADO=NxtBackup no backup.env (o instalador grava com
 * -CertificadoBackup / --certificado-backup).
 *
 * Edição: SQL Server Express não cifra backup — o script avisa e para.
 */
SET NOCOUNT ON;

DECLARE @cert   SYSNAME       = N'$(CERTIFICADO)';
DECLARE @login  SYSNAME       = N'$(LOGIN_MIGRACAO)';
DECLARE @senhaM NVARCHAR(128) = N'$(SENHA_CHAVE_MESTRA)';
DECLARE @pasta  NVARCHAR(400) = N'$(PASTA)';
DECLARE @senhaC NVARCHAR(128) = N'$(SENHA_DA_COPIA)';
DECLARE @sql    NVARCHAR(MAX);

IF CAST(SERVERPROPERTY('EngineEdition') AS INT) = 4
BEGIN
  RAISERROR(N'SQL Server Express não cifra backup. Use Standard ou superior, ou guarde a cópia externa num destino cifrado (ex.: BitLocker/LUKS).', 16, 1);
  RETURN;
END
IF PATINDEX(N'%[^A-Za-z0-9_]%', @cert + @login) > 0 OR @cert = N'' OR @login = N''
BEGIN
  RAISERROR(N'CERTIFICADO e LOGIN_MIGRACAO aceitam só letras, números e _.', 16, 1);
  RETURN;
END
IF RIGHT(@pasta, 1) NOT IN (N'\', N'/')
BEGIN
  RAISERROR(N'PASTA precisa terminar com o separador (\ ou /).', 16, 1);
  RETURN;
END
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = @login)
BEGIN
  RAISERROR(N'O login de manutenção não existe. Rode antes criar-usuarios-do-banco.sql.', 16, 1);
  RETURN;
END

USE master;

IF NOT EXISTS (SELECT 1 FROM sys.symmetric_keys WHERE name = N'##MS_DatabaseMasterKey##')
BEGIN
  SET @sql = N'CREATE MASTER KEY ENCRYPTION BY PASSWORD = ' + QUOTENAME(@senhaM, '''') + N';';
  EXEC (@sql);
  PRINT 'Chave mestra do master criada.';
END
ELSE PRINT 'Chave mestra do master já existia.';

IF NOT EXISTS (SELECT 1 FROM sys.certificates WHERE name = @cert)
BEGIN
  -- Validade de 10 anos. O SQL Server cifra com certificado vencido (só avisa), mas a
  -- data serve de lembrete para trocar; e um backup antigo continua abrindo com ele.
  SET @sql = N'CREATE CERTIFICATE ' + QUOTENAME(@cert) +
             N' WITH SUBJECT = N''Nxt - cifra dos backups'', EXPIRY_DATE = ''' +
             CONVERT(NVARCHAR(10), DATEADD(YEAR, 10, GETDATE()), 120) + N''';';
  EXEC (@sql);
  PRINT 'Certificado criado: ' + @cert;
END
ELSE PRINT 'Certificado já existia: ' + @cert;

-- BACKUP ... WITH ENCRYPTION exige VIEW DEFINITION no certificado.
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = @login)
BEGIN
  SET @sql = N'CREATE USER ' + QUOTENAME(@login) + N' FOR LOGIN ' + QUOTENAME(@login) + N';';
  EXEC (@sql);
END
SET @sql = N'GRANT VIEW DEFINITION ON CERTIFICATE::' + QUOTENAME(@cert) + N' TO ' + QUOTENAME(@login) + N';';
EXEC (@sql);
PRINT 'Login ' + @login + ' pode cifrar backups com ' + @cert + '.';

-- Cópia para guardar FORA do servidor. Nome com data: rodar de novo não sobrescreve.
DECLARE @base NVARCHAR(500) = @pasta + @cert + N'-' + CONVERT(NVARCHAR(8), GETDATE(), 112) + N'-' + REPLACE(CONVERT(NVARCHAR(8), GETDATE(), 108), ':', '');
SET @sql = N'BACKUP CERTIFICATE ' + QUOTENAME(@cert) + N' TO FILE = ' + N'''' + REPLACE(@base + N'.cer', '''', '''''') + N'''' +
           N' WITH PRIVATE KEY (FILE = ' + N'''' + REPLACE(@base + N'.pvk', '''', '''''') + N'''' +
           N', ENCRYPTION BY PASSWORD = ' + QUOTENAME(@senhaC, '''') + N');';
EXEC (@sql);

PRINT '';
PRINT 'Exportados: ' + @base + '.cer e ' + @base + '.pvk';
PRINT 'AGORA: copie os dois arquivos e a SENHA_DA_COPIA para um cofre FORA deste servidor,';
PRINT 'confira que abrem (deploy/README.md, "Backup cifrado") e apague os arquivos daqui.';
PRINT 'Sem eles, um backup cifrado não abre em nenhum outro servidor.';
