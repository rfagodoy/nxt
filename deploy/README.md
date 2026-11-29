# Implantação do Nxt

Como o Nxt chega numa máquina que não é a de quem o escreveu — e sobrevive lá.

| Pasta | O que é |
|---|---|
| `windows/` | Instalador PowerShell, serviços via WinSW, volta de versão |
| `linux/` | Instalador shell, units do systemd, retenção do log, volta de versão |
| `nginx/` | Proxy reverso com TLS (serve aos dois sistemas) |
| `backup/` | Backup do banco e dos anexos + **teste de restore** |
| `sql/` | Logins do banco e certificado que cifra o backup |
| `verificar-instalacao.{ps1,sh}` | Confere a instalação e diz **TUDO CERTO** ou o que falhou |
| `ROTEIRO-DE-TESTE-NA-VM.md` | Instalação do zero e atualização, passo a passo, numa VM |

## Instalação em um comando

Os instaladores são **idempotentes**: rodar de novo **atualiza** a aplicação sem
recriar segredo, sem reprovisionar o administrador e sem perder a configuração de
backup. É o mesmo comando para instalar e para atualizar.

**Windows** (como Administrador):

```powershell
.\deploy\windows\install-nxt.ps1 -Origem C:\entrega\nxt-3.0.0 `
   -DatabaseUrl "sqlserver://SRVSQL:1433;database=nxt;user=nxt_app;password=***;encrypt=true" `
   -DatabaseUrlMigracao "sqlserver://SRVSQL:1433;database=nxt;user=nxt_migrate;password=***;encrypt=true" `
   -AdminEmail "ti@empresa.com.br" -OrgName "Empresa LTDA" `
   -BackupCopiaPara \\nas01\backups\nxt -CertificadoBackup NxtBackup `
   -WinSwPath C:\nxt\tools\WinSW.exe
```

**Linux** (como root):

```bash
sudo bash ./deploy/linux/install-nxt.sh --origem /entrega/nxt-3.0.0 \
   --database-url 'sqlserver://SRVSQL:1433;database=nxt;user=nxt_app;password=***;encrypt=true' \
   --database-url-migracao 'sqlserver://SRVSQL:1433;database=nxt;user=nxt_migrate;password=***;encrypt=true' \
   --admin-email ti@empresa.com.br --org-name 'Empresa LTDA' \
   --backup-copia-para /mnt/nas/nxt --certificado-backup NxtBackup
```

O que o instalador faz: confere a origem e os pré-requisitos → recusa versão menor que
a instalada → grava a configuração (**gera os segredos uma vez e os preserva**) → numa
atualização, para os serviços, **faz o backup** e **guarda a versão anterior** → copia a
aplicação → registra os serviços e aplica as **permissões** → migra o banco → agenda o
backup (e, na 1ª instalação, faz o primeiro backup e o **teste de restauração**) → sobe os
serviços e **espera o `/api/health` e o web**.

O que ele **não** faz, de propósito: instalar Node, SQL Server ou Nginx; emitir
certificado; mexer em firewall. Política de infraestrutura é do cliente.

### Antes de rodar

1. **A origem**: o pacote de produção extraído (confira o SHA-256 do `.zip` com o
   publicado antes de extrair) ou uma pasta onde rodou `npm run build`. O instalador
   recusa origem sem o build da API e do web, sem versão no `package.json` ou sem o
   Prisma CLI em `node_modules` (as migrações rodam com ele, local, sem internet).
2. **Node 20.6+** na máquina de destino (no Windows o serviço da API lê o `api.env` com
   `node --env-file`) e as ferramentas de linha de comando do SQL Server (`sqlcmd`).
3. **Banco criado** e os **dois logins** — ver abaixo.
4. **Windows**: o `WinSW-x64.exe` (ou `WinSW.NET461.exe`) da **v2.12.0**, baixado da
   página oficial (github.com/winsw/winsw/releases/tag/v2.12.0). O instalador confere o
   SHA-256 e **recusa** qualquer outro arquivo: o WinSW roda como serviço a cada boot.

### Os dois logins do banco (não use `sa`)

```bash
SQLCMDPASSWORD='<senha do sa>' sqlcmd -S SERVIDOR -U sa -C -f i:65001 -i deploy/sql/criar-usuarios-do-banco.sql \
   -v BANCO="nxt" LOGIN_APP="nxt_app" SENHA_APP="<senha forte>" \
      LOGIN_MIGRACAO="nxt_migrate" SENHA_MIGRACAO="<outra senha forte>"
