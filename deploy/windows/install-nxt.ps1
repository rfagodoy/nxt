<#
.SYNOPSIS
  Instala ou ATUALIZA o Nxt numa máquina Windows: estrutura, segredos, permissões,
  banco, serviços e backup.

.DESCRIPTION
  Um caminho de instalação reproduzível. Antes disto, instalar significava copiar
  pastas à mão e lembrar de cada passo — o que funciona uma vez, com quem escreveu o
  sistema na sala, e falha na segunda.

  IDEMPOTENTE: rodar de novo atualiza a aplicação sem recriar segredos nem
  reprovisionar o administrador. É o mesmo comando para instalar e para atualizar.

  Numa ATUALIZAÇÃO (B-08, D-09), nesta ordem:
   1. recusa versão MENOR que a instalada, antes de tocar em qualquer coisa;
   2. para os serviços e faz o BACKUP do banco — se o backup falhar, para aqui, religa
      a versão antiga e não altera nada;
   3. guarda a aplicação atual em <Root>\anterior (com volta.json: versão e backup);
   4. copia a nova, aplica permissões e migrações, sobe os serviços e ESPERA o
      /api/health e a página do web;
   5. se a migração falhar ou o sistema não subir, OFERECE a volta (voltar-versao.ps1:
      aplicação anterior + restauração do backup do passo 2). -VoltarAutomaticamente
      volta sem perguntar.

  O que ele NÃO faz, de propósito:
   · não instala Node, SQL Server nem Nginx (política de infraestrutura é do cliente);
   · não emite certificado TLS (ver deploy/nginx/nxt.conf);
   · não abre porta em firewall.

.PARAMETER Origem
  Pasta da aplicação: o PACOTE de produção extraído (confira o SHA-256 do .zip antes) ou
  uma pasta já construída (`npm run build`). Padrão: o repositório de onde este script
  está sendo executado.

.PARAMETER DatabaseUrl
  Conexão da APLICAÇÃO (login nxt_app: só dados). Obrigatória na primeira instalação.

.PARAMETER DatabaseUrlMigracao
  Conexão de MANUTENÇÃO (login nxt_migrate: migrações, backup, volta). Obrigatória na
  primeira instalação e na primeira atualização de uma instalação anterior à 3.0.
  Fica no config\backup.env, que o serviço não lê. Os dois logins são criados por
  deploy\sql\criar-usuarios-do-banco.sql.

.PARAMETER AdminEmail
  E-mail do administrador inicial. Obrigatório na primeira instalação — e precisa ser
  um endereço REAL: o seed recusa domínio que não existe fora da máquina.

.PARAMETER AdminPassword
  Opcional. Sem ela, o sistema GERA a senha inicial e o instalador a mostra uma vez, no
  fim. Nos dois casos o administrador troca a senha no primeiro acesso.

.PARAMETER BackupCopiaPara
  Destino da cópia do backup FORA desta máquina (\\servidor\backups\nxt). Obrigatório,
  a menos que -SemCopiaExterna (só homologação/teste). Fica guardado no backup.env.

.PARAMETER CertificadoBackup
  Certificado do SQL Server que cifra o backup (deploy\sql\criar-certificado-backup.sql).

