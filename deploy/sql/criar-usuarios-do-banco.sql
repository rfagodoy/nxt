/* Os dois logins do Nxt no SQL Server, cada um com o mínimo que precisa (B-18).
 *
 *   nxt_app       a APLICAÇÃO. Só lê e grava dados: db_datareader + db_datawriter.
 *                 Sem DDL, sem backup, sem nada fora do banco do Nxt. É a credencial
 *                 do api.env, lido pelo serviço.
 *   nxt_migrate   a MANUTENÇÃO: migrações, seed, backup, teste de restauração e volta
 *                 de versão. Dono do banco do Nxt; na instância, só CREATE ANY
 *                 DATABASE (o teste de restauração cria um banco paralelo). Fica no
 *                 backup.env, que só Administradores/root leem — o serviço nunca a vê.
 *
 * Por que separar: com o DDL na credencial da aplicação, uma injeção de SQL ou o
 * vazamento do api.env permitia apagar tabelas e alterar o schema. E o backup rodava
 * com a credencial da aplicação, que não tem permissão de backup.
 *
 * Por que o nxt_migrate é o DONO do banco (e não só db_ddladmin + db_backupoperator):
 * a volta de versão restaura o backup POR CIMA do banco de produção, e o SQL Server só
 * deixa o dono (ou sysadmin/dbcreator) fazer isso. Ser dono vale só dentro deste
 * banco; dbcreator, que poderia apagar qualquer banco da instância, NÃO é concedido.
 *
 * A aplicação não faz DDL em execução (conferido: nenhum CREATE/ALTER fora das
 * migrações), então tirar o db_ddladmin dela não quebra nada.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * COMO USAR (como administrador da instância, uma vez; rodar de novo é seguro):
 *
 *   SQLCMDPASSWORD='<senha do sa>' sqlcmd -S SERVIDOR -U sa -C -f i:65001 -i criar-usuarios-do-banco.sql \
 *          -v BANCO="nxt" LOGIN_APP="nxt_app" SENHA_APP="<senha forte>" \
 *             LOGIN_MIGRACAO="nxt_migrate" SENHA_MIGRACAO="<outra senha forte>"
 *
 * (a senha do sa pela variável SQLCMDPASSWORD, não por -P: na linha de comando ela
 *  aparece para qualquer usuário na lista de processos; -f i:65001 lê este arquivo
 *  como UTF-8 — sem ele os acentos das mensagens viram lixo)
 *
 * Instalação antiga (só com nxt_app, que tinha db_ddladmin): rode este script; ele
 * TIRA o db_ddladmin do nxt_app e cria o nxt_migrate. Depois passe a conexão do
 * nxt_migrate ao instalador (-DatabaseUrlMigracao / --database-url-migracao).
 *
 * ⚠️ As senhas ficam no histórico do shell. Limpe o histórico depois.
 * ─────────────────────────────────────────────────────────────────────────────
 */
SET NOCOUNT ON;

DECLARE @banco      SYSNAME       = N'$(BANCO)';
DECLARE @loginApp   SYSNAME       = N'$(LOGIN_APP)';
DECLARE @senhaApp   NVARCHAR(128) = N'$(SENHA_APP)';
DECLARE @loginMigr  SYSNAME       = N'$(LOGIN_MIGRACAO)';
DECLARE @senhaMigr  NVARCHAR(128) = N'$(SENHA_MIGRACAO)';
DECLARE @sql        NVARCHAR(MAX);

IF DB_ID(@banco) IS NULL
BEGIN
  RAISERROR(N'O banco não existe. Crie-o antes (CREATE DATABASE) e rode de novo.', 16, 1);
  RETURN;
END
/* Nomes de login só com letras, números e _: eles entram em comandos montados aqui. */
IF @loginApp = N'' OR @loginMigr = N'' OR PATINDEX(N'%[^A-Za-z0-9_]%', @loginApp + @loginMigr) > 0
BEGIN
  RAISERROR(N'LOGIN_APP e LOGIN_MIGRACAO aceitam só letras, números e _.', 16, 1);
  RETURN;
END
IF @loginApp = @loginMigr
BEGIN
  RAISERROR(N'LOGIN_APP e LOGIN_MIGRACAO precisam ser diferentes: separar os dois é o objetivo deste script.', 16, 1);
  RETURN;
END

