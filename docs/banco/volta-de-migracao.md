# Volta de uma migração do banco

**Para quem:** quem instala ou atualiza o Nxt (TI do cliente ou suporte).
**Quando usar:** depois de uma atualização, o sistema não funciona como antes e a causa é a mudança no banco — e não dá para esperar uma correção.

## Por que a volta é restaurar o backup

As migrações do Nxt rodam **dentro de uma transação**: se uma falha no meio, nada fica gravado pela metade. O que a transação não cobre é a migração que **termina bem e estava errada**. Para esse caso, a volta é o backup feito imediatamente antes de migrar.

Não há script de "desfazer" por migração, de propósito. Várias mudanças não têm inverso seguro: a conversão de `valorTotal`/`valorParcela` para `DECIMAL(18,2)` arredonda o resíduo do antigo `FLOAT`, os gatilhos de imutabilidade da trilha impedem apagar linhas, e um script de volta mal testado é mais perigoso que a restauração de um backup conferido.

## Antes de começar

1. **Pare a API e o web** (serviços `nxt-api` e `nxt-web`), para ninguém gravar durante a volta.
2. Localize o backup **pré-migração**. O instalador grava um antes de aplicar migrações pendentes (pasta de backups configurada na instalação; o nome traz data e hora). Confira que a data é de **antes** da atualização.
3. Anote o que foi gravado no sistema **depois** da atualização: isso será perdido com a restauração e terá de ser lançado de novo.
4. Tenha à mão o pacote da **versão anterior** do Nxt: o banco restaurado só funciona com o código daquela versão (a API recusa subir com migração pendente ou desconhecida).

## Passo a passo

1. Confira o backup antes de usar:

   ```sql
   RESTORE VERIFYONLY FROM DISK = N'<caminho do backup pré-migração>.bak' WITH CHECKSUM;
   ```

2. Restaure sobre o banco do Nxt (com um usuário que tenha permissão de restauração):

   ```sql
   ALTER DATABASE [<banco do Nxt>] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
   RESTORE DATABASE [<banco do Nxt>] FROM DISK = N'<caminho do backup pré-migração>.bak'
     WITH REPLACE, CHECKSUM;
   ALTER DATABASE [<banco do Nxt>] SET MULTI_USER;
   ```

   Se o login da aplicação (`nxt_app`) não existir mais no servidor, recrie-o com `deploy/sql/criar-usuario-aplicacao.sql`.

3. Reinstale a **versão anterior** do Nxt (o mesmo instalador, apontando para o pacote anterior).
4. Suba os serviços e confira:
   - `GET /api/health` responde `ok`;
   - `npm run db:status` (ou o diagnóstico do administrador) não acusa migração pendente;
   - entre no sistema e abra um contrato e um parceiro.
5. Registre a volta em `docs/incidentes.md`: quando, qual versão, o motivo e o que precisou ser relançado.

## Migração que parou no meio

Se a atualização parou com erro de migração (por exemplo, `20261130040003_integridade` encontrou contratos com o mesmo número), **nada daquela migração foi gravado**: a transação desfez tudo. Não restaure o backup nesse caso.

1. Leia a mensagem: ela diz o que corrigir (os números ou documentos repetidos, ou a tabela com registros órfãos).
2. Corrija os dados pela própria tela do Nxt na versão anterior, ou com o suporte.
3. Marque a migração como desfeita e rode a atualização de novo:

   ```
   npx prisma migrate resolve --rolled-back <nome da migração> --schema packages/database/prisma/schema.prisma
   ```

## Migrações da Etapa 4 da aderência (3.0.0)

| Migração | O que muda | Observação para a volta |
|---|---|---|
| `20261130040000_dinheiro_decimal` | `valorTotal`/`valorParcela` de `FLOAT` para `DECIMAL(18,2)` | Confere a soma antes e depois; arredonda só o resíduo binário |
| `20261130040001_trilha_imutavel` | Trilhas sem FK com cascade; gatilhos que recusam UPDATE/DELETE | Depois dela, linhas da trilha não podem ser apagadas nem pelo banco |
| `20261130040002_leitura_sem_espera` | Liga `READ_COMMITTED_SNAPSHOT` | Roda **sem** transação (o SQL Server exige); idempotente |
| `20261130040003_integridade` | FKs de organização, CHECK, unicidade de número/documento, índices | Para sozinha, sem gravar nada, se houver dados repetidos ou órfãos |
| `20261130040004_arquivamento` | Colunas de arquivamento em contrato, parceiro e workflow | Workflows já arquivados recebem a data de arquivamento |
| `20261130040005_importacao_em_lote` | Tabelas do lote de importação, com gatilhos | — |