.EXAMPLE
  # Como Administrador, primeira instalação:
  .\install-nxt.ps1 -Origem C:\entrega\nxt-3.0.0 `
     -DatabaseUrl "sqlserver://SRVSQL:1433;database=nxt;user=nxt_app;password=***;encrypt=true" `
     -DatabaseUrlMigracao "sqlserver://SRVSQL:1433;database=nxt;user=nxt_migrate;password=***;encrypt=true" `
     -AdminEmail "ti@empresa.com.br" -OrgName "Empresa LTDA" `
     -BackupCopiaPara \\nas01\backups\nxt -CertificadoBackup NxtBackup `
     -WinSwPath C:\nxt\tools\WinSW.exe

.EXAMPLE
  # Atualização (segredos, banco, admin e configuração de backup ficam):
  .\install-nxt.ps1 -Origem C:\entrega\nxt-3.0.1
#>
[CmdletBinding()]
param(
  [string]$Origem,
  [string]$Root = 'C:\nxt',
  [string]$DatabaseUrl,
  [string]$DatabaseUrlMigracao,
  [string]$AdminEmail,
  [string]$AdminPassword,
  [string]$OrgName = 'Nxt',
  [string]$WebUrl = 'http://localhost:3000',
  [string]$WinSwPath,
  [switch]$PularServicos,
  [string]$BackupCopiaPara = '',
  [switch]$SemCopiaExterna,
  [string]$CertificadoBackup = '',
  # Só pula o AGENDAMENTO e a prova do backup na 1ª instalação. O backup antes de
  # atualizar não tem como ser pulado.
  [switch]$PularBackup,
  [switch]$VoltarAutomaticamente,
  [int]$EsperaSegundos = 180
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Passo($t) { Write-Host "`n=== $t" -ForegroundColor Cyan }
function Ok($t)    { Write-Host "  OK  $t" -ForegroundColor Green }
function Aviso($t) { Write-Host "  !   $t" -ForegroundColor Yellow }

function Assert-Admin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Rode como Administrador (registrar serviço e ajustar permissão de arquivo exigem elevação).'
  }
}

. (Join-Path $PSScriptRoot 'nxt-comum.ps1')

# Grava o .env e restringe a SYSTEM e Administradores na hora (SIDs, não nomes: o nome
# do grupo muda com o idioma do Windows). A ACL final, com a leitura de cada serviço,
# vem no passo de permissões.
function Escrever-Env($caminho, $mapa) {
  Gravar-Env $caminho $mapa
  $x = Invocar-Externo 'icacls.exe' @($caminho, '/inheritance:r', '/grant:r', '*S-1-5-18:(R,W)', '*S-1-5-32-544:(R,W)')
  if ($x.Codigo -ne 0) { throw "Falha ao restringir a permissão de $caminho (icacls $($x.Codigo)): $($x.Saida)" }
}

# Roda um script PowerShell num processo separado: o `exit 1` dele não encerra o
# instalador, e o código de saída diz se deu certo. A saída vai direto para a tela
# (Out-Host): sem isso ela entraria no valor devolvido junto com o código.
function Rodar-Script([string]$script, [string[]]$argumentos) {
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script @argumentos | Out-Host
  return $LASTEXITCODE
}

function Parar-Servicos {
  foreach ($s in @('nxt-web', 'nxt-api')) {
    $svc = Get-Service $s -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -ne 'Stopped') { Stop-Service $s -Force; Ok "$s parado" }
  }
}

function Subir-Servicos {
  foreach ($s in @('nxt-api', 'nxt-web')) {
    if (Get-Service $s -ErrorAction SilentlyContinue) { Start-Service $s }
  }
}

$script:voltaDisponivel = $false
$script:senhaDoSeed = @()

# Falha DEPOIS do backup e da cópia da versão anterior: oferece a volta.
function Oferecer-Volta([string]$motivo) {
  $voltar = Join-Path $PSScriptRoot 'voltar-versao.ps1'
  Write-Host ''
  Aviso $motivo
  if (-not $script:voltaDisponivel) { throw $motivo }
  $comando = "powershell -NoProfile -ExecutionPolicy Bypass -File `"$voltar`" -Root `"$Root`""
  $fazer = [bool]$VoltarAutomaticamente
  if (-not $fazer) {
    try {
      $r = Read-Host 'Voltar agora à versão anterior (aplicação + banco do backup de antes da atualização)? [S/n]'
      $fazer = ($r -eq '' -or $r -match '^[sS]')
    } catch {
      Aviso 'Sem console para perguntar.'
    }
  }
  if ($fazer) {
    $codigo = Rodar-Script $voltar @('-Root', $Root, '-SemPerguntar')
    if ($codigo -eq 0) { throw "$motivo — a versão anterior foi restaurada e está no ar." }
    throw "$motivo — E A VOLTA TAMBÉM FALHOU (código $codigo). Veja a saída acima e $Root\logs. Para tentar de novo: $comando"
  }
  throw "$motivo — nada foi desfeito. Para voltar: $comando"
}

