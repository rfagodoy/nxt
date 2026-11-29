# Roteiro de teste da instalação numa VM (D-10)

Para cada versão, **antes** de entregar ao cliente: instalação do zero e atualização,
com o **pacote final** (o `.zip` que vai para o cliente, não a pasta de desenvolvimento),
em máquinas limpas. É o único jeito de saber que o instalador funciona onde não há
ninguém para depurar.

Anote a evidência de cada passo (print ou saída colada) num registro com a data, a
versão, o SHA-256 do pacote e quem executou. Se um passo falhar, pare, registre e abra
o defeito — não "conserte na mão" na VM e siga.

## Preparar

| | Windows | Linux |
|---|---|---|
| VM | Windows Server 2022, sem nada do Nxt, **com snapshot** "limpa" | Ubuntu 24.04 LTS (systemd 255), **com snapshot** "limpa" |
| Banco | SQL Server 2022 Standard ou Developer na própria VM (o Express não cifra backup) | SQL Server 2022 para Linux na própria VM (grupo `mssql`) |
| Ferramentas | Node 22 LTS, `sqlcmd`, WinSW-x64.exe **v2.12.0** da página oficial | Node 22 LTS, `mssql-tools18`, `rsync`, `curl` |
| Cópia externa | uma pasta compartilhada em outra máquina (ex.: `\\host\nxt-backup`) com escrita para a conta de máquina da VM | uma pasta montada (ex.: `/mnt/nas`), no fstab |
| Pacotes | o pacote da versão **anterior** (2.3.0) e o da versão **nova** (3.0.0), com o SHA-256 publicado | idem |

Antes de tudo, confira o pacote:

```powershell
(Get-FileHash .\nxt-3.0.0.zip -Algorithm SHA256).Hash   # igual ao publicado?
```
```bash
sha256sum nxt-3.0.0.zip
```

## A. Instalação do zero (com o pacote novo)

1. Criar o banco vazio `nxt` e rodar `deploy/sql/criar-usuarios-do-banco.sql` como `sa`
   (README › "Os dois logins do banco"). Conferir que **`nxt_app` não cria tabela**:
   `sqlcmd ... -U nxt_app -Q "CREATE TABLE x(i int)"` → *permission denied*.
2. Rodar `deploy/sql/criar-certificado-backup.sql` e seguir o **roteiro de guarda**
   (README › "Backup cifrado"), inclusive o passo 3 num segundo servidor se houver.
3. Instalar com `-DatabaseUrl` (nxt_app), `-DatabaseUrlMigracao` (nxt_migrate),
   `-AdminEmail`, `-BackupCopiaPara`, `-CertificadoBackup` e `-WinSwPath` — **sem**
   `-AdminPassword`.
   - Esperado: termina com a **senha inicial do administrador** num quadro, uma vez só,
     e o aviso de troca no primeiro acesso.
   - Esperado: "backup feito e restauração provada".
   - Conferir que a senha **não** está em `C:\nxt\logs` nem em nenhum arquivo:
     `Select-String -Path C:\nxt\logs\* -Pattern '<a senha>'` → nada.
4. Entrar no sistema pelo nginx (HTTPS) com o e-mail e a senha mostrada: o sistema
   **exige a troca**. Trocar e entrar de novo.
5. `verificar-instalacao` → **TUDO CERTO** (avisos aceitáveis: nenhum, se a cópia
   externa e o certificado estiverem configurados).
6. Conferir à mão o que a verificação diz:
   - Windows: `Get-CimInstance Win32_Service -Filter "Name like 'nxt-%'" | Select Name, StartName`
     → `NT SERVICE\nxt-api` / `NT SERVICE\nxt-web`. `icacls C:\nxt` → sem `Usuários`
     nem `Usuários autenticados`. Com um usuário comum (não admin) logado na VM, tentar
     criar um arquivo em `C:\nxt\apps\api` → **acesso negado**; abrir
     `C:\nxt\config\api.env` → **acesso negado**.
   - Linux: `systemctl show -p User nxt-api` → `nxt`; `sudo -u nxt touch /opt/nxt/apps/api/x`
     → **permission denied**; `ls -l /etc/nxt` → `backup.env` `-rw------- root root`.
   - `netstat -ano | findstr :300` / `ss -ltn` → 3000 e 3001 só em `127.0.0.1`. De outra
     máquina, `curl http://<vm>:3000/` e `:3001/api/health` → **sem resposta**; pelo
     nginx, funciona.
   - Windows: matar o processo `node` da API três vezes em menos de uma hora → o serviço
     volta nas duas primeiras e **fica parado** na quarta falha.