/* 1) LOGINS na instância, sem papel de servidor. CHECK_POLICY liga a política de
      senha do Windows/AD. Login que já existe NÃO tem a senha alterada. */
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = @loginApp)
BEGIN
  SET @sql = N'CREATE LOGIN ' + QUOTENAME(@loginApp) + N' WITH PASSWORD = ' + QUOTENAME(@senhaApp, '''') +
             N', CHECK_POLICY = ON, DEFAULT_DATABASE = ' + QUOTENAME(@banco) + N';';
  EXEC (@sql);
  PRINT 'Login criado: ' + @loginApp;
END
ELSE PRINT 'Login já existia (senha NÃO alterada): ' + @loginApp;

IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = @loginMigr)
BEGIN
  /* DEFAULT_DATABASE = master: restaurar por cima do banco do Nxt exige que ninguém —
     nem o próprio login — esteja conectado nele. */
  SET @sql = N'CREATE LOGIN ' + QUOTENAME(@loginMigr) + N' WITH PASSWORD = ' + QUOTENAME(@senhaMigr, '''') +
             N', CHECK_POLICY = ON, DEFAULT_DATABASE = [master];';
  EXEC (@sql);
  PRINT 'Login criado: ' + @loginMigr;
END
ELSE PRINT 'Login já existia (senha NÃO alterada): ' + @loginMigr;

/* Só para o teste de restauração criar <banco>_restore_teste. Quem cria um banco é
   dono dele (e pode apagá-lo); os outros bancos da instância ficam fora do alcance. */
SET @sql = N'GRANT CREATE ANY DATABASE TO ' + QUOTENAME(@loginMigr) + N';';
EXEC (@sql);

/* 2) Dentro do banco do Nxt. Os nomes entram já entre colchetes (QUOTENAME) e como
      texto (QUOTENAME com aspas), nunca concatenados crus. */
DECLARE @app  NVARCHAR(300) = QUOTENAME(@loginApp);
DECLARE @appT NVARCHAR(300) = QUOTENAME(@loginApp, '''');
DECLARE @mig  NVARCHAR(300) = QUOTENAME(@loginMigr);
DECLARE @migT NVARCHAR(300) = QUOTENAME(@loginMigr, '''');

SET @sql = N'USE ' + QUOTENAME(@banco) + N';
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = ' + @appT + N')
  CREATE USER ' + @app + N' FOR LOGIN ' + @app + N';
ALTER ROLE db_datareader ADD MEMBER ' + @app + N';
ALTER ROLE db_datawriter ADD MEMBER ' + @app + N';

/* Instalação antiga dava db_ddladmin à aplicação. Tira esse e qualquer outro papel
   além dos dois de dados. */
DECLARE @papel SYSNAME, @cmd NVARCHAR(400);
WHILE 1 = 1
BEGIN
  SET @papel = NULL;
  SELECT TOP 1 @papel = r.name
  FROM sys.database_role_members m
  JOIN sys.database_principals r ON r.principal_id = m.role_principal_id
  JOIN sys.database_principals u ON u.principal_id = m.member_principal_id
  WHERE u.name = ' + @appT + N' AND r.name NOT IN (N''db_datareader'', N''db_datawriter'');
  IF @papel IS NULL BREAK;
  SET @cmd = N''ALTER ROLE '' + QUOTENAME(@papel) + N'' DROP MEMBER ' + @app + N''';
  EXEC (@cmd);
  PRINT N''Papel retirado da aplicação: '' + @papel;
END

/* Manutenção: dono do banco. O dono não pode existir também como usuário comum dentro
   do banco (o SQL Server recusa), então um usuário antigo com esse nome sai antes. */
IF EXISTS (SELECT 1 FROM sys.database_principals WHERE name = ' + @migT + N' AND principal_id > 4)
  DROP USER ' + @mig + N';
ALTER AUTHORIZATION ON DATABASE::' + QUOTENAME(@banco) + N' TO ' + @mig + N';
';
EXEC (@sql);

PRINT '';
PRINT 'Pronto em [' + @banco + ']:';
PRINT '  ' + @loginApp  + ': db_datareader e db_datawriter (sem DDL, sem backup).';
PRINT '  ' + @loginMigr + ': dono do banco; na instância, só CREATE ANY DATABASE.';
PRINT '';
PRINT 'api.env    (aplicação):  sqlserver://SERVIDOR:1433;database=' + @banco + ';user=' + @loginApp + ';password=***;encrypt=true';
PRINT 'backup.env (manutenção): sqlserver://SERVIDOR:1433;database=' + @banco + ';user=' + @loginMigr + ';password=***;encrypt=true';
PRINT '';
PRINT 'Backup cifrado: rode também criar-certificado-backup.sql (ver deploy/README.md).';
