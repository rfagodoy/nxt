<#
.SYNOPSIS
  VOLTA à versão anterior do Nxt: aplicação guardada em <Root>\anterior + restauração
  do backup feito antes da atualização (D-09).

.DESCRIPTION
  O install-nxt.ps1, ao atualizar, faz backup do banco e guarda a aplicação que estava
  instalada em <Root>\anterior, com volta.json (versão e caminho do backup). Este
  script desfaz a atualização:
   1. para os serviços;
   2. devolve a aplicação de <Root>\anterior;
   3. restaura o banco do backup por cima da produção (login de manutenção do
      backup.env, dono do banco) — TUDO o que foi gravado depois do backup se perde;
   4. reaplica as permissões, sobe os serviços e espera o /api/health e o web.

  Anexos (storage) não são tocados: os enviados depois do backup continuam lá.

.PARAMETER Backup
  Outro .bak em vez do registrado no volta.json.

.PARAMETER SemBanco
  Só devolve a aplicação (quando a falha foi antes de migrar, o banco não mudou).

.PARAMETER SemPerguntar
  Não pede confirmação (o instalador usa quando o operador já disse "sim").

.EXAMPLE
  # Como Administrador:
  .\voltar-versao.ps1 -Root C:\nxt
#>
[CmdletBinding()]
param(
  [string]$Root = 'C:\nxt',
  [string]$Backup,
  [switch]$SemBanco,
  [switch]$SemPerguntar,
  [string]$SqlCmd = 'sqlcmd',
  [int]$EsperaSegundos = 180
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Passo($t) { Write-Host "`n=== $t" -ForegroundColor Cyan }
function Ok($t)    { Write-Host "  OK  $t" -ForegroundColor Green }
function Aviso($t) { Write-Host "  !   $t" -ForegroundColor Yellow }

$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Rode como Administrador.'
}

. (Join-Path $PSScriptRoot 'nxt-comum.ps1')

$anterior = Join-Path $Root 'anterior'
$arqVolta = Join-Path $anterior 'volta.json'
if (-not (Test-Path $arqVolta)) { throw "Não há versão anterior guardada ($arqVolta não existe)." }
$volta = Get-Content -Raw -Encoding UTF8 $arqVolta | ConvertFrom-Json
if (-not $Backup) { $Backup = [string]$volta.backup }
$versaoAtual = Ler-VersaoDaPasta $Root

Write-Host "Versão no lugar: $versaoAtual  ->  volta para: $($volta.versao) (guardada em $($volta.quando))"
if (-not $SemBanco) {
  if (-not $Backup) { throw 'volta.json não registra o backup; passe -Backup <arquivo.bak> ou -SemBanco.' }
  Write-Host "Banco: será RESTAURADO de $Backup — o que foi gravado depois dele se perde."
}
if (-not $SemPerguntar) {
  $r = Read-Host 'Digite VOLTAR para confirmar'
  if ($r -cne 'VOLTAR') { throw 'Cancelado: nada foi alterado.' }
}

# O .sql da restauração é lido ANTES de devolver a aplicação: depois, a pasta deploy
# volta a ser a da versão anterior, que pode não ter os parâmetros de hoje.
$sqlRestore = Join-Path ([IO.Path]::GetTempPath()) ("nxt-restore-" + [guid]::NewGuid().ToString('N') + '.sql')
Copy-Item (Join-Path $PSScriptRoot '..\backup\restore-sqlserver.sql') $sqlRestore -Force

try {
  Passo 'Parar os serviços'
  foreach ($s in @('nxt-web', 'nxt-api')) {
    $svc = Get-Service $s -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -ne 'Stopped') { Stop-Service $s -Force; Ok "$s parado" }
  }

  Passo 'Devolver a aplicação anterior'
  foreach ($parte in @('apps\api', 'apps\web', 'packages', 'deploy', 'tools', 'node_modules', 'package.json', 'package-lock.json')) {
    $de = Join-Path $anterior $parte
    if (-not (Test-Path $de)) { continue }
    $para = Join-Path $Root $parte
    if (Test-Path $de -PathType Container) {
      robocopy $de $para /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
      if ($LASTEXITCODE -ge 8) { throw "Falha ao devolver $parte (robocopy $LASTEXITCODE)." }
    } else { Copy-Item $de $para -Force }
    Ok "devolvido: $parte"
  }

  if (-not $SemBanco) {
    Passo 'Restaurar o banco'
    $cfg = Ler-Env (Join-Path $Root 'config\backup.env')
    if (-not $cfg['DATABASE_URL_MIGRACAO']) { throw 'config\backup.env sem DATABASE_URL_MIGRACAO: sem a credencial de manutenção não há como restaurar.' }
    $c = Ler-ConexaoSql $cfg['DATABASE_URL_MIGRACAO']
    # Conectado ao master: ninguém pode estar no banco que vai ser substituído.
    $x = Invocar-Sqlcmd $SqlCmd $c @('-d', 'master', '-i', $sqlRestore) @{
      ARQUIVO = $Backup; ALVO = $c.Banco; PRODUCAO = $c.Banco; PASTA = '-'; MOVER = 'nao'; PERMITIR_PRODUCAO = 'sim'
    }
    if ($x.Saida) { Write-Host $x.Saida }
    if ($x.Codigo -ne 0) { throw "A restauração do banco falhou (sqlcmd $($x.Codigo)). A aplicação já é a anterior; o banco está como estava antes desta tentativa." }
    Ok "banco restaurado de $Backup"
  }

  Passo 'Permissões'
  if ((Get-Service nxt-api -ErrorAction SilentlyContinue) -and (Get-Service nxt-web -ErrorAction SilentlyContinue)) {
    Aplicar-Acl (Regras-DeAcl $Root @(Contas-DoSqlServerLocal))
    Ok 'permissões reaplicadas'
  }

  Passo 'Subir e conferir'
  $api = Ler-Env (Join-Path $Root 'config\api.env')
  $web = Ler-Env (Join-Path $Root 'config\web.env')
  $portaApi = '3001'; if ($api['PORT']) { $portaApi = $api['PORT'] }
  $portaWeb = '3000'; if ($web['PORT']) { $portaWeb = $web['PORT'] }
  Start-Service nxt-api
  if (-not (Aguardar-Resposta "http://127.0.0.1:$portaApi/api/health" $EsperaSegundos)) { throw "A API da versão anterior não respondeu. Veja $Root\logs." }
  Start-Service nxt-web
  if (-not (Aguardar-Resposta "http://127.0.0.1:$portaWeb/" $EsperaSegundos)) { throw "O web da versão anterior não respondeu. Veja $Root\logs." }
  Ok "versão $(Ler-VersaoDaPasta $Root) no ar"
} finally {
  Remove-Item $sqlRestore -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host "Volta concluída. Registre o incidente: versão que falhou ($versaoAtual), o motivo e o backup usado." -ForegroundColor Gray
