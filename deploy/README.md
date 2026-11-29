# Implantação do Nxt

Como o Nxt chega numa máquina que não é a de quem o escreveu — e sobrevive lá.

| Pasta | O que é |
|---|---|
| `windows/` | Instalador PowerShell + serviços via WinSW |
| `linux/` | Instalador shell + units do systemd |
| `nginx/` | Proxy reverso com TLS (serve aos dois sistemas) |
| `backup/` | Backup do banco e dos anexos + **teste de restore** |

## Instalação em um comando

Os instaladores são **idempotentes**: rodar de novo **atualiza** a aplicação sem
recriar segredo, sem reprovisionar o administrador e sem tocar no banco além das
migrações pendentes. É o mesmo comando para instalar e para atualizar.

**Windows** (como Administrador):

```powershell
.\deploy\windows\install-nxt.ps1 `
   -DatabaseUrl "sqlserver://SRVSQL:1433;database=nxt;user=nxt_app;password=***;encrypt=true" `
   -AdminEmail "ti@empresa.com.br" -AdminPassword "<senha forte>" -OrgName "Empresa LTDA" `
   -WinSwPath C:\nxt\tools\WinSW.exe
```

**Linux** (como root):

```bash
sudo ./deploy/linux/install-nxt.sh \
   --database-url 'sqlserver://SRVSQL:1433;database=nxt;user=nxt_app;password=***;encrypt=true' \
   --admin-email ti@empresa.com.br --admin-password '<senha forte>' --org-name 'Empresa LTDA'
```

O que o instalador faz: confere pré-requisitos → cria a estrutura → copia a aplicação
(espelhando, para não deixar restos da versão anterior) → **gera os segredos e os
preserva** → aplica as migrações → provisiona o administrador → registra os serviços.

O que ele **não** faz, de propósito: instalar Node, SQL Server ou Nginx; emitir
certificado; mexer em firewall. Política de infraestrutura é do cliente.

### Antes de rodar

1. `npm run build` na origem — o instalador recusa origem sem build.
2. Node 20+ instalado na máquina de destino.
3. Banco criado e alcançável, com **usuário de aplicação** — ver abaixo.

### Usuário de banco (não use `sa`)

```bash
sqlcmd -S SERVIDOR -U sa -P *** -C -i deploy/sql/criar-usuario-aplicacao.sql \
       -v BANCO="nxt" LOGIN="nxt_app" SENHA="<senha forte e única>"
