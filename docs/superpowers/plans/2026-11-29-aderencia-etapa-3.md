# Aderência — Etapa 3: instalação, atualização e backup — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os itens da Etapa 3 de `docs/ANALISE-DE-ADERENCIA.md`: D-07 (conta de serviço mínima), D-08 (pasta só admin altera), B-08 + D-09 (backup antes de migrar, versão anterior guardada e volta), D-16 (serviços do web em 127.0.0.1), R-04 (SHA-256 do WinSW), B-18 (`nxt_app` só dados, `nxt_migrate` DDL e backup), B-14 (backup com a credencial certa e aviso de falha), B-15 (restauração executada e registrada), B-19 (cópia fora do servidor obrigatória em produção), P-10 (backup cifrado), L-02 (retenção de log), D-11 (verificação objetiva) e D-10 (roteiro de teste na VM).

**Architecture:** A lógica que dá para testar sai dos instaladores para dois arquivos de funções — `deploy/windows/nxt-comum.ps1` (dot-source) e `deploy/linux/nxt-comum.sh` (source) — com testes próprios em `deploy/*/testes/`, executados por `tools/testar-deploy.mjs` (que também confere a sintaxe de todo `.ps1` com o parser do PowerShell e de todo `.sh` com `bash -n`). Os instaladores, o backup, a volta e a verificação só orquestram. A aplicação continua lendo a configuração de `config\api.env` / `/etc/nxt/api.env`; o que é credencial de manutenção (migração e backup) passa para um arquivo separado, `backup.env`, legível só por administradores/root.

**Tech Stack:** Windows PowerShell 5.1 (Windows Server), WinSW 2.12.0, `icacls`, `sc.exe`, Agendador de Tarefas, Event Log; bash, systemd, journald, cron; SQL Server 2019+ (`sqlcmd`), Prisma CLI; Node 20.6+ (`--env-file`).

**Spec:** `docs/ANALISE-DE-ADERENCIA.md` (itens citados + "Decisões do PO" + "Definições para a execução"); roteiro e donos em `docs/superpowers/plans/2026-11-29-aderencia-roteiro.md` ("Execução paralela").

## Achados que mudam o desenho (lidos no código antes do plano)

1. **O WinSW 2.x não tem `<envfile>`** (conferido no `sample-allOptions.xml` das versões 2.12.0 e 2.14.0): os serviços do Windows sobem **sem** o `api.env`. A API passa a ler o arquivo com `node --env-file=...` (Node 20.6+) e o XML do web recebe as variáveis (que não são segredo) como `<env>`, gerado a partir do `web.env` pelo instalador.
2. **`RandomNumberGenerator::Fill` não existe no .NET Framework** do PowerShell 5.1: a geração de segredo do instalador Windows quebra no Windows Server. Troca por `RNGCryptoServiceProvider`.
3. **O instalador não para os serviços antes de copiar**: o `robocopy /MIR` esbarra nos arquivos em uso (o motor do Prisma é uma DLL carregada).
4. **Uma atualização sem `-BackupCopiaPara` apaga a cópia externa já agendada** (o agendamento é reescrito sem o parâmetro). O destino passa a ficar guardado em `backup.env`.
5. **`sqlcmd -S host:1433` não é a sintaxe do sqlcmd** (`host,1433`), e a senha ia na linha de comando (visível na lista de processos). Passa a ir por `SQLCMDPASSWORD`.
6. **`prisma` é `devDependency`**: no pacote só com dependências de produção (E7) o `npx prisma` tentaria baixar da internet. O instalador chama o CLI local (`node_modules/prisma/build/index.js`) e recusa a origem sem ele, com mensagem. Nota para a E7 levar o CLI no pacote.
7. **O guarda-corpo do `restore-sqlserver.sql` só protege o banco chamado `nxt`.** Passa a receber o nome do banco de produção.
8. **`/api/health` não informa a versão** (de propósito: a versão está no diagnóstico só de admin). A conferência de versão depois de subir usa o `package.json` instalado; a espera usa o `/api/health` e a página do web.

## Global Constraints

