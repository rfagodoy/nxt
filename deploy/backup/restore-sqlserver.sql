/* Restore de um backup do Nxt — para BANCO DE TESTE (o uso mais importante deste
 * arquivo) e para a VOLTA de versão (por cima da produção, com confirmação explícita).
 *
 * "Backup que nunca foi restaurado não é backup, é esperança." Restaurar num banco
 * paralelo é a única forma de saber que o arquivo presta ANTES de precisar dele — e
 * como não toca o banco de produção, pode (e deve) rodar de tempos em tempos.
 *
 * Parâmetros (via sqlcmd -v):
 *   ARQUIVO            caminho do .bak visto pelo SQL Server
 *   ALVO               nome do banco a criar/substituir  ex.: nxt_restore_teste
 *   PRODUCAO           nome do banco de produção (o guarda-corpo abaixo o protege)
 *   PASTA              pasta dos arquivos de dados do ALVO, com separador final, ou "-"
 *                      para a pasta padrão da instância
 *   MOVER              "sim" (banco paralelo: arquivos renomeados ao lado dos da
 *                      produção) ou "nao" (volta: arquivos nos caminhos do backup)
 *   PERMITIR_PRODUCAO  "sim" só na volta de versão
 *
 * Credencial: o login de MANUTENÇÃO (nxt_migrate). Ele cria o banco paralelo (CREATE
 * ANY DATABASE) e, como dono do banco de produção, pode restaurá-lo por cima.
 *
 * Backup cifrado: abre sozinho no mesmo servidor (o certificado está no master). Em
 * outro servidor, restaure antes o certificado — ver deploy/README.md.
 *
 * Os nomes lógicos dos arquivos são LIDOS DO PRÓPRIO BACKUP (FILELISTONLY): eles mudam
 * conforme o banco foi criado em cada instalação, e um MOVE com nome errado só falha
 * na hora do desastre.
 */
SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @arquivo  NVARCHAR(512) = N'$(ARQUIVO)';
DECLARE @alvo     SYSNAME       = N'$(ALVO)';
DECLARE @producao SYSNAME       = N'$(PRODUCAO)';
DECLARE @pasta    NVARCHAR(512) = N'$(PASTA)';
DECLARE @mover    NVARCHAR(3)   = N'$(MOVER)';

/* Guarda-corpo: este script DERRUBA o banco de destino. Apontá-lo por engano para o
   banco de produção destruiria exatamente o que o backup deveria proteger. Antes só o
   nome "nxt" estava protegido; agora é o banco que a instalação usa, qualquer nome. */
IF (@alvo = @producao OR @alvo = N'nxt') AND N'$(PERMITIR_PRODUCAO)' <> N'sim'
BEGIN
  RAISERROR(N'Recusado: o alvo "%s" é o banco de produção e este script o DERRUBA antes de restaurar. Só a volta de versão passa -v PERMITIR_PRODUCAO="sim".', 16, 1, @alvo);
  RETURN;
END

DECLARE @move NVARCHAR(MAX) = N'';
IF @mover = N'sim'
BEGIN
  IF @pasta = N'-' SET @pasta = CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS NVARCHAR(512));

  DECLARE @lista TABLE (
    LogicalName NVARCHAR(128), PhysicalName NVARCHAR(260), [Type] CHAR(1), FileGroupName NVARCHAR(128),
    Size NUMERIC(20,0), MaxSize NUMERIC(20,0), FileId BIGINT, CreateLSN NUMERIC(25,0), DropLSN NUMERIC(25,0),
    UniqueId UNIQUEIDENTIFIER, ReadOnlyLSN NUMERIC(25,0), ReadWriteLSN NUMERIC(25,0), BackupSizeInBytes BIGINT,
    SourceBlockSize INT, FileGroupId INT, LogGroupGUID UNIQUEIDENTIFIER, DifferentialBaseLSN NUMERIC(25,0),
    DifferentialBaseGUID UNIQUEIDENTIFIER, IsReadOnly BIT, IsPresent BIT, TDEThumbprint VARBINARY(32),
    SnapshotUrl NVARCHAR(360)
  );
  DECLARE @fl NVARCHAR(MAX) = N'RESTORE FILELISTONLY FROM DISK = ' + N'''' + REPLACE(@arquivo, '''', '''''') + N'''';
  INSERT INTO @lista EXEC (@fl);

  SELECT @move = @move + N', MOVE N''' + REPLACE(LogicalName, '''', '''''') + N''' TO N''' + REPLACE(@pasta + @alvo, '''', '''''') +
         CASE WHEN [Type] = 'L' THEN N'_log.ldf' ELSE N'_' + CAST(FileId AS NVARCHAR(10)) + N'.mdf' END + N''''
  FROM @lista;
END

IF DB_ID(@alvo) IS NOT NULL
BEGIN
  DECLARE @drop NVARCHAR(MAX) = N'ALTER DATABASE ' + QUOTENAME(@alvo) + N' SET SINGLE_USER WITH ROLLBACK IMMEDIATE;';
  -- Na volta não se apaga o banco: o RESTORE ... REPLACE escreve por cima. No banco de
  -- teste, apagar antes deixa os arquivos com o nome que o MOVE espera.
  IF @mover = N'sim' SET @drop = @drop + N' DROP DATABASE ' + QUOTENAME(@alvo) + N';';
  EXEC (@drop);
END

DECLARE @sql NVARCHAR(MAX) =
  N'RESTORE DATABASE ' + QUOTENAME(@alvo) + N' FROM DISK = ' + N'''' + REPLACE(@arquivo, '''', '''''') + N'''' + N' WITH RECOVERY, REPLACE, STATS = 25' + @move + N';';
EXEC (@sql);

IF @mover <> N'sim'
BEGIN
  DECLARE @multi NVARCHAR(400) = N'ALTER DATABASE ' + QUOTENAME(@alvo) + N' SET MULTI_USER;';
  EXEC (@multi);
END

PRINT 'Restaurado em: ' + @alvo;