```

Cria um login sem nenhum papel de servidor e um usuário com o mínimo que o Nxt precisa:
`db_datareader`, `db_datawriter` e `db_ddladmin` (este último porque as migrações rodam
na implantação). **Não** entra em `db_owner`.

Com `sa`, uma falha de injeção ou o vazamento de um único `.env` entrega a **instância
inteira** do SQL Server — outros bancos, logins, jobs —, não só o banco do Nxt.

Verificado em SQL Server 2022: com esse usuário, `CREATE LOGIN`, `CREATE DATABASE` e
`DROP DATABASE` são negados; leitura, gravação e migrações funcionam. Ele ainda enxerga
o **nome** de alguns logins da instância — metadados que o SQL Server expõe por padrão;
nome, nunca senha.

Se a política do cliente exigir separar quem migra de quem opera, o próprio arquivo traz
o bloco pronto no fim, com o custo da escolha.

### Sobre os segredos

`AUTH_JWT_SECRET` e `MAIL_ENCRYPTION_KEY` são gerados na primeira instalação e
**preservados** nas seguintes. Não é detalhe: regerar o primeiro desloga todos os
usuários; regerar o segundo torna a senha de e-mail guardada impossível de decifrar.

Os arquivos de configuração ficam fora da pasta da aplicação, com permissão restrita
(Windows: só SYSTEM e Administradores; Linux: `640 root:nxt`). **Não anexe `api.env` em
chamado de suporte** — ele tem a senha do banco e o segredo de assinatura dos tokens.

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

Sem ele, "reconfigure o e-mail" pode custar caro: provedor com senha de aplicativo
(Gmail, por exemplo) mostra a senha **uma única vez**, então quem não guardou precisa
gerar outra credencial.

### Administrador inicial

O seed **recusa** subir em produção com os valores de exemplo (`admin@nxt.local` /
senha publicada neste repositório), e também recusa e-mail de domínio que não existe
fora da máquina. Falhar na instalação custa um minuto; descobrir depois custa um
incidente — foi o que aconteceu aqui, com aviso do sistema quicando de volta.

## Banco de dados

| Comando | Quando usar |
|---|---|
| `npm run db:deploy` | **No servidor**, a cada atualização. Aplica migrações pendentes. |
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

`nginx/nxt.conf` termina o TLS e distribui entre web (3000) e API (3001). Ajuste
`server_name` e os caminhos do certificado antes de subir.

Sem isso, senha e token trafegam em claro — é o item que reprova homologação de
segurança antes de qualquer conversa sobre funcionalidade.

Dois cuidados registrados no próprio arquivo: o HSTS fica **comentado** até o HTTPS
estar funcionando (ligado cedo com certificado errado, tranca o navegador do cliente
fora do sistema e não há como desfazer do servidor); e os cabeçalhos de segurança
**não** são repetidos no Nginx, porque a aplicação já os emite e duplicar quebraria a CSP.

## Backup — e a prova de que ele presta

```
backup/backup-sqlserver.sql    BACKUP DATABASE + RESTORE VERIFYONLY (a lógica mora aqui)
backup/restore-sqlserver.sql   restore com MOVE lido do próprio backup
backup/backup-nxt.{sh,ps1}     banco + anexos + cópia externa + retenção
backup/test-restore.{sh,ps1}   restaura num banco paralelo e CONFERE
backup/agendar-backup.{sh,ps1} registra as duas rotinas no cron / Agendador
```

**O instalador já agenda.** `install-nxt` chama o `agendar-backup` ao final: backup
diário às 2h e restore de teste no dia 1º às 3h. Antes as linhas de agendamento
existiam só neste README — e backup que depende de alguém lembrar não é backup.

Para agendar (ou reagendar) fora da instalação:

```powershell
# Windows, como Administrador
.\agendar-backup.ps1 -CopiaPara \\nas01\backups\nxt
schtasks /Run /TN nxt-backup          # prove agora, não às 2h
```
```bash
# Linux, como root
sudo COPIA_PARA=/mnt/nas/nxt ./agendar-backup.sh
```

**A cópia para fora da máquina** é o parâmetro `-CopiaPara` / `COPIA_PARA`: depois de
gravar e verificar, o script copia `.bak` e anexos para um segundo destino, **confere o
tamanho** (cópia truncada por queda de rede é falha silenciosa) e aplica a mesma
retenção lá. Se a cópia externa falhar, o script termina com erro mesmo com o backup
local íntegro — é dela que se depende no dia em que a máquina se perde.

⚠️ Quem grava o `.bak` primário é o **serviço do SQL Server**; quem faz a cópia externa é
a **conta que executa a tarefa**. Agendada como SYSTEM, ela chega na rede como a conta de
máquina (`DOMÍNIO\SERVIDOR$`) — é essa que precisa de permissão no compartilhamento.
No Linux, o ponto de montagem precisa subir no boot (fstab): sem isso a tarefa grava num
diretório local vazio achando que escreveu na rede.

**O `test-restore` não é opcional.** Backup nunca restaurado é esperança, não proteção:
ele restaura em `<banco>_restore_teste`, confere que os dados chegaram lá e remove o
banco de teste. Nunca toca produção — e o `restore-sqlserver.sql` **recusa** ter o banco
de produção como alvo a menos que se passe `PERMITIR_PRODUCAO="sim"`, porque o script
derruba o destino antes de restaurar.

Três coisas que o backup cobre e costumam faltar em rotina caseira:

- **Os anexos vão junto.** Documentos ficam fora do banco; restaurar só o banco devolve
  um sistema com links apontando para arquivos que não existem mais.
- **A retenção só apaga depois** de o backup novo existir e passar na verificação —
  apagar antes deixa uma janela sem nenhuma cópia válida.
- **O arquivo é conferido** (`CHECKSUM` + `RESTORE VERIFYONLY`): corrupção que só
  aparece no restore aparece no pior dia possível.

⚠️ O `DESTINO` precisa ser um caminho que **o serviço do SQL Server** enxergue — quem
grava o `.bak` é ele, não o script. Com o banco em outra máquina, use um caminho de rede
ao qual a conta do serviço tenha acesso. O script detecta esse caso e falha com essa
explicação em vez de dizer que deu certo.

⚠️ E o mais importante: **backup que não sai da máquina não protege contra a perda da
máquina.** O `-CopiaPara` resolve o caso de um segundo destino alcançável por caminho
(NAS, compartilhamento, disco). Continuam fora de escopo — e são decisão de
infraestrutura do cliente: fita, storage de objeto/nuvem, e **cifrar o `.bak`** (ele é
comprimido, não cifrado; mandá-lo para terceiro em claro é conversa de LGPD).

## Reinício automático

Nos dois sistemas o serviço volta sozinho após queda, com espera crescente e **teto de
5 tentativas**. O teto é proposital: quando a causa é permanente — banco fora, migração
pendente, segredo ausente — reiniciar para sempre não conserta e ainda esconde o
problema. Serviço parado aparece no monitoramento; serviço em laço, não.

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

```powershell
Get-Service nxt-*                       # Windows
Get-Content C:\nxt\logs\nxt-api.out.log -Tail 50
```
```bash
systemctl status nxt-api nxt-web        # Linux
journalctl -u nxt-api -f
```

## Problemas comuns

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| O instalador `.ps1` para com erro de sintaxe numa linha com acento | O arquivo perdeu o BOM UTF-8 (editado ou baixado por uma ferramenta que o removeu) e o PowerShell 5.1 o leu como ANSI | Use o arquivo do pacote/repositório sem editar; na origem, `node tools/check-deploy-scripts.mjs` aponta o arquivo (ver a nota no fim desta página) |
| `bad interpreter: /bin/bash^M` no Linux | O `.sh` foi gravado com fim de linha do Windows | Copie de novo a partir do repositório (o `.gitattributes`/CI garantem LF) ou converta com `sed -i 's/\r$//' arquivo.sh` |
| "A origem não tem build da API/da web" | Faltou `npm run build` na origem | Rode o build e o instalador de novo |
| Serviço sobe e para sozinho depois de algumas tentativas | Causa permanente: banco fora, migração pendente ou segredo ausente. O teto de 5 tentativas é proposital ("Reinício automático") | Leia o log (`C:\nxt\logs\nxt-api.*.log` ou `journalctl -u nxt-api`); `npm run db:status` diz se falta migração |
| Serviço "em execução", mas `/api/health` não responde | Porta ocupada por outro programa ou nginx apontando para a porta errada | Windows: `netstat -ano \| findstr :3001` (e `:3000`); Linux: `ss -ltnp \| grep -E '3000\|3001'`. Confira o `upstream` do `nxt.conf` |
| `Login failed` ou falha de TLS ao conectar no banco | Usuário/senha do `DATABASE_URL`, permissão do usuário de aplicação, ou certificado do SQL Server não confiável para `encrypt=true` | Confira com o DBA o usuário de `deploy/sql/criar-usuario-aplicacao.sql`; com certificado próprio do SQL Server, o DBA instala um certificado confiável no servidor (não desligue a criptografia) |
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
- **Mais de um servidor com limite de tentativas compartilhado**: o limite por IP no login é em memória; com várias instâncias, cada uma conta o seu (ver `SECURITY.md`, "Escala").

## Nota para quem for editar estes scripts

`.ps1` **precisa** de BOM UTF-8: o PowerShell 5.1 do Windows Server lê arquivo sem BOM
como ANSI e o parser quebra em qualquer acento — o instalador nem chega a rodar. O
pwsh 7 da máquina de desenvolvimento aceita sem BOM, então o erro só aparece no cliente.
`.sh` precisa de fim de linha LF, senão vira `bad interpreter: /bin/bash^M`.

O CI confere os dois (`tools/check-deploy-scripts.mjs`).