Assert-Admin

# ── Origem e versões ───────────────────────────────────────────────────────────
if (-not $Origem) { $Origem = Split-Path -Parent (Split-Path -Parent $PSScriptRoot) }
if (-not (Test-Path $Origem)) { throw "Pasta de origem não encontrada: $Origem" }
$Origem = (Resolve-Path $Origem).Path

Passo 'Pré-requisitos'
$problemas = @(Validar-Origem $Origem)
if ($problemas.Count -gt 0) { throw ("A origem não serve para instalar:`n  · " + ($problemas -join "`n  · ")) }
$versaoNova = Ler-VersaoDaPasta $Origem
Ok "origem: $Origem (versão $versaoNova)"

$node = (Get-Command node -ErrorAction SilentlyContinue)
if (-not $node) { throw 'Node.js não encontrado no PATH. Instale a versão 20.6 ou superior antes de continuar.' }
$versao = (& node -v).TrimStart('v')
# 20.6: o serviço da API lê o api.env com `node --env-file` (o WinSW 2.x não lê arquivo
# de ambiente), e a opção só existe a partir dessa versão.
if ((Comparar-Versao $versao '20.6.0') -lt 0) { throw "Node.js $versao é antigo demais; o Nxt exige 20.6 ou superior." }
Ok "Node.js $versao"

$primeiraVez = -not (Test-Path "$Root\config\api.env")
$versaoInstalada = $null
if (-not $primeiraVez) { $versaoInstalada = Ler-VersaoDaPasta $Root }
if ($versaoInstalada) {
  if ((Comparar-Versao $versaoNova $versaoInstalada) -lt 0) {
    throw "Recusado: a versão instalada é $versaoInstalada e a origem é $versaoNova (MENOR). Instalar por cima de uma versão mais nova deixaria o banco migrado com código antigo. Para voltar de uma atualização, use deploy\windows\voltar-versao.ps1."
  }
  Ok "atualização: $versaoInstalada -> $versaoNova"
} elseif (-not $primeiraVez) {
  Aviso "Não consegui ler a versão instalada em $Root\package.json — seguindo como atualização."
} else {
  Ok 'primeira instalação'
}

$sqlcmd = Get-Command sqlcmd -ErrorAction SilentlyContinue
if (-not $sqlcmd) {
  if (-not $primeiraVez) { throw 'sqlcmd não encontrado no PATH: sem ele não há backup antes de atualizar, e a atualização não segue sem backup.' }
  if (-not $PularBackup) { throw 'sqlcmd não encontrado no PATH (necessário para o backup). Instale as ferramentas de linha de comando do SQL Server.' }
}

# ── Estrutura e configuração ───────────────────────────────────────────────────
Passo 'Estrutura'
foreach ($d in @($Root, "$Root\config", "$Root\logs", "$Root\storage", "$Root\services", "$Root\backup")) {
  if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d | Out-Null }
}
Ok "Estrutura em $Root"

Passo 'Configuração e segredos'
$api = Ler-Env "$Root\config\api.env"
if ($DatabaseUrl) { $api['DATABASE_URL'] = $DatabaseUrl }
if (-not $api['DATABASE_URL']) { throw 'DATABASE_URL não informada e não existe configuração anterior. Passe -DatabaseUrl (login nxt_app).' }