- Branch `aderencia-e3` (worktree `C:\sistemas\nxt-ad-e3`); um commit por tarefa, `tipo(escopo): o quê (códigos)`, com `Co-Authored-By`.
- Só arquivos da E3: `deploy/windows/*`, `deploy/linux/*`, `deploy/backup/*`, `deploy/sql/*`, seções do `deploy/README.md` fora do nginx, arquivos novos em `deploy/` e `tools/testar-deploy.mjs`. **Não** mexer em `deploy/nginx/nxt.conf`, na seção do nginx do README, em `tools/check-deploy-scripts.mjs`, em `CHANGELOG.md`, versões ou `docs/ANALISE-DE-ADERENCIA.md`.
- A E1 reprova `NEXT_PUBLIC_API_URL` escrito em `deploy/**`: os scripts removem do `web.env` **toda** chave `NEXT_PUBLIC_*` (são de build, não valem em execução) sem escrever o nome literal.
- Todo `.ps1` com BOM UTF-8 e compatível com PowerShell 5.1 (sem `??`, `?:`, `&&`, `::Fill`); todo `.sh` com LF. `node tools/check-deploy-scripts.mjs` e `node tools/testar-deploy.mjs` verdes antes de cada commit.
- Nenhum segredo em log, teste ou commit; scripts nunca imprimem valor de `.env` (a única exceção é a senha inicial do admin, mostrada uma vez no fim da 1ª instalação, com o aviso de troca).
- Não instalar serviço nem mudar permissão desta máquina. SQL testado num container descartável (`nxt-e3-sql`), removido no fim.

## Review Focus

1. Instalar por cima de uma versão **maior** → recusa antes de parar qualquer serviço. (Teste de `Comparar-Versao`/`comparar_versao`, Tarefa 1; uso na Tarefa 7.)
2. Backup antes de migrar falhando → nada é copiado nem migrado e os serviços antigos voltam a subir. (Tarefa 7, roteiro da VM.)
3. `C:\nxt` sem herança: nenhum `Usuários`/`Usuários autenticados`/`Todos`; contas dos serviços só leitura e execução, escrita só em `logs`, `storage` e `apps\web\.next\cache`; `backup` e `config\backup.env` sem as contas dos serviços. (Teste de `Regras-DeAcl`, Tarefa 4.)
4. `nxt_app` sem `db_ddladmin` (inclusive numa instalação antiga, em que o script remove o papel); `nxt_migrate` dono do banco, sem papel de servidor além de `CREATE ANY DATABASE`. (Tarefa 5, testado no container.)
5. Backup cifrado restaurável no mesmo servidor e **irrecuperável sem o certificado** — o roteiro de guarda diz isso com todas as letras. (Tarefa 5.)

---

### Task 1: Funções comuns testáveis, web.env com `NXT_API_URL` e web em 127.0.0.1 (D-16)

**Files:**
- Create: `deploy/windows/nxt-comum.ps1`, `deploy/windows/testes/nxt-comum.testes.ps1`
- Create: `deploy/linux/nxt-comum.sh`, `deploy/linux/testes/nxt-comum.testes.sh`
- Create: `tools/testar-deploy.mjs`
- Modify: `deploy/windows/install-nxt.ps1` (usa as funções; `web.env`), `deploy/linux/install-nxt.sh` (idem)
- Modify: `deploy/windows/nxt-web.xml`, `deploy/linux/nxt-web.service` (`-H 127.0.0.1`)

**Interfaces (PowerShell; o bash tem as mesmas em `snake_case`):**
- `Comparar-Versao([string]$a, [string]$b): int` — -1/0/1; aceita `v` na frente e sufixo `-codinome`; lança se não for `X.Y.Z`.
- `Ler-VersaoDaPasta([string]$pasta): string|null` — `version` do `package.json`.
- `Ler-Env([string]$caminho): hashtable` e `Linhas-DoEnv([hashtable]): string[]` (ordenadas); `Gravar-Env($caminho, $mapa)` grava UTF-8 **sem BOM** (o `--env-file` do Node leria o BOM como parte do primeiro nome).
- `Ajustar-WebEnv([hashtable]$web, [string]$portaApi): string[]` — `NODE_ENV=production`, `PORT` (preserva), `NXT_API_URL=http://127.0.0.1:<portaApi>`, remove toda chave `NEXT_PUBLIC_*` e devolve as removidas.
- `Novo-Segredo(): string` — 48 bytes de `RNGCryptoServiceProvider` em base64.
- `tools/testar-deploy.mjs`: roda `[Parser]::ParseFile` em todo `deploy/**/*.ps1`, `bash -n` em todo `.sh`, e os testes `deploy/windows/testes/*.testes.ps1` (via `powershell.exe`, se houver) e `deploy/linux/testes/*.testes.sh` (via `bash`, se houver). Termina com 1 se algo falhar.

