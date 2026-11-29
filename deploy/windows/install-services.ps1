<#
.SYNOPSIS
  Registra API e Web do Nxt como serviços do Windows (com reinício automático).

.DESCRIPTION
  Usa o WinSW (github.com/winsw/winsw, MIT): um executável que embrulha um processo
  comum num serviço do Windows. Sem isso, uma falha fatal do Node derruba a API e ela
  não volta sozinha.

  O script NÃO baixa nada da internet: aponte -WinSwPath para o WinSW.exe que você já
  baixou. Instalação on-premise costuma ser em máquina sem saída para a internet, e um
  instalador que depende de download falha justamente onde não pode falhar.

  Aceita só o WinSW 2.12.0 conferido por SHA-256 ($WINSW_CONFIAVEIS em nxt-comum.ps1).
  Os serviços rodam com as contas virtuais NT SERVICE\nxt-api e NT SERVICE\nxt-web,
  não como LocalSystem. O XML de cada serviço é montado do modelo (nxt-*.xml) com a
  pasta da instalação e, no web, as variáveis do web.env.

.EXAMPLE
  # Como Administrador:
  .\install-services.ps1 -WinSwPath C:\nxt\tools\WinSW.exe -Root C:\nxt

.NOTES
  Requer PowerShell como Administrador. Para desinstalar:
    C:\nxt\services\nxt-web.exe uninstall
    C:\nxt\services\nxt-api.exe uninstall
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$WinSwPath,
  [string]$Root = 'C:\nxt'
)

$ErrorActionPreference = 'Stop'

function Assert-Admin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($id)
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Rode este script como Administrador (registrar serviço exige elevação).'
  }
}

Assert-Admin

if (-not (Test-Path $WinSwPath)) { throw "WinSW.exe não encontrado em: $WinSwPath" }

. (Join-Path $PSScriptRoot 'nxt-comum.ps1')

# R-04: o WinSW roda como serviço a cada boot. Um .exe trocado no caminho vira código
# rodando no servidor para sempre — por isso ele é conferido ANTES de ser copiado.
$winswConhecido = Conferir-Sha256 $WinSwPath $WINSW_CONFIAVEIS
if (-not $winswConhecido) {
  $achado = (Get-FileHash -Algorithm SHA256 -Path $WinSwPath).Hash.ToLowerInvariant()
  $esperados = ($WINSW_CONFIAVEIS.GetEnumerator() | ForEach-Object { "    $($_.Value): $($_.Key)" }) -join "`n"
  throw @"
WinSW recusado: o SHA-256 de $WinSwPath não é de uma versão conhecida.
  Encontrado: $achado
  Aceitos:
$esperados
Baixe da página oficial (https://github.com/winsw/winsw/releases/tag/v2.12.0) e rode de novo.
"@
}
Write-Host "· WinSW conferido: $winswConhecido"
if (-not (Test-Path $Root))      { throw "Pasta da aplicação não encontrada em: $Root" }

$servicesDir = Join-Path $Root 'services'
$logsDir     = Join-Path $Root 'logs'
$configDir   = Join-Path $Root 'config'
foreach ($d in @($servicesDir, $logsDir, $configDir)) {
  if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d | Out-Null }
}

# O .env com segredos precisa existir ANTES do serviço subir — a API tem fail-fast
# de segredo e de migração, então subiria só para morrer com mensagem.
foreach ($env in @('api.env', 'web.env')) {
  $p = Join-Path $configDir $env
  if (-not (Test-Path $p)) { Write-Warning "Arquivo de ambiente ausente: $p (crie antes de iniciar os serviços)" }
}

$here = Split-Path -Parent $MyInvocation.MyCommand.Path

# Variáveis do web entram no XML como <env> (o WinSW 2.x não lê arquivo de ambiente).
# Só o web.env: nada dele é segredo. O NODE_ENV já está fixo no modelo.
$varsWeb = Ler-Env (Join-Path $configDir 'web.env')
$varsWeb.Remove('NODE_ENV')

foreach ($svc in @('nxt-api', 'nxt-web')) {
  $exe = Join-Path $servicesDir "$svc.exe"
  $xml = Join-Path $servicesDir "$svc.xml"

  # Já instalado? Para e remove ANTES de trocar o .exe: com o serviço rodando o
  # arquivo está em uso e a cópia falha no meio.
  if (Get-Service -Name $svc -ErrorAction SilentlyContinue) {
    Write-Host "· $svc já existe — parando e reinstalando"
    if (Test-Path $exe) {
      Invocar-Externo $exe @('stop') | Out-Null
      Invocar-Externo $exe @('uninstall') | Out-Null
    } else {
      Invocar-Externo 'sc.exe' @('stop', $svc) | Out-Null
      Invocar-Externo 'sc.exe' @('delete', $svc) | Out-Null
    }
    Start-Sleep -Seconds 2
  }

  Copy-Item $WinSwPath $exe -Force
  if (-not (Conferir-Sha256 $exe $WINSW_CONFIAVEIS)) { throw "A cópia do WinSW em $exe não confere com o original." }

  $vars = @{}
  if ($svc -eq 'nxt-web') { $vars = $varsWeb }
  $modelo = [IO.File]::ReadAllText((Join-Path $here "$svc.xml"), [Text.Encoding]::UTF8)
  [IO.File]::WriteAllText($xml, (Montar-XmlDoServico $modelo $Root $vars), (New-Object Text.UTF8Encoding $false))

  $x = Invocar-Externo $exe @('install')
  if ($x.Codigo -ne 0) { throw "Falha ao registrar $svc (WinSW $($x.Codigo)): $($x.Saida). Se o Windows disser que o serviço está 'marcado para exclusão', feche o services.msc e rode de novo." }

  # D-07: conta virtual em vez de LocalSystem. Conta virtual não tem senha (por isso
  # não vai `password=`) e o Windows já concede a ela o "fazer logon como serviço".
  $conta = $CONTA_DO_SERVICO[$svc]
  $x = Invocar-Externo 'sc.exe' @('config', $svc, 'obj=', $conta)
  if ($x.Codigo -ne 0) { throw "Falha ao trocar a conta de $svc para $conta (sc.exe $($x.Codigo)): $($x.Saida)" }
  $startName = (Get-CimInstance Win32_Service -Filter "Name='$svc'").StartName
  if ($startName -ne $conta) { throw "$svc ficou com a conta '$startName', esperado '$conta'." }
  Write-Host "· $svc registrado, rodando como $conta"
}

Write-Host ''
Write-Host 'Serviços registrados (ainda não iniciados). As contas NT SERVICE\nxt-* só' -ForegroundColor Yellow
Write-Host 'enxergam o que a permissão da pasta conceder: o install-nxt.ps1 aplica a ACL logo' -ForegroundColor Yellow
Write-Host 'depois deste passo. Rodando este script sozinho, rode o instalador em seguida.' -ForegroundColor Yellow
Write-Host ''
Write-Host 'Iniciar na ordem (a web depende da API):'
Write-Host '  Start-Service nxt-api; Start-Service nxt-web'
Write-Host ''
Write-Host 'Estado e logs:'
Write-Host '  Get-Service nxt-*'
Write-Host "  Get-Content $logsDir\nxt-api.out.log -Tail 50 -Wait"