```

| Login | Para quê | Permissões | Onde fica |
|---|---|---|---|
| `nxt_app` | a aplicação | `db_datareader` + `db_datawriter` — sem DDL, sem backup | `api.env` (o serviço lê) |
| `nxt_migrate` | migrações, seed, backup, teste de restauração, volta | dono do banco do Nxt; na instância, só `CREATE ANY DATABASE` | `backup.env` (só Administradores/root) |

Por que dois: com DDL na credencial da aplicação, uma injeção de SQL ou o vazamento do
`api.env` permite apagar tabelas. E o backup rodava com a credencial da aplicação, que
não tem permissão de backup. O `nxt_migrate` é dono do banco porque a volta de versão
restaura o backup **por cima** da produção, e o SQL Server só deixa o dono fazer isso;
ser dono vale só dentro do banco do Nxt (`dbcreator`, que alcançaria a instância
inteira, não é concedido). A aplicação não faz DDL em execução.

**Instalação anterior à 3.0** (só com `nxt_app`, que tinha `db_ddladmin`): rode o script
acima — ele **tira** o `db_ddladmin` do `nxt_app` e cria o `nxt_migrate` — e passe
`-DatabaseUrlMigracao` / `--database-url-migracao` na primeira atualização. Sem ela, o
instalador para e diz o que fazer.

Senhas por `SQLCMDPASSWORD`, nunca por `-P`: na linha de comando a senha aparece para
qualquer usuário na lista de processos. Os scripts de backup e volta fazem o mesmo.

### Sobre os segredos e os arquivos de configuração

`AUTH_JWT_SECRET` e `MAIL_ENCRYPTION_KEY` são gerados na primeira instalação e
**preservados** nas seguintes. Regerar o primeiro desloga todos os usuários; regerar o
segundo torna a senha de e-mail guardada impossível de decifrar.

| Arquivo | Conteúdo | Quem lê (Windows) | Quem lê (Linux) |
|---|---|---|---|
| `api.env` | conexão `nxt_app`, segredos, porta | Administradores, SYSTEM, `NT SERVICE\nxt-api` | `640 root:nxt` |
| `web.env` | `NXT_API_URL=http://127.0.0.1:3001`, porta | Administradores, SYSTEM, `NT SERVICE\nxt-web` | `640 root:nxt` |
| `backup.env` | conexão `nxt_migrate`, cópia externa, certificado, retenção | Administradores, SYSTEM | `600 root` |

O web fala com a API pelo endereço interno `NXT_API_URL`, lido em tempo de execução. O
instalador remove do `web.env` antigo as chaves `NEXT_PUBLIC_*` (só valem no build).
**Não anexe nenhum desses arquivos em chamado de suporte.**

### Rotacionar a chave de criptografia do e-mail

A senha do SMTP é cifrada com `MAIL_ENCRYPTION_KEY` ou, na falta dela, com o
`AUTH_JWT_SECRET`. Trocar essa chave — inclusive **passar a ter** uma dedicada — torna a
senha já gravada ilegível.

```bash
node tools/rotate-mail-key.mjs --gerar                 # sugere uma chave forte
node tools/rotate-mail-key.mjs --nova "<chave nova>"   # recifra a senha guardada
# só então: defina MAIL_ENCRYPTION_KEY no ambiente e reinicie a API
```

Com a API **parada**, para ninguém gravar no meio. O script decifra com a chave atual,
recifra com a nova e **confere antes de gravar**; se a conferência falhar, não grava.

### Segundo fator dos administradores

Desde a 3.0.0, **administrador entra com senha e com o código de 6 dígitos de um
aplicativo autenticador** (Google Authenticator, Microsoft Authenticator ou outro TOTP).
No primeiro acesso depois da instalação ou da atualização, o administrador troca a senha
e, em seguida, o sistema mostra só a tela de cadastro do segundo fator: ele lê o QR Code,
digita um código e guarda os 10 códigos de recuperação (cada um vale uma vez). Para os
demais usuários o segundo fator é opcional, em menu do usuário › Segurança da conta.