7. Backup: `schtasks /Run /TN nxt-backup` (ou o comando do Linux) e conferir o evento
   1000 no Event Log (`Get-EventLog -LogName Application -Source nxt-backup -Newest 3`) /
   `journalctl -t nxt-backup`; o `.bak` na pasta local **e** na cópia externa; o `.bak`
   cifrado (`RESTORE HEADERONLY` mostra `EncryptorType = CERTIFICATE`).
8. Falha de backup provocada: trocar a senha do `nxt_migrate` no `backup.env` por uma
   errada, rodar o backup → evento **1002**, `backup-estado.json` com `falha`,
   `verificar-instalacao` → **FALHOU** apontando o backup. Desfazer a troca.
9. Linux: `journalctl --namespace=nxt -u nxt-api` mostra o log; reiniciar a VM e conferir
   que o log de antes do reboot continua lá.

## B. Atualização (2.3.0 → 3.0.0)

1. Voltar ao snapshot "limpa", instalar a **2.3.0** com o instalador da 2.3.0 e criar
   alguns contratos e parceiros, com anexo.
2. Rodar `criar-usuarios-do-banco.sql` (cria o `nxt_migrate` e tira o `db_ddladmin` do
   `nxt_app`).
3. Rodar o instalador da **3.0.0** só com `-Origem`: deve **parar** pedindo
   `-DatabaseUrlMigracao` e a cópia externa. Rodar de novo com `-DatabaseUrlMigracao`,
   `-BackupCopiaPara` e `-WinSwPath`.
   - Esperado, nesta ordem: serviços parados → backup `...-antes-de-3.0.0.bak` →
     "versão 2.3.0 guardada em C:\nxt\anterior" → cópia → serviços com conta virtual →
     permissões → migrações → "API respondendo" → "web respondendo" → "versão 3.0.0 no ar".
   - Os contratos, parceiros e anexos de antes continuam lá; os usuários são obrigados a
     trocar a senha (decisão do PO).
   - `web.env` não tem mais nenhuma chave `NEXT_PUBLIC_*` e tem `NXT_API_URL`.
4. `verificar-instalacao -VersaoEsperada 3.0.0` → **TUDO CERTO**.
5. Rodar o instalador da 3.0.0 de novo, sem parâmetros além de `-Origem`: atualiza sem
   perguntar nada, **mantém** a cópia externa configurada (`config\backup.env`).

## C. O que tem de dar errado do jeito certo

1. **Versão menor**: com a 3.0.0 instalada, rodar o instalador **da 3.0.0** (`C:\nxt\deploy\windows\install-nxt.ps1`)
   com `-Origem` apontando para o pacote 2.3.0 extraído → **recusa** antes de parar qualquer
   serviço (o sistema continua no ar). O instalador da 2.3.0 não tem essa trava.
2. **Backup falhando antes de atualizar**: pôr senha errada do `nxt_migrate` no
   `backup.env` e atualizar → "Atualização cancelada", os serviços **voltam a subir** com a
   versão de antes, nada foi copiado. Desfazer a troca.
3. **Sistema que não sobe depois de migrar**: atualizar para um pacote de teste em que a
   API não sobe (ex.: tirar o `apps\api\dist\apps\api\src\main.js` do pacote) com
   `-EsperaSegundos 60` → o instalador **pergunta se quer voltar**; responder S → a volta
   devolve a 2.3.0/3.0.0 anterior, restaura o banco e espera o sistema subir.
   Conferir que o sistema está na versão anterior e com os dados.
4. **Volta à mão**: depois de uma atualização boa, rodar `voltar-versao.ps1` / `.sh`, digitar
   `VOLTAR` → versão anterior no ar; o que foi gravado depois do backup sumiu (esperado).
5. **WinSW errado**: passar um `WinSW.exe` de outra versão → **recusa** mostrando o SHA-256
   encontrado e o esperado.
6. **Restauração em outro servidor**: no segundo servidor, sem o certificado,
   `RESTORE VERIFYONLY` do `.bak` cifrado → **falha**; depois de restaurar o certificado
   pelo roteiro de guarda → passa.

## Registro

| Data | Versão | SHA-256 do pacote | SO | Passos A / B / C | Resultado | Quem |
|---|---|---|---|---|---|---|
| | | | | | | |