- [ ] **Step 1: Write the failing test** — `nxt-comum.testes.ps1` (asserções próprias, sem Pester): `Comparar-Versao '2.3.0' '3.0.0'` → -1; `'v3.0.0-codd' '3.0.0'` → 0; `'3.0.10' '3.0.9'` → 1; `'abc'` lança. `Ajustar-WebEnv @{ NEXT_PUBLIC_X='a'; PORT='3100' } '3005'` → `NXT_API_URL = http://127.0.0.1:3005`, `PORT = 3100`, sem chave `NEXT_PUBLIC_*`, devolve `NEXT_PUBLIC_X`. `Gravar-Env` + `Ler-Env` ida e volta, primeiro byte do arquivo ≠ `0xEF`. `Novo-Segredo` → 64 caracteres base64, duas chamadas diferentes. Os mesmos casos no `.sh`.
- [ ] **Step 2:** `node tools/testar-deploy.mjs` → FAIL (arquivos de funções não existem).
- [ ] **Step 3: Implement** as funções; os instaladores fazem dot-source/source e passam a gravar o `web.env` com `Ajustar-WebEnv` (o do Linux deixa de reescrever o arquivo inteiro: preserva o que o cliente acrescentou). `nxt-web.xml`: `/c npm run start -- -H 127.0.0.1`; `nxt-web.service`: `ExecStart=/usr/bin/npm run start -- -H 127.0.0.1`. Troca do `Fill` (achado 2).
- [ ] **Step 4:** `node tools/testar-deploy.mjs` e `node tools/check-deploy-scripts.mjs` → PASS.
- [ ] **Step 5: Commit** `fix(deploy): web.env com NXT_API_URL e web ouvindo só em 127.0.0.1 (D-16)`

### Task 2: WinSW conferido por SHA-256 antes de usar (R-04)

**Files:**
- Modify: `deploy/windows/nxt-comum.ps1` (`$WINSW_CONFIAVEIS`, `Conferir-Sha256`), `deploy/windows/install-services.ps1`, `deploy/windows/testes/nxt-comum.testes.ps1`

**Interfaces:**
- `$WINSW_CONFIAVEIS`: hashtable `sha256 → 'WinSW-x64.exe 2.12.0' | 'WinSW.NET461.exe 2.12.0'` (hashes calculados do download oficial da v2.12.0).
- `Conferir-Sha256([string]$arquivo, [hashtable]$permitidos): string|null` — devolve o nome conhecido ou `$null`.

