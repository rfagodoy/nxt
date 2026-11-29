/* Backup COMPLETO do banco do Nxt, com verificação e, quando há certificado, cifrado.
 *
 * Este arquivo é a fonte única da rotina: os scripts .ps1 e .sh só o executam com
 * sqlcmd, para que Windows e Linux façam exatamente a mesma coisa — e para que a
 * lógica de backup possa ser lida e revisada por um DBA sem ler PowerShell.
 *
 * Parâmetros (via sqlcmd -v):
 *   BANCO        nome do banco            ex.: nxt
 *   DESTINO      pasta de destino, com separador final, VISTA PELO SQL SERVER
 *                ex.: /var/opt/mssql/backup/  ou  D:\backup\
 *   ROTULO       sufixo do arquivo, normalmente data-hora  ex.: 20260727-0930
 *   CERTIFICADO  certificado do master que cifra o arquivo (criar-certificado-backup.sql),
 *                ou "-" para não cifrar (o script de chamada registra o aviso)
 *
 * Credencial: o login de MANUTENÇÃO (nxt_migrate, dono do banco), não o da aplicação —
 * o nxt_app não tem permissão de backup, de propósito.
 *
 * Por que COMPRESSION: o arquivo cabe melhor na janela de cópia para fora da máquina.
 * O Express não comprime: lá o backup sai sem compressão em vez de falhar.
 *
 * Por que CHECKSUM + RESTORE VERIFYONLY: sem isso, corrupção só aparece no dia do
 * restore — que é o pior dia possível para descobrir.
 *
 * Por que ENCRYPTION (P-10): o .bak tem todos os dados, inclusive os pessoais; sem a
 * cifra, quem pega a cópia externa lê tudo. Sem o certificado o backup NÃO abre — ver
 * o roteiro de guarda no deploy/README.md.
 */
SET NOCOUNT ON;

DECLARE @arquivo NVARCHAR(512) = N'$(DESTINO)' + N'$(BANCO)-$(ROTULO).bak';
DECLARE @cert    SYSNAME       = N'$(CERTIFICADO)';
DECLARE @express BIT           = CASE WHEN CAST(SERVERPROPERTY('EngineEdition') AS INT) = 4 THEN 1 ELSE 0 END;
DECLARE @opcoes  NVARCHAR(MAX) = N'INIT, CHECKSUM, STATS = 25, NAME = N''Nxt - backup completo'', DESCRIPTION = N''Backup completo gerado pela rotina do Nxt''';

IF @express = 0 SET @opcoes = @opcoes + N', COMPRESSION';

IF @cert <> N'-'
BEGIN
  IF @express = 1
  BEGIN
    RAISERROR(N'SQL Server Express não cifra backup. Tire BACKUP_CERTIFICADO do backup.env (e cifre o destino da cópia externa) ou use uma edição Standard ou superior.', 16, 1);
    RETURN;
  END
  IF NOT EXISTS (SELECT 1 FROM master.sys.certificates WHERE name = @cert)
  BEGIN
    RAISERROR(N'O certificado do backup (%s) não existe no master ou este login não pode vê-lo. Rode deploy/sql/criar-certificado-backup.sql.', 16, 1, @cert);
    RETURN;
  END
  SET @opcoes = @opcoes + N', ENCRYPTION (ALGORITHM = AES_256, SERVER CERTIFICATE = ' + QUOTENAME(@cert) + N')';
END

DECLARE @sql NVARCHAR(MAX) = N'BACKUP DATABASE ' + QUOTENAME(N'$(BANCO)') + N' TO DISK = @arquivo WITH ' + @opcoes + N';';
EXEC sp_executesql @sql, N'@arquivo NVARCHAR(512)', @arquivo = @arquivo;

RESTORE VERIFYONLY
  FROM DISK = @arquivo
  WITH CHECKSUM;

PRINT 'Backup verificado: ' + @arquivo + CASE WHEN @cert <> N'-' THEN ' (cifrado com ' + @cert + ')' ELSE ' (NÃO cifrado)' END;
