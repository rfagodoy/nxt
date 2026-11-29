/*
  Dinheiro em decimal fixo (B-04, decisão do PO de 29/11/2026): valorTotal e valorParcela
  deixam de ser FLOAT, que acumula erro de centavos, e passam a DECIMAL(18,2).

  Os valores existentes são preservados: o ROUND(…, 2) corta só o resíduo binário do
  FLOAT (ex.: 1234.5600000000002 → 1234.56) antes da conversão — sem ele, o SQL Server
  arredondaria do mesmo jeito, mas o ROUND deixa a intenção escrita. A conferência no fim
  compara a soma antes e depois e desfaz tudo se diferir em mais de meio centavo por linha.

  Os valores DENTRO dos JSONs (pagamentos, aditivos, reajustes) não são reescritos aqui:
  a leitura aceita número antigo e texto novo, e a próxima gravação de cada contrato já
  os grava como texto decimal.
*/
BEGIN TRY

BEGIN TRAN;

DECLARE @somaAntes FLOAT = (SELECT ISNULL(SUM([valorTotal]), 0) + ISNULL(SUM([valorParcela]), 0) FROM [dbo].[contracts]);
DECLARE @linhas INT = (SELECT COUNT(*) FROM [dbo].[contracts]);

UPDATE [dbo].[contracts]
   SET [valorTotal] = ROUND([valorTotal], 2),
       [valorParcela] = ROUND([valorParcela], 2);

ALTER TABLE [dbo].[contracts] DROP CONSTRAINT [contracts_valorTotal_df];
ALTER TABLE [dbo].[contracts] ALTER COLUMN [valorTotal] DECIMAL(18,2) NOT NULL;
ALTER TABLE [dbo].[contracts] ADD CONSTRAINT [contracts_valorTotal_df] DEFAULT 0 FOR [valorTotal];
ALTER TABLE [dbo].[contracts] ALTER COLUMN [valorParcela] DECIMAL(18,2) NULL;

DECLARE @somaDepois FLOAT;
EXEC sp_executesql
  N'SELECT @s = CAST(ISNULL(SUM([valorTotal]), 0) + ISNULL(SUM([valorParcela]), 0) AS FLOAT) FROM [dbo].[contracts]',
  N'@s FLOAT OUTPUT', @s = @somaDepois OUTPUT;

IF ABS(@somaAntes - @somaDepois) > 0.005 * (@linhas + 1) * 2
  THROW 51040, N'A conversão de valorTotal/valorParcela para DECIMAL(18,2) mudou a soma dos valores. Nada foi alterado.', 1;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