| Variável (`api.env`) | Padrão | O que faz |
|---|---|---|
| `AUTH_MFA_ADMIN_OBRIGATORIO` | `true` | `false` desliga a obrigação para administradores. **Só fora de produção** (testes automáticos): com `NODE_ENV=production` a API recusa subir com `false`. Não a defina em produção. |

O segredo de cada pessoa fica cifrado no banco com `MAIL_ENCRYPTION_KEY` (a mesma chave
da senha do e-mail). Ao rotacionar essa chave, use `tools/rotate-mail-key.mjs`: ele
recifra também os segredos do segundo fator. Trocar a chave sem o script deixa todos sem
conseguir entrar pelo código do aplicativo (sobram os códigos de recuperação e a
redefinição abaixo).

**Administrador perdeu o celular:**

1. Se ele ainda tem um código de recuperação, entra com ele (na tela do código, "Usar um
   código de recuperação") e pede a outro administrador a redefinição abaixo.
2. **Outro administrador** abre Configurações › Usuários, menu "⋯" da pessoa ›
   **Redefinir segundo fator**. O aplicativo e os códigos antigos deixam de valer, as
   sessões dela são encerradas e a ação fica na trilha de usuários
   (`SEGUNDO_FATOR_REDEFINIDO`). No próximo acesso ela entra com a senha e cadastra o
   aplicativo de novo.
3. **Era o único administrador** e não tem código de recuperação: com acesso ao banco,
   o DBA apaga o segundo fator dele e derruba as sessões, e ele cadastra de novo no
   próximo acesso. Faça backup antes e registre o chamado:

```sql
-- troque o e-mail; confira que afeta 1 linha
BEGIN TRAN;
UPDATE dbo.users
   SET segundoFatorSegredo = NULL, segundoFatorPendente = NULL,
       segundoFatorAtivadoEm = NULL, segundoFatorUltimoPasso = NULL,
       sessionVersion = sessionVersion + 1
 WHERE email = 'admin@suaempresa.com.br';
DELETE FROM dbo.codigos_de_recuperacao
 WHERE userId = (SELECT id FROM dbo.users WHERE email = 'admin@suaempresa.com.br');
UPDATE dbo.refresh_tokens SET revokedAt = SYSUTCDATETIME()
 WHERE revokedAt IS NULL
   AND userId = (SELECT id FROM dbo.users WHERE email = 'admin@suaempresa.com.br');
COMMIT;
```

Feita pelo banco, a redefinição não entra em `user_audit_logs`: anote no registro de
incidentes (`docs/incidentes.md`) quem fez, quando e por quê.

### Administrador inicial

Sem `-AdminPassword` / `--admin-password`, o sistema **gera** a senha inicial e o
instalador a mostra **uma única vez, no fim da instalação** — ela não vai para log nem
para arquivo. Com ou sem a senha passada, o administrador **troca a senha no primeiro
acesso**. O seed recusa e-mail de domínio que não existe fora da máquina: aviso para um
endereço que não recebe nada volta e queima a reputação do remetente.

## Contas dos serviços e permissões

| | Windows | Linux |
|---|---|---|
| Conta | `NT SERVICE\nxt-api` e `NT SERVICE\nxt-web` (contas virtuais: sem senha, sem logon interativo) | usuário `nxt`, sem shell |
| Aplicação (`C:\nxt`, `/opt/nxt`) | herança de `C:\` **cortada**; Administradores e SYSTEM controle total; serviços **leitura e execução** | de root, ninguém mais grava |
| `logs` | os dois serviços gravam | root (o log dos serviços vai para o journald) |
| `storage` (anexos) | só a API grava | `nxt` |
| `apps\web\.next\cache` | só o web grava | `nxt` (`ReadWritePaths` na unit) |
| `backup` | Administradores, SYSTEM e a conta do SQL Server local; **nenhuma** conta do Nxt | `root 700` (ou `root:mssql 770` com SQL Server local) |
| `config` | só Administradores e SYSTEM; cada serviço lê o seu `.env` | `/etc/nxt` `750 root:nxt` |

Por que: a pasta herdada de `C:\` deixa qualquer usuário autenticado criar e alterar
arquivos — inclusive o JavaScript da API, que o serviço executaria. E com o serviço como
LocalSystem, quem comprometesse a API ganhava a máquina inteira.

Os serviços do web ouvem só em `127.0.0.1` (`-H 127.0.0.1`), e a API também: quem fala
com o mundo é o nginx. Sem isso, quem chegasse direto na porta 3000 poderia forjar o IP
de origem que o nginx informa.

## Atualizar e voltar

```powershell
.\deploy\windows\install-nxt.ps1 -Origem C:\entrega\nxt-3.0.1      # Windows
```
```bash
sudo bash ./deploy/linux/install-nxt.sh --origem /entrega/nxt-3.0.1   # Linux
```

1. **Versão menor que a instalada é recusada** antes de qualquer mudança.
2. Os serviços param e o **backup do banco é obrigatório** (`<banco>-<data>-antes-de-<versão>.bak`).
   Se ele falhar, a atualização é cancelada, a versão instalada volta a subir e nada
   muda.
3. A aplicação instalada é guardada em `anterior\` com `volta.json` (versão e backup).
4. A nova é copiada, migrada, sobe — e o instalador **espera** o `/api/health` e a página
   do web responderem (padrão 180 s; `-EsperaSegundos` / `--espera`).
5. Se a cópia, a migração ou a subida falharem, o instalador **pergunta se quer voltar**.
   `-VoltarAutomaticamente` / `--voltar-automaticamente` volta sem perguntar; sem
   console, ele imprime o comando.

A volta, também à mão:

```powershell
.\deploy\windows\voltar-versao.ps1 -Root C:\nxt          # pede para digitar VOLTAR
```
```bash
sudo bash ./deploy/linux/voltar-versao.sh --root /opt/nxt
```

Ela devolve a aplicação de `anterior\`, **restaura o backup por cima da produção** (o
que foi gravado depois do backup se perde; anexos ficam) e espera o sistema subir.
`-SemBanco` / `--sem-banco` devolve só a aplicação. Registre o incidente: versão que
falhou, motivo e backup usado.

## Banco de dados

| Comando | Quando usar |
|---|---|
| `npm run db:deploy` | No servidor, se precisar aplicar migrações à mão (o instalador já aplica). Use a conexão do `nxt_migrate`. |
| `npm run db:status` | Conferir se o banco está na versão do código. |
| `npm run db:migrate` | **Só em desenvolvimento**: cria migração nova a partir do schema. |

A API tem trava de boot e **recusa subir** com migração pendente, dizendo qual falta e
o comando que resolve. Sem a trava, ela subiria e quebraria na primeira consulta que
tocasse a coluna nova — em produção.

⚠️ `prisma db push` não deve mais ser usado: altera o banco sem registrar histórico.

**Banco vindo de instalação antiga (que usava `db push`)** — marque a migração inicial
como aplicada, uma única vez:

```bash
npx prisma migrate resolve --applied 0_init --schema packages/database/prisma/schema.prisma
```

## TLS

`nginx/nxt.conf` termina o TLS e publica **só o web** (3000). Ajuste `server_name` e
os caminhos do certificado antes de subir.

**A API (3001) não é publicada.** Ela ouve em `127.0.0.1` e só o servidor do Next fala
com ela, pelo endereço `NXT_API_URL` do `web.env` (`http://127.0.0.1:3001`). O
navegador fala só com o web: os dados passam pelo BFF (`/bff/...`) e o login pelas
rotas `/api/auth/...`, que são do Next e guardam a sessão num cookie que o JavaScript
não lê. Se o nginx mandasse `/api/` para a API, o login do navegador cairia nela e o
limite de tentativas por IP ficaria burlável.

- `/api/health` é a única rota da API aberta, para o monitoramento.
- Uma integração futura que precise falar com a API ganha uma `location` própria, com
  o caminho exato, e não um `/api/` inteiro.
- O nginx **sobrescreve** o `X-Real-IP` e o `X-Forwarded-For` com o IP da conexão; a
  API só aceita esse cabeçalho vindo de `127.0.0.1`.
- `server_tokens off` esconde a versão do nginx, e métodos fora de
  GET/HEAD/POST/PUT/PATCH/DELETE (TRACE, CONNECT…) recebem 405.
- A API só ouve em outra interface se `HOST` for definido no `api.env` — não faça isso
  sem um motivo e sem firewall na frente.

`tools/check-deploy-scripts.mjs` reprova o `.conf` que voltar a publicar a API, que
perder o `server_tokens off` ou que acrescentar ao `X-Forwarded-For` em vez de
sobrescrever.

Sem isso, senha e token trafegam em claro — é o item que reprova homologação de
segurança antes de qualquer conversa sobre funcionalidade.

Dois cuidados registrados no próprio arquivo: o HSTS fica **comentado** até o HTTPS
estar funcionando (ligado cedo com certificado errado, tranca o navegador do cliente
fora do sistema e não há como desfazer do servidor); e os cabeçalhos de segurança
**não** são repetidos no Nginx, porque a aplicação já os emite e duplicar quebraria a CSP.

## Backup — e a prova de que ele presta

```
backup/backup-sqlserver.sql    BACKUP DATABASE (cifrado) + RESTORE VERIFYONLY (a lógica mora aqui)
backup/restore-sqlserver.sql   restore com MOVE lido do próprio backup; serve também à volta
backup/backup-nxt.{sh,ps1}     banco + anexos + cópia externa + retenção + aviso
backup/test-restore.{sh,ps1}   restaura num banco paralelo, CONFERE e registra
backup/agendar-backup.{sh,ps1} registra as duas rotinas no cron / Agendador
sql/criar-certificado-backup.sql  certificado que cifra o .bak
```

**O instalador agenda e prova.** Backup diário às 2h e teste de restauração no dia 1º às
3h; na 1ª instalação ele já roda o primeiro backup e o primeiro teste de restauração.
Tudo o que o backup precisa (login de manutenção, cópia externa, certificado, retenção)
fica no `backup.env` — reagendar ou atualizar não perde a configuração.

Rodar agora, sem esperar o horário:

```powershell
schtasks /Run /TN nxt-backup                 # Windows
Get-Content C:\nxt\logs\backup.log -Tail 30
```
```bash
sudo CONFIG=/etc/nxt/backup.env /opt/nxt/deploy/backup/backup-nxt.sh      # Linux
```

### Aviso de falha

Backup que falha em silêncio é pior que não ter backup: todo mundo acha que tem. Cada
execução deixa o resultado em três lugares:

| Onde | Windows | Linux |
|---|---|---|
| Arquivo de estado (o `verificar-instalacao` lê) | `logs\backup-estado.json`, `logs\restore-estado.json` | `/opt/nxt/logs/…` (os mesmos) |
| Sistema | Event Log › Aplicativo, fonte `nxt-backup` (1000 ok, 1001 aviso, 1002 falha; 2000/2002 no teste de restauração) | `journalctl -t nxt-backup` (syslog `user.err` na falha) |
| Registro da restauração | `logs\restore-teste-registro.csv` | `/opt/nxt/logs/restore-teste-registro.csv` |

Ligue o monitoramento do cliente a um desses (alerta no evento 1002/2002, ou no
`resultado` diferente de `ok`). O aviso por e-mail fica para quando o e-mail do sistema
estiver configurado — ver "Ainda não coberto".

### Cópia fora do servidor (obrigatória em produção)

O instalador **recusa** seguir sem `-BackupCopiaPara` / `--backup-copia-para`, a menos que
a dispensa seja explícita (`-SemCopiaExterna` / `--sem-copia-externa`, só para
homologação/teste). Depois de gravar e verificar, o script copia `.bak` e anexos para o
segundo destino, **confere o tamanho** (cópia truncada por queda de rede é falha
silenciosa) e aplica a mesma retenção lá. Se a cópia externa falhar, o backup termina
com falha mesmo com o local íntegro.

⚠️ Quem grava o `.bak` primário é o **serviço do SQL Server**; quem faz a cópia externa é
a **conta que executa a tarefa**. Agendada como SYSTEM, ela chega na rede como a conta de
máquina (`DOMÍNIO\SERVIDOR$`) — é essa que precisa de permissão no compartilhamento. No
Linux, o ponto de montagem precisa subir no boot (fstab): sem isso a tarefa grava num
diretório local vazio achando que escreveu na rede.

### Backup cifrado

O `.bak` tem todos os dados, inclusive os pessoais; comprimido não é cifrado. Com o
certificado, o backup sai com `ENCRYPTION (AES_256)` e só abre num SQL Server que tenha o
certificado **com a chave privada**.

```bash
SQLCMDPASSWORD='<senha do sa>' sqlcmd -S SERVIDOR -U sa -C -f i:65001 -i deploy/sql/criar-certificado-backup.sql \
   -v CERTIFICADO="NxtBackup" LOGIN_MIGRACAO="nxt_migrate" SENHA_CHAVE_MESTRA="<senha forte>" \
      PASTA="D:\guarda\" SENHA_DA_COPIA="<outra senha forte>"
```

Depois, `-CertificadoBackup NxtBackup` / `--certificado-backup NxtBackup` no instalador.
SQL Server Express não cifra backup: lá o script avisa e para (cifre o destino da cópia
externa, ex.: BitLocker/LUKS).

**Roteiro de guarda do certificado — no mesmo dia em que ele for criado:**

1. O script exporta `NxtBackup-<data>.cer` e `.pvk` para a `PASTA` (vista pelo serviço do
   SQL Server). Copie os dois arquivos para um cofre **fora do servidor** (cofre de
   senhas da empresa, mídia guardada em outro prédio) e guarde a `SENHA_DA_COPIA` em
   **outro** lugar (quem tem os arquivos não deve ter a senha junto).
2. Apague os dois arquivos do servidor.
3. Prove que a guarda funciona, num SQL Server de teste:
   ```sql
   -- no master do servidor de teste (crie a chave mestra se ele não tiver)
   CREATE CERTIFICATE NxtBackup FROM FILE = 'D:\x\NxtBackup-<data>.cer'
     WITH PRIVATE KEY (FILE = 'D:\x\NxtBackup-<data>.pvk', DECRYPTION BY PASSWORD = '<SENHA_DA_COPIA>');
   RESTORE VERIFYONLY FROM DISK = 'D:\x\nxt-<data>.bak';
   ```
4. Registre onde estão os arquivos e a senha e quem tem acesso; reveja uma vez por ano e
   antes de o certificado vencer (10 anos).

⚠️ **Sem o certificado, o backup cifrado é irrecuperável.** Perder o servidor sem ter
guardado o certificado fora dele é perder todos os backups junto.

### Restauração

**O `test-restore` não é opcional.** Ele restaura em `<banco>_restore_teste`, confere
que os usuários chegaram lá, registra o resultado e remove o banco de teste. Nunca toca
produção — o `restore-sqlserver.sql` **recusa** ter o banco de produção como alvo, pelo
nome real do banco, a menos que a volta de versão passe `PERMITIR_PRODUCAO="sim"`.

Três coisas que o backup cobre e costumam faltar em rotina caseira:

- **Os anexos vão junto.** Documentos ficam fora do banco; restaurar só o banco devolve
  um sistema com links apontando para arquivos que não existem mais.
- **A retenção só apaga depois** de o backup novo existir e passar na verificação.
- **O arquivo é conferido** (`CHECKSUM` + `RESTORE VERIFYONLY`): corrupção que só
  aparece no restore aparece no pior dia possível.

⚠️ O `Destino` precisa ser um caminho que **o serviço do SQL Server** enxergue — quem
grava o `.bak` é ele, não o script. Com o banco em outra máquina, use um caminho de rede
ao qual a conta do serviço tenha acesso. O script detecta esse caso e falha com essa
explicação em vez de dizer que deu certo.

## Reinício automático e log

Nos dois sistemas o serviço volta sozinho após queda, com espera crescente e **teto**:
no Windows, 3 reinícios por hora (a 4ª falha deixa o serviço parado); no Linux, 5 em
60 s. O teto é proposital: quando a causa é permanente — banco fora, migração pendente,
segredo ausente — reiniciar para sempre não conserta e ainda esconde o problema.

Log por 90 dias nos dois: Windows em `C:\nxt\logs` (gira a cada 10 MB ou à meia-noite,
90 arquivos); Linux no namespace `nxt` do journald (`/etc/systemd/journald@nxt.conf`:
persistente, 90 dias, até 2 GB — sem mudar a política de log do resto da máquina; exige
systemd 245+).

```bash
journalctl --namespace=nxt -u nxt-api -f
```

## Mais de uma instância da API

A API pode rodar em **mais de uma instância sobre o mesmo banco** — atrás de um
balanceador, ou durante uma troca de versão com as duas no ar. Instalações separadas
(homologação e produção, ou um servidor por cliente) não são "várias instâncias": cada
uma tem o próprio banco e nada disto se aplica a elas.

O que torna isso seguro, e mora no banco (a única coisa que todas as instâncias veem):

- **Avisos de tempo real** (`realtime_events`): toda gravação vira um aviso; cada
  instância lê os avisos a cada segundo e entrega aos navegadores conectados nela. Quem
  está numa instância vê em ~2 s o que foi gravado em qualquer outra.
- **Rotinas automáticas** (`scheduler_locks`): motor de datas, varredura de prazos,
  expurgo do histórico e resumo de e-mails pegam uma trava antes de rodar — rodam **uma
  vez**, não uma por instância. A trava expira sozinha se a instância cair no meio. A
  execução manual do motor (Configurações › Notificações) respeita a mesma trava e
  responde "já está rodando" em vez de rodar por cima.

Três cuidados de infraestrutura:

1. **Relógio sincronizado (NTP)** em todos os servidores da API. Travas e leitura dos
   avisos comparam horários: diferença de segundos é absorvida; de minutos, não.
2. **Conexão de tempo real sem buffer e sem corte por ociosidade.** O navegador mantém
   aberta `/bff/api/realtime/eventos` (Server-Sent Events). A aplicação já manda
   `X-Accel-Buffering: no` (o Nginx respeita) e um sinal de vida a cada 25 s — outro
   balanceador precisa não bufferizar essa rota e ter tempo ocioso acima de 30 s.
3. **Sessão fixa (sticky) não é necessária**: o token é validado em qualquer instância.

## Verificação depois de instalar

Um comando, um resultado: **TUDO CERTO** (código 0) ou **FALHOU: N item(ns)** (código 1),
com a lista. Nunca mostra valor de `.env` — a saída pode ir para o chamado.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\nxt\deploy\verificar-instalacao.ps1 -VersaoEsperada 3.0.0
```
```bash
sudo bash /opt/nxt/deploy/verificar-instalacao.sh --versao-esperada 3.0.0
```

Confere: serviços rodando, com a conta certa e início automático; WinSW conhecido;
permissões da pasta, do `config` e do `backup`; variáveis obrigatórias e logins
diferentes para aplicação e manutenção; portas 3000/3001 só em `127.0.0.1`;
`/api/health` e a página do web; versão; retenção do log; agendamento; idade e resultado
do último backup (até 26 h) e do último teste de restauração (até 35 dias).

## Problemas comuns

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| O instalador `.ps1` para com erro de sintaxe numa linha com acento | O arquivo perdeu o BOM UTF-8 (editado ou baixado por uma ferramenta que o removeu) e o PowerShell 5.1 o leu como ANSI | Use o arquivo do pacote/repositório sem editar; na origem, `node tools/check-deploy-scripts.mjs` aponta o arquivo (ver a nota no fim desta página) |
| `bad interpreter: /bin/bash^M` no Linux | O `.sh` foi gravado com fim de linha do Windows | Copie de novo a partir do repositório (o `.gitattributes`/CI garantem LF) ou converta com `sed -i 's/\r$//' arquivo.sh` |
| "A origem não tem build da API/da web" | Faltou `npm run build` na origem | Rode o build e o instalador de novo |
| Serviço sobe e para sozinho depois de algumas tentativas | Causa permanente: banco fora, migração pendente ou segredo ausente. O teto de reinício é proposital: na 4ª falha na mesma hora o serviço fica parado | Leia o log (`C:\nxt\logs\nxt-api.*.log` ou `journalctl -u nxt-api`); `npm run db:status` diz se falta migração |
| Serviço "em execução", mas `/api/health` não responde | Porta ocupada por outro programa ou nginx apontando para a porta errada | Windows: `netstat -ano \| findstr :3001` (e `:3000`); Linux: `ss -ltnp \| grep -E '3000\|3001'`. Confira o `upstream` do `nxt.conf` |
| `Login failed` ou falha de TLS ao conectar no banco | Usuário/senha do `DATABASE_URL`, permissão do usuário de aplicação, ou certificado do SQL Server não confiável para `encrypt=true` | Confira com o DBA o usuário de `deploy/sql/criar-usuarios-do-banco.sql` (logins `nxt_app` e `nxt_migrate`); com certificado próprio do SQL Server, o DBA instala um certificado confiável no servidor (não desligue a criptografia) |
| Backup falha com "Cannot open backup device" | O `DESTINO` não é visível para a **conta do serviço do SQL Server**, que é quem grava o `.bak` | Use um caminho local do servidor do banco ou um compartilhamento com permissão para essa conta |
| Backup local passa e a cópia externa falha com acesso negado | A tarefa roda como SYSTEM e chega na rede como a conta de máquina (`DOMÍNIO\SERVIDOR$`) | Dê permissão a essa conta no compartilhamento; no Linux, confira se o ponto de montagem sobe no boot |
| Todos foram deslogados depois de uma atualização | O `AUTH_JWT_SECRET` foi regerado (o `api.env` foi apagado ou a linha removida) | Se não foi de propósito, restaure o `api.env` do backup e reinicie a API; ninguém perde dados |
| E-mail parou de sair depois de mexer na configuração | O `MAIL_ENCRYPTION_KEY` foi trocado à mão e a senha guardada ficou ilegível | Use `tools/rotate-mail-key.mjs` ("Rotacionar a chave de criptografia do e-mail") ou digite a senha do SMTP de novo em Configurações › E-mail |
| Telas não atualizam sozinhas quando outra pessoa grava | Proxy ou balanceador bufferizando ou cortando a conexão de tempo real (`/bff/api/realtime/eventos`) | Sem buffer nessa rota e tempo ocioso acima de 30 s ("Mais de uma instância da API") |
| Avisos de prazo em horário estranho ou rotina rodando duas vezes | Relógio dos servidores fora de sincronia | Ative o NTP em todos os servidores da API |
| O navegador recusa o endereço com aviso de certificado | Certificado vencido, de outro nome ou autoassinado | Instale o certificado emitido para o endereço do Nxt ("TLS"); com HSTS ligado, o navegador não deixa "continuar mesmo assim" |

Para o que não estiver aqui, siga `docs/incidentes.md` (logs, voltar versão, restaurar).

## Ainda não coberto

Pelo instalador, de propósito, porque é decisão ou infraestrutura do cliente:

- **Certificado TLS emitido**: o `nxt.conf` está pronto; o certificado é do cliente.
- **Cópia do backup fora do prédio** (fita, nuvem): há cópia para um segundo caminho (`-CopiaPara`/`COPIA_PARA`); levar para fora do prédio é do cliente.
- **Monitoramento e alerta externos**: o `/api/health` existe para isso; quem monitora e quem é avisado é do cliente (ver "Riscos residuais" no `SECURITY.md`).
- **Aviso de falha de backup por e-mail**: hoje a falha vai para o Event Log/journal e para o arquivo de estado lido pelo `verificar-instalacao`.
- **Instalador assinado digitalmente**: o pacote sai com SHA-256 publicado; assinatura de código exige certificado do fornecedor.
- **Mais de um servidor com limite de tentativas compartilhado**: o limite por IP no login é em memória; com várias instâncias, cada uma conta o seu (ver `SECURITY.md`, "Escala").

## Nota para quem for editar estes scripts

`.ps1` **precisa** de BOM UTF-8: o PowerShell 5.1 do Windows Server lê arquivo sem BOM
como ANSI e o parser quebra em qualquer acento — o instalador nem chega a rodar. O
pwsh 7 da máquina de desenvolvimento aceita sem BOM, então o erro só aparece no cliente.
`.sh` precisa de fim de linha LF, senão vira `bad interpreter: /bin/bash^M`. E nada de
`??`, `?:` nem APIs do .NET Core nos `.ps1`: o alvo é o PowerShell 5.1.

A lógica que decide alguma coisa mora em `windows/nxt-comum.ps1` e `linux/nxt-comum.sh`,
com teste em `windows/testes/` e `linux/testes/`. Antes de commitar:

```bash
node tools/check-deploy-scripts.mjs   # BOM e fim de linha
node tools/testar-deploy.mjs          # sintaxe de todo .ps1/.sh + testes das funções
```
