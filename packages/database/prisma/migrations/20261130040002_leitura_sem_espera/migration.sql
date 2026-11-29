/*
  Leitura que não espera gravação (E-10): liga READ_COMMITTED_SNAPSHOT.

  Com ele, uma consulta de tela lê a última versão confirmada da linha em vez de esperar
  a gravação longa terminar (uma importação de milhares de linhas, por exemplo). As
  gravações continuam se bloqueando entre si como antes; só a leitura deixa de esperar.

  SEM TRANSAÇÃO, de propósito: o SQL Server não aceita ALTER DATABASE dentro de uma
  transação. O comando é idempotente (rodar de novo não muda nada). WITH ROLLBACK
  IMMEDIATE encerra as outras sessões ABERTAS NESTE BANCO para conseguir a troca — por
  isso a atualização roda com a API parada (o instalador já para os serviços antes).
*/
IF (SELECT is_read_committed_snapshot_on FROM sys.databases WHERE name = DB_NAME()) = 0
  EXEC(N'ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE');