- [ ] **Step 1: Write the failing test**: arquivo temporário com `abc` + tabela `{ sha256('abc') → 'teste' }` → `'teste'`; com outro conteúdo → `$null`; `$WINSW_CONFIAVEIS` tem as duas entradas e só hashes de 64 hex.
- [ ] **Step 2:** `node tools/testar-deploy.mjs` → FAIL.
- [ ] **Step 3: Implement**: `install-services.ps1` confere o `WinSW.exe` **antes** de copiar; diferente → `throw` com o hash encontrado, o esperado e o link da v2.12.0. O `.exe` já copiado em `services\` também é conferido a cada instalação.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `fix(deploy): WinSW só é usado com SHA-256 conhecido (R-04)`

### Task 3: Serviços do Windows com conta virtual e configuração que chega de fato (D-07, L-02 Windows)

**Files:**
- Modify: `deploy/windows/nxt-api.xml`, `deploy/windows/nxt-web.xml` (viram modelos com `@RAIZ@` e `<!-- @ENV@ -->`), `deploy/windows/install-services.ps1`, `deploy/windows/nxt-comum.ps1`, testes

**Interfaces:**
- `Montar-XmlDoServico([string]$modelo, [string]$raiz, [hashtable]$variaveis): string` — troca `@RAIZ@`, põe um `<env name=… value=…/>` (com escape de XML) por variável no lugar de `<!-- @ENV@ -->`.
- `$CONTA_DO_SERVICO = @{ 'nxt-api' = 'NT SERVICE\nxt-api'; 'nxt-web' = 'NT SERVICE\nxt-web' }`.

- [ ] **Step 1: Write the failing test**: modelo do web com raiz `D:\apps\nxt` e `@{ NXT_API_URL='http://127.0.0.1:3001'; X='a&b' }` → contém `D:\apps\nxt\apps\web`, `-H 127.0.0.1`, `value="a&amp;b"`, não contém `@RAIZ@`; o modelo da API contém `--env-file=` e nenhum `<env` de segredo; os dois têm `<keepFiles>90</keepFiles>`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement**: API com `<arguments>--env-file="@RAIZ@\config\api.env" dist\apps\api\src\main</arguments>` (achado 1); web com `<env>` gerado do `web.env` e `NEXT_TELEMETRY_DISABLED=1`; `install-services.ps1` grava o XML montado, registra e troca a conta com `sc.exe config <svc> obj= "NT SERVICE\<svc>"`, conferindo depois o `StartName` (`Get-CimInstance Win32_Service`); retenção de log em 90 dias (padrão 4.1). O instalador exige Node 20.6+.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `fix(deploy): serviços do Windows com conta virtual e configuração lida de fato (D-07, L-02)`

### Task 4: Pasta do sistema alterável só por administrador (D-08)

**Files:**
- Modify: `deploy/windows/nxt-comum.ps1` (`Regras-DeAcl`, `Aplicar-Acl`), `deploy/windows/install-nxt.ps1`, testes
- Modify: `deploy/linux/install-nxt.sh`, `deploy/linux/nxt-web.service` (`ReadWritePaths` do cache do Next)

**Interfaces:**
- `Regras-DeAcl([string]$raiz, [string[]]$contasSql): object[]` — lista de `@{ Caminho; Cortar=[bool]; Conceder=[string[]] }`, pura, na ordem de aplicação: raiz (Administradores `*S-1-5-32-544` e SYSTEM `*S-1-5-18` controle total; contas dos serviços `RX`, herança cortada), `logs` (+`M` para as duas contas), `storage` (+`M` só API), `apps\web\.next\cache` (+`M` só web), `backup` (herança cortada; Administradores, SYSTEM e as contas do SQL Server local `M`), `config` (herança cortada; só Administradores e SYSTEM), `config\api.env` (+`R` API), `config\web.env` (+`R` web).
- `Aplicar-Acl($regras)` — `icacls` com `/inheritance:r /grant:r` e, na raiz, `icacls <raiz>\* /reset /T /C /Q` para tirar ACL explícita antiga dos filhos.
- `Contas-DoSqlServerLocal(): string[]` — `StartName` dos serviços `MSSQLSERVER`/`MSSQL$*` desta máquina (quem grava o `.bak`).

- [ ] **Step 1: Write the failing test**: nenhuma regra concede a `Users`, `Authenticated Users`, `Everyone` ou aos SIDs `S-1-5-32-545`, `S-1-5-11`, `S-1-1-0`; a raiz dá só `RX` às contas dos serviços; `M` aparece só em `logs`, `storage`, `.next\cache` e `backup`; `backup` e `config` cortam a herança e não citam `NT SERVICE\nxt-*`; com `contasSql=@('NT SERVICE\MSSQLSERVER')` ela aparece só em `backup`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement**: o instalador aplica as regras **depois** de registrar os serviços (o `icacls` só resolve `NT SERVICE\nxt-api` quando o serviço existe) e depois de gravar os `.env`; com `-PularServicos` aplica sem as contas e avisa. Linux: aplicação `root:root` sem escrita para grupo/outros, `storage` e `.next/cache` `nxt:nxt 750`, `logs` `root 750`, `backup` `root 700` (ou `root:mssql 770` com SQL Server local), `/etc/nxt` `root:nxt 750`, `backup.env` `600 root`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `fix(deploy): pasta do sistema alterável só por administrador (D-08)`

### Task 5: Banco com dois logins, backup cifrado e com a credencial certa, aviso de falha, restauração registrada (B-18, B-14, B-15, P-10)

**Files:**
- Rename/Modify: `deploy/sql/criar-usuario-aplicacao.sql` → `deploy/sql/criar-usuarios-do-banco.sql`
- Create: `deploy/sql/criar-certificado-backup.sql`
- Modify: `deploy/backup/backup-sqlserver.sql`, `restore-sqlserver.sql`, `backup-nxt.ps1`, `backup-nxt.sh`, `test-restore.ps1`, `test-restore.sh`, `agendar-backup.ps1`, `agendar-backup.sh`
- Modify: `nxt-comum.ps1` / `nxt-comum.sh` (`Ler-ConexaoSql`, `Gravar-Estado`), testes

**Interfaces:**
- `Ler-ConexaoSql([string]$url): hashtable` — `Servidor` no formato do sqlcmd (`host,porta`), `Banco`, `Usuario` (`user` ou `username`), `Senha` (tira `{}` do Prisma).
- `Gravar-Estado([string]$arquivo, [string]$resultado, [string]$mensagem, [hashtable]$extra)` — JSON `{ resultado: 'ok'|'aviso'|'falha', quando, mensagem, ... }`, sem senha.
- `config\backup.env` / `/etc/nxt/backup.env`: `DATABASE_URL_MIGRACAO`, `BACKUP_COPIA_PARA`, `BACKUP_SEM_COPIA_EXTERNA`, `BACKUP_CERTIFICADO`, `BACKUP_DIAS`.
- SQL: `criar-usuarios-do-banco.sql -v BANCO LOGIN_APP SENHA_APP LOGIN_MIGRACAO SENHA_MIGRACAO`; `criar-certificado-backup.sql -v CERTIFICADO LOGIN_MIGRACAO SENHA_CHAVE_MESTRA PASTA SENHA_DA_COPIA`; `backup-sqlserver.sql -v … CERTIFICADO` (`-` = sem cifra); `restore-sqlserver.sql -v … PRODUCAO MOVER PERMITIR_PRODUCAO`.

- [ ] **Step 1: Write the failing test**: `Ler-ConexaoSql 'sqlserver://srv:1433;database=nxt;user=nxt_migrate;password={a;b}'` → `srv,1433`, `nxt`, `nxt_migrate`, `a;b`; `'sqlserver://srv\INST;database=x;username=u;password=p'` → `srv\INST`, `u`; `Gravar-Estado` grava JSON legível com `resultado` e sem a chave `senha`. Os mesmos casos no `.sh`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement**:
  - `nxt_app`: `db_datareader` + `db_datawriter`; o script **remove** `db_ddladmin` de instalação antiga. `nxt_migrate`: dono do banco (`ALTER AUTHORIZATION`), `DEFAULT_DATABASE = master`, `GRANT CREATE ANY DATABASE` (só para o teste de restauração criar o banco paralelo). A aplicação não faz DDL em execução (conferido: nenhum `CREATE/ALTER` fora das migrações).
  - Certificado: chave mestra em `master`, `CREATE CERTIFICATE`, `VIEW DEFINITION` para o `nxt_migrate`, `BACKUP CERTIFICATE … WITH PRIVATE KEY` para a pasta indicada.
  - `backup-sqlserver.sql`: `ENCRYPTION (ALGORITHM = AES_256, SERVER CERTIFICATE = …)` quando há certificado; `COMPRESSION` só fora do Express.
  - `restore-sqlserver.sql`: recusa `ALVO = PRODUCAO` sem `PERMITIR_PRODUCAO=sim`; pasta de dados padrão do servidor quando `PASTA = -`; `MOVER=nao` para a volta.
  - `backup-nxt` e `test-restore`: leem `backup.env` (cai no `api.env` antigo com aviso), senha por `SQLCMDPASSWORD`, `-Motivo` no nome do arquivo, estado em `logs\backup-estado.json` / `restore-estado.json`, Event Log (`Application`, fonte `nxt-backup`) ou `logger -t nxt-backup` em sucesso e falha; o resultado do teste de restauração vai também para `logs\restore-teste-registro.csv` (B-15).
  - `agendar-backup` cria a fonte do Event Log e passa só `-Config backup.env` (o resto vem do arquivo).
  - Testar os `.sql` no container `nxt-e3-sql`: criar os dois logins, confirmar `nxt_app` sem DDL, backup cifrado como `nxt_migrate`, teste de restauração como `nxt_migrate`, restauração por cima da produção como `nxt_migrate`.
- [ ] **Step 4:** PASS (testes + container).
- [ ] **Step 5: Commit** `fix(deploy): banco com login de migração, backup cifrado e aviso de falha (B-18, B-14, B-15, P-10)`

### Task 6: Cópia fora do servidor obrigatória em produção (B-19)

**Files:**
- Modify: `nxt-comum.ps1` / `nxt-comum.sh` (`Decidir-CopiaExterna`), `install-nxt.ps1`, `install-nxt.sh`, testes

**Interfaces:**
- `Decidir-CopiaExterna([string]$parametro, [string]$guardado, [bool]$semCopia): hashtable` — `@{ CopiaPara; SemCopia }`; parâmetro vence o guardado; sem nenhum dos dois e sem `-SemCopiaExterna` → lança com a mensagem de produção.

- [ ] **Step 1: Write the failing test**: (`''`, `'\\nas\x'`, false) → `\\nas\x` (preserva o guardado — achado 4); (`'\\a'`, `'\\b'`, false) → `\\a`; (`''`, `''`, true) → `SemCopia = true`; (`''`, `''`, false) → lança.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement** nos instaladores (`-BackupCopiaPara` / `-SemCopiaExterna`; `--backup-copia-para` / `--sem-copia-externa`), gravando a decisão no `backup.env`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `fix(deploy): cópia do backup fora do servidor obrigatória em produção (B-19)`

### Task 7: Atualização com backup antes, versão anterior, espera do health e volta (B-08, D-09)

**Files:**
- Modify: `deploy/windows/install-nxt.ps1`, `deploy/linux/install-nxt.sh`, `nxt-comum.*`, testes
- Create: `deploy/windows/voltar-versao.ps1`, `deploy/linux/voltar-versao.sh`

**Interfaces:**
- `Validar-Origem([string]$pasta): string[]` — problemas da origem (sem build da API/web, sem `package.json` com versão, sem `node_modules\prisma`); aceita a pasta construída e a pasta do pacote da E7 (mesmo layout).
- `Aguardar-Resposta([string]$url, [int]$segundos, [scriptblock]$Consultar): bool` — repete até 2xx/3xx ou estourar o prazo; `Consultar` injetável para teste.
- `Separar-SenhaDoSeed([string[]]$linhas): @{ Bloco; Resto }` — o seed da E2 gera a senha quando `ADMIN_PASSWORD` falta e a imprime uma vez entre linhas de `====`; o instalador mostra o resto na hora e guarda o bloco só na memória para repetir no fim. *(Ajuste durante a execução: a primeira versão do plano gerava a senha no instalador com `Nova-Senha`; a integração pediu usar a do seed.)*
- `$Root\anterior\volta.json` / `$ROOT/anterior/volta.json`: `{ versao, backup, quando }`.

- [ ] **Step 1: Write the failing test**: `Validar-Origem` numa pasta temporária vazia → 4 problemas; com a estrutura mínima → nenhum. `Aguardar-Resposta` com `Consultar` que devolve 503, 503, 200 → true; sempre 503 com prazo 1 s → false. `Separar-SenhaDoSeed` deixa a senha só no bloco; sem bloco ou com bloco aberto, nada é escondido. Os mesmos no `.sh` (`aguardar_resposta` com `CURL` falso).
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement** a ordem da atualização: validar origem → **recusar versão menor que a instalada** (antes de tocar em nada) → configuração → parar `nxt-web` e `nxt-api` → **backup obrigatório** (`backup-nxt -Motivo antes-de-<versão>`; se falhar, religa os serviços antigos e para) → guardar a aplicação atual em `anterior` com `volta.json` → copiar → serviços/ACL → migrar com o **CLI local** e a credencial de migração → subir API, esperar `/api/health`; subir web, esperar a página → conferir a versão do `package.json` instalado. Falha depois do backup → oferece a volta (pergunta; `-VoltarAutomaticamente` executa sem perguntar; sem console, imprime o comando). `voltar-versao`: para os serviços, devolve `anterior`, restaura o backup por cima da produção com o `nxt_migrate` (`PERMITIR_PRODUCAO=sim`, `MOVER=nao`), sobe e espera o health. 1ª instalação: `-AdminPassword` vira opcional; sem ela o seed gera a senha e o instalador **a mostra uma vez no fim** (sem log nem arquivo), com o aviso de troca obrigatória no primeiro acesso; em seguida roda o primeiro backup e o teste de restauração (B-15).
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(deploy): atualização com backup antes, versão anterior guardada e volta (B-08, D-09)`