# Segredos: gerados uma vez e PRESERVADOS. Regerar o AUTH_JWT_SECRET desloga todo
# mundo; regerar o MAIL_ENCRYPTION_KEY torna a senha de e-mail guardada indecifrável.
if (-not $api['AUTH_JWT_SECRET'])     { $api['AUTH_JWT_SECRET'] = Novo-Segredo; Ok 'AUTH_JWT_SECRET gerado' }     else { Ok 'AUTH_JWT_SECRET preservado' }
if (-not $api['MAIL_ENCRYPTION_KEY']) { $api['MAIL_ENCRYPTION_KEY'] = Novo-Segredo; Ok 'MAIL_ENCRYPTION_KEY gerado' } else { Ok 'MAIL_ENCRYPTION_KEY preservado' }

$api['NODE_ENV'] = 'production'
if (-not $api['PORT']) { $api['PORT'] = '3001' }
$api['WEB_URL'] = $WebUrl
if (-not $api['STORAGE_DRIVER']) { $api['STORAGE_DRIVER'] = 'local' }
if (-not $api['STORAGE_DIR']) { $api['STORAGE_DIR'] = "$Root\storage" }
Escrever-Env "$Root\config\api.env" $api
Ok 'config\api.env escrito'

$web = Ler-Env "$Root\config\web.env"
foreach ($k in (Ajustar-WebEnv $web $api['PORT'])) { Aviso "web.env: $k removida (vale só no build; o web fala com a API por NXT_API_URL)" }
Escrever-Env "$Root\config\web.env" $web
Ok 'config\web.env escrito'

# backup.env: credencial de MANUTENÇÃO (nxt_migrate: migrações, seed, backup, teste de
# restauração, volta) e a configuração do backup. O serviço da API nunca a vê (B-18).
$bkp = Ler-Env "$Root\config\backup.env"
if ($DatabaseUrlMigracao) { $bkp['DATABASE_URL_MIGRACAO'] = $DatabaseUrlMigracao }
if (-not $bkp['DATABASE_URL_MIGRACAO']) {
  throw 'Falta a conexão de manutenção (login nxt_migrate). Crie os logins com deploy\sql\criar-usuarios-do-banco.sql e passe -DatabaseUrlMigracao.'
}
$copia = Decidir-CopiaExterna $BackupCopiaPara ([string]$bkp['BACKUP_COPIA_PARA']) ([bool]$SemCopiaExterna) ([string]$bkp['BACKUP_SEM_COPIA_EXTERNA'])
$bkp['BACKUP_COPIA_PARA'] = $copia.CopiaPara
if ($copia.SemCopia) {
  $bkp['BACKUP_SEM_COPIA_EXTERNA'] = 'sim'
  Aviso 'Cópia externa DISPENSADA (-SemCopiaExterna): aceitável só em homologação/teste.'
} else {
  $bkp.Remove('BACKUP_SEM_COPIA_EXTERNA')
  Ok "cópia externa do backup: $($copia.CopiaPara)"
}
if ($CertificadoBackup) { $bkp['BACKUP_CERTIFICADO'] = $CertificadoBackup }
if (-not $bkp['BACKUP_CERTIFICADO']) { Aviso 'Backup SEM cifra: crie o certificado (deploy\sql\criar-certificado-backup.sql) e passe -CertificadoBackup.' }
if (-not $bkp['BACKUP_DIAS']) { $bkp['BACKUP_DIAS'] = '14' }
Escrever-Env "$Root\config\backup.env" $bkp
Ok 'config\backup.env escrito (só Administradores e SYSTEM)'

$partes = @('apps\api', 'apps\web', 'packages', 'deploy', 'tools', 'node_modules', 'package.json', 'package-lock.json')