### Task 8: Retenção do journald no Linux (L-02)

**Files:**
- Create: `deploy/linux/journald-nxt.conf`
- Modify: `deploy/linux/nxt-api.service`, `deploy/linux/nxt-web.service`, `deploy/linux/install-nxt.sh`, testes

- [ ] **Step 1: Write the failing test** (no `.testes.sh`): as duas units têm `LogNamespace=nxt`; `journald-nxt.conf` tem `Storage=persistent`, `MaxRetentionSec=90day` e `SystemMaxUse=`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement**: namespace próprio do journald (systemd 245+) para não mudar a política de log do resto da máquina; o instalador copia para `/etc/systemd/journald@nxt.conf`; mensagens e README passam a `journalctl --namespace=nxt -u nxt-api`. Em systemd antigo a diretiva é ignorada e o instalador avisa.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `fix(deploy): retenção de 90 dias para o log do Nxt no Linux (L-02)`

### Task 9: Verificação pós-instalação com resultado objetivo (D-11)

**Files:**
- Create: `deploy/verificar-instalacao.ps1`, `deploy/verificar-instalacao.sh`
- Modify: `nxt-comum.*` (`Avaliar-EnvDaApi`, `Avaliar-EnvDoWeb`, `Avaliar-Escuta`), testes

**Interfaces:**
- `Avaliar-EnvDaApi([hashtable]): string[]` — faltas: `DATABASE_URL`, `AUTH_JWT_SECRET` (≥ 32), `MAIL_ENCRYPTION_KEY`, `WEB_URL`, `NODE_ENV=production`. Mensagens só com o **nome** da variável.
- `Avaliar-EnvDoWeb([hashtable]): string[]` — `NXT_API_URL` em 127.0.0.1/localhost e nenhuma `NEXT_PUBLIC_*`.
- `Avaliar-Escuta([string[]]$enderecos): string[]` — porta ouvindo fora de `127.0.0.1`/`::1`.
- Saída: uma linha `OK`/`FALHA`/`AVISO` por item e, no fim, `TUDO CERTO` (código 0) ou `FALHOU: N item(ns)` (código 1).

- [ ] **Step 1: Write the failing test**: env completo → nenhuma falta; `AUTH_JWT_SECRET` curto → falta citando o nome e **sem** o valor; web com `NEXT_PUBLIC_X` → falta; `Avaliar-Escuta @('127.0.0.1','0.0.0.0')` → 1 problema.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement** os itens: serviços registrados, rodando, com a conta certa (Windows `StartName`; Linux `User=`); ACL da raiz/`config`/`backup` (Windows `Get-Acl`; Linux `stat`); env obrigatórias; portas 3000/3001 só em loopback; `/api/health` e a página do web; versão instalada (e `-VersaoEsperada`); WinSW com hash conhecido; tarefas/cron de backup; último backup com `resultado ok` há menos de 26 h; cópia externa configurada ou dispensa explícita.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(deploy): verificar-instalacao com resultado objetivo (D-11)`

### Task 10: Roteiro de teste na VM e README (D-10)

**Files:**
- Create: `deploy/ROTEIRO-DE-TESTE-NA-VM.md`
- Modify: `deploy/README.md` (todas as seções fora a do nginx/TLS)

- [ ] **Step 1:** Roteiro: VM Windows Server 2022 e VM Ubuntu 24.04; instalação do zero com o pacote final (conferir SHA-256 do .zip), atualização a partir da 2.3.0, recusa de versão menor, falha provocada no backup e na subida (volta), backup cifrado + teste de restauração, verificação (`TUDO CERTO`), o que anotar como evidência.
- [ ] **Step 2:** README: usuários do banco (dois logins), certificado e guarda, `backup.env`, cópia externa obrigatória, atualização e volta, conta dos serviços e permissões, log no Linux, verificação; "Ainda não coberto" atualizado (exceto o trecho do nginx).
- [ ] **Step 3:** `node tools/check-deploy-scripts.mjs` e `node tools/testar-deploy.mjs` → PASS.
- [ ] **Step 4: Commit** `docs(deploy): roteiro de teste na VM e guia de instalação atualizado (D-10)`

### Fechamento

- [ ] `node tools/check-deploy-scripts.mjs`, `node tools/testar-deploy.mjs`; `vitest` de api e web (nada de aplicação mexido, mas a regra 7 pede); remover o container `nxt-e3-sql`.
- [ ] Relatório da regra 9 (sem CHANGELOG nem análise — são da integração).