# ── Antes de atualizar: parar, backup, guardar a versão anterior ───────────────
if (-not $primeiraVez) {
  Passo 'Parar os serviços'
  Parar-Servicos

  Passo 'Backup antes de atualizar'
  $motivo = "antes-de-$versaoNova"
  $codigo = Rodar-Script (Join-Path $PSScriptRoot '..\backup\backup-nxt.ps1') @(
    '-Config', "$Root\config\backup.env", '-Destino', "$Root\backup", '-Storage', "$Root\storage", '-Logs', "$Root\logs", '-Motivo', $motivo)
  if ($codigo -ne 0) {
    Aviso 'O backup falhou: a atualização foi CANCELADA e nada foi alterado. Religando a versão instalada.'
    Subir-Servicos
    throw "Atualização cancelada: o backup antes de migrar falhou (código $codigo). Corrija o backup (veja acima e $Root\logs\backup-estado.json) e rode de novo."
  }
  $estadoBackup = Get-Content -Raw -Encoding UTF8 "$Root\logs\backup-estado.json" | ConvertFrom-Json
  Ok "backup: $($estadoBackup.arquivo)"

  Passo 'Guardar a versão anterior'
  $anterior = Join-Path $Root 'anterior'
  foreach ($parte in $partes) {
    $de = Join-Path $Root $parte
    if (-not (Test-Path $de)) { continue }
    $para = Join-Path $anterior $parte
    $paraPai = Split-Path -Parent $para
    if (-not (Test-Path $paraPai)) { New-Item -ItemType Directory -Path $paraPai -Force | Out-Null }
    if (Test-Path $de -PathType Container) {
      robocopy $de $para /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
      if ($LASTEXITCODE -ge 8) { Subir-Servicos; throw "Falha ao guardar a versão anterior ($parte, robocopy $LASTEXITCODE). Nada foi alterado." }
    } else { Copy-Item $de $para -Force }
  }
  $volta = [ordered]@{ versao = $versaoInstalada; backup = [string]$estadoBackup.arquivo; quando = (Get-Date).ToString('o'); paraVersao = $versaoNova }
  [IO.File]::WriteAllText((Join-Path $anterior 'volta.json'), (New-Object PSObject -Property $volta | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
  $script:voltaDisponivel = $true
  Ok "versão $versaoInstalada guardada em $anterior"
}

# ── Aplicação ──────────────────────────────────────────────────────────────────
Passo 'Aplicação'
# `deploy` vai junto: as tarefas de backup e a volta apontam para $Root\deploy. `tools`
# idem: `npm run db:deploy` chama tools\prisma-env.mjs.
try {
  foreach ($parte in $partes) {
    $de = Join-Path $Origem $parte
    if (-not (Test-Path $de)) { continue }
    $para = Join-Path $Root $parte
    $paraPai = Split-Path -Parent $para
    if (-not (Test-Path $paraPai)) { New-Item -ItemType Directory -Path $paraPai -Force | Out-Null }
    # /MIR espelha: arquivo que sumiu na origem some no destino.
    if (Test-Path $de -PathType Container) {
      robocopy $de $para /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
      if ($LASTEXITCODE -ge 8) { throw "Falha ao copiar $parte (robocopy $LASTEXITCODE)" }
    } else {
      Copy-Item $de $para -Force
    }
    Ok "copiado: $parte"
  }
} catch { Oferecer-Volta "Falha ao copiar a aplicação: $($_.Exception.Message)" }

# ── Serviços e permissões ──────────────────────────────────────────────────────
if (-not $PularServicos) {
  Passo 'Serviços do Windows'
  if (-not $WinSwPath) { $WinSwPath = Join-Path $Root 'tools\WinSW.exe' }
  if (-not (Test-Path $WinSwPath)) {
    if (-not $primeiraVez) { Oferecer-Volta "WinSW.exe não encontrado em $WinSwPath." }
    Aviso "WinSW.exe não encontrado em $WinSwPath — serviços NÃO registrados."
    Aviso 'Baixe o WinSW 2.12.0 (github.com/winsw/winsw/releases/tag/v2.12.0) e rode o instalador de novo com -WinSwPath.'
  } else {
    try { & (Join-Path $PSScriptRoot 'install-services.ps1') -WinSwPath $WinSwPath -Root $Root }
    catch { Oferecer-Volta "Falha ao registrar os serviços: $($_.Exception.Message)" }
    Ok 'Serviços registrados'
  }
}

Passo 'Permissões da pasta'
# Depois dos serviços: o icacls só reconhece NT SERVICE\nxt-api quando o serviço existe.
$servicosExistem = (Get-Service nxt-api -ErrorAction SilentlyContinue) -and (Get-Service nxt-web -ErrorAction SilentlyContinue)
$contasSql = @(Contas-DoSqlServerLocal)
if ($servicosExistem) {
  Aplicar-Acl (Regras-DeAcl $Root $contasSql)
  Ok "$Root sem herança: Administradores e SYSTEM controlam; NT SERVICE\nxt-* leem, gravam só em logs, storage e cache do web"
} else {
  Aplicar-Acl (Regras-DeAcl $Root $contasSql -SemContasDosServicos)
  Aviso 'Serviços não registrados: a pasta ficou só para Administradores e SYSTEM. Registre os serviços e rode o instalador de novo para as contas deles ganharem acesso.'
}
if ($contasSql.Count -gt 0) { Ok "backup gravável pelo SQL Server local: $($contasSql -join ', ')" }

# ── Banco ──────────────────────────────────────────────────────────────────────
Passo 'Banco de dados'
# Migração e seed com o login de manutenção (o da aplicação não tem DDL) e com o Prisma
# CLI LOCAL: `npx prisma` sem ele no pacote iria buscar na internet.
$env:DATABASE_URL = $bkp['DATABASE_URL_MIGRACAO']
Push-Location $Root
try {
  & node (Join-Path $Root 'node_modules\prisma\build\index.js') migrate deploy --schema packages\database\prisma\schema.prisma
  if ($LASTEXITCODE -ne 0) { Oferecer-Volta 'Falha ao aplicar as migrações.' }
  Ok 'Migrações aplicadas'

  if ($primeiraVez) {
    if (-not $AdminEmail) { throw 'Primeira instalação exige -AdminEmail (endereço real, que recebe mensagens).' }
    $env:NODE_ENV = 'production'; $env:ADMIN_EMAIL = $AdminEmail; $env:ORG_NAME = $OrgName
    if ($AdminPassword) { $env:ADMIN_PASSWORD = $AdminPassword } else { Remove-Item Env:\ADMIN_PASSWORD -ErrorAction SilentlyContinue }
    # A saída do seed fica só na memória: sem -AdminPassword ela traz a senha gerada,
    # que é repetida no fim da instalação e não vai para log nem arquivo.
    $x = Invocar-Externo 'node' @('packages\database\prisma\seed.mjs')
    Remove-Item Env:\ADMIN_PASSWORD -ErrorAction SilentlyContinue
    $partesSeed = Separar-SenhaDoSeed @($x.Saida -split "`n")
    $partesSeed.Resto | Where-Object { $_ -ne '' } | ForEach-Object { Write-Host "  $_" }
    if ($x.Codigo -ne 0) { throw 'Falha ao provisionar o administrador inicial (veja a mensagem acima).' }
    $script:senhaDoSeed = @($partesSeed.Bloco)
    Ok "Administrador provisionado: $AdminEmail"
  } else {
    Ok 'Administrador já existia — preservado'
  }
} finally {
  Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
  Pop-Location
}

# ── Backup agendado (e provado na 1ª instalação) ───────────────────────────────
if (-not $PularBackup) {
  Passo 'Backup agendado'
  # Sem agendamento, o backup existe e nunca roda. Idempotente: reinstalar só reescreve.
  & (Join-Path $Root 'deploy\backup\agendar-backup.ps1') -Root $Root
  if ($primeiraVez) {
    Passo 'Primeiro backup e teste de restauração (B-15)'
    $argsBk = @('-Config', "$Root\config\backup.env", '-Destino', "$Root\backup", '-Storage', "$Root\storage", '-Logs', "$Root\logs", '-Motivo', 'instalacao')
    if ((Rodar-Script (Join-Path $Root 'deploy\backup\backup-nxt.ps1') $argsBk) -ne 0) {
      Aviso "O primeiro backup FALHOU — o sistema está instalado, mas sem backup. Veja $Root\logs\backup-estado.json e rode o verificar-instalacao."
    } elseif ((Rodar-Script (Join-Path $Root 'deploy\backup\test-restore.ps1') @('-Config', "$Root\config\backup.env", '-Destino', "$Root\backup", '-Logs', "$Root\logs")) -ne 0) {
      Aviso "O teste de restauração FALHOU — o backup existe mas não foi provado. Veja $Root\logs\restore-estado.json."
    } else {
      Ok "backup feito e restauração provada (registro em $Root\logs\restore-teste-registro.csv)"
    }
  }
}

# ── Subir e esperar ────────────────────────────────────────────────────────────
$noAr = $false
if ($servicosExistem) {
  Passo 'Subir e conferir'
  $urlApi = "http://127.0.0.1:$($api['PORT'])/api/health"
  $urlWeb = "http://127.0.0.1:$($web['PORT'])/"
  Start-Service nxt-api
  if (-not (Aguardar-Resposta $urlApi $EsperaSegundos)) { Oferecer-Volta "A API não respondeu em $urlApi em $EsperaSegundos s (veja $Root\logs\nxt-api.*.log)." }
  Ok "API respondendo ($urlApi)"
  Start-Service nxt-web
  if (-not (Aguardar-Resposta $urlWeb $EsperaSegundos)) { Oferecer-Volta "O web não respondeu em $urlWeb em $EsperaSegundos s (veja $Root\logs\nxt-web.*.log)." }
  Ok "web respondendo ($urlWeb)"
  $versaoNoAr = Ler-VersaoDaPasta $Root
  if ($versaoNoAr -ne $versaoNova) { Oferecer-Volta "A versão instalada ficou $versaoNoAr, esperado $versaoNova." }
  Ok "versão $versaoNoAr no ar"
  $noAr = $true
}

Passo 'Instalação concluída'
Write-Host @"
  Aplicação:  $Root   (versão $versaoNova)
  Config:     $Root\config  (contém segredos — não copie para chamado de suporte)
  Logs:       $Root\logs
  Backup:     $Root\backup  — tarefas nxt-backup (diária) e nxt-restore-teste (mensal)
  Voltar:     deploy\windows\voltar-versao.ps1 (quando houver $Root\anterior)

  Conferir:   powershell -ExecutionPolicy Bypass -File $Root\deploy\verificar-instalacao.ps1

  AINDA FALTA, e não é opcional:
   1. TLS na frente (deploy\nginx\nxt.conf) — sem isso, senha trafega em claro.
   2. Guardar o certificado do backup FORA do servidor (deploy\README.md, "Backup cifrado").
   3. Servidor de e-mail em Configurações -> E-mail, se os avisos forem sair por e-mail.
"@ -ForegroundColor Gray
if (-not $servicosExistem) { Aviso 'Serviços não registrados: o sistema NÃO está no ar.' }

if ($script:senhaDoSeed.Count -gt 0) {
  Write-Host ''
  Write-Host '  SENHA INICIAL DO ADMINISTRADOR — mostrada só agora, não fica em log nem em arquivo:' -ForegroundColor Yellow
  $script:senhaDoSeed | ForEach-Object { Write-Host "  $_" -ForegroundColor Yellow }
  Write-Host '  No primeiro acesso o sistema exige a troca. Anote e entregue ao administrador por canal seguro.' -ForegroundColor Yellow
} elseif ($primeiraVez -and $AdminPassword) {
  Write-Host ''
  Write-Host '  O administrador entra com a senha passada em -AdminPassword e troca no primeiro acesso.' -ForegroundColor Yellow
}
