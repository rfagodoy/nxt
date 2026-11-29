<#
.SYNOPSIS
  Confere a instalação do Nxt no Windows e termina com um resultado único: TUDO CERTO
  ou a lista do que falhou (D-11).

.DESCRIPTION
  Quem instala não é quem desenvolveu. Esta verificação transforma "parece que
  funcionou" num resultado objetivo, que pode ir para o chamado de suporte — por isso
  ela NUNCA mostra valor de .env, só o nome do que falta.

  Confere: serviços (registrados, rodando, conta virtual, início automático), WinSW
  conhecido, permissões da pasta, variáveis obrigatórias, portas só em 127.0.0.1,
  /api/health e a página do web, versão instalada, tarefas de backup, último backup
  e último teste de restauração.

  Código de saída: 0 = tudo certo (avisos não reprovam), 1 = alguma falha.

.EXAMPLE
  # Como Administrador (os .env só são legíveis por administradores):
  powershell -NoProfile -ExecutionPolicy Bypass -File C:\nxt\deploy\verificar-instalacao.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File C:\nxt\deploy\verificar-instalacao.ps1 -VersaoEsperada 3.0.0
#>
[CmdletBinding()]
param(
  [string]$Root = 'C:\nxt',
  [string]$VersaoEsperada = ''
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'windows\nxt-comum.ps1')

$script:falhas = 0
$script:avisos = 0
function Item-Ok([string]$t)    { Write-Host "  [OK]    $t" -ForegroundColor Green }
function Item-Falha([string]$t) { $script:falhas++; Write-Host "  [FALHA] $t" -ForegroundColor Red }
function Item-Aviso([string]$t) { $script:avisos++; Write-Host "  [AVISO] $t" -ForegroundColor Yellow }
function Secao([string]$t)      { Write-Host "`n$t" -ForegroundColor Cyan }

$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host 'Rode como Administrador: os arquivos de configuração só são legíveis por administradores.' -ForegroundColor Red
  exit 1
}

Write-Host "Verificação da instalação do Nxt em $Root — $(Get-Date -Format 'yyyy-MM-dd HH:mm')"

# ── Serviços ───────────────────────────────────────────────────────────────────
Secao 'Serviços'
foreach ($svc in @('nxt-api', 'nxt-web')) {
  $w = Get-CimInstance Win32_Service -Filter "Name='$svc'" -ErrorAction SilentlyContinue
  if (-not $w) { Item-Falha "$svc não está registrado"; continue }
  if ($w.State -eq 'Running') { Item-Ok "$svc rodando" } else { Item-Falha "$svc está $($w.State)" }
  if ($w.StartName -eq $CONTA_DO_SERVICO[$svc]) { Item-Ok "$svc roda como $($w.StartName)" }
  else { Item-Falha "$svc roda como '$($w.StartName)' (esperado $($CONTA_DO_SERVICO[$svc]); LocalSystem pode tudo na máquina)" }
  if ($w.StartMode -eq 'Auto') { Item-Ok "$svc inicia com o Windows" } else { Item-Aviso "$svc com início '$($w.StartMode)' (esperado automático)" }
  $exe = Join-Path $Root "services\$svc.exe"
  $nome = Conferir-Sha256 $exe $WINSW_CONFIAVEIS
  if ($nome) { Item-Ok "$svc.exe é o $nome (SHA-256 conferido)" } else { Item-Falha "$exe não é um WinSW conhecido (SHA-256 diferente ou arquivo ausente)" }
}

# ── Permissões ─────────────────────────────────────────────────────────────────
Secao 'Permissões'
$GRAVA = [Security.AccessControl.FileSystemRights]'WriteData, AppendData, WriteExtendedAttributes, WriteAttributes, Delete, DeleteSubdirectoriesAndFiles, ChangePermissions, TakeOwnership'
function Sid-De([string]$conta) {
  try { return (New-Object Security.Principal.NTAccount($conta)).Translate([Security.Principal.SecurityIdentifier]).Value } catch { return $null }
}
$sidApi = Sid-De $CONTA_DO_SERVICO['nxt-api']
$sidWeb = Sid-De $CONTA_DO_SERVICO['nxt-web']
$sidsComuns = @{ 'S-1-5-32-545' = 'Usuários'; 'S-1-5-11' = 'Usuários autenticados'; 'S-1-1-0' = 'Todos' }

# Quem (fora Administradores e SYSTEM) pode gravar ou ler no caminho.
function Acessos([string]$caminho) {
  $acl = Get-Acl $caminho
  $lista = @()
  foreach ($r in $acl.Access) {
    if ($r.AccessControlType -ne 'Allow') { continue }
    try { $sid = $r.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } catch { $sid = [string]$r.IdentityReference }
    $lista += @{ Sid = $sid; Nome = [string]$r.IdentityReference; Grava = (($r.FileSystemRights -band $GRAVA) -ne 0) }
  }
  return @{ Protegida = $acl.AreAccessRulesProtected; Regras = $lista }
}

function Conferir-Pasta([string]$caminho, [string[]]$podemGravar, [string[]]$podemLer, [bool]$exigeProtegida) {
  if (-not (Test-Path $caminho)) { Item-Falha "$caminho não existe"; return }
  $a = Acessos $caminho
  $problemas = @()
  if ($exigeProtegida -and -not $a.Protegida) { $problemas += 'herda permissão da pasta de cima' }
  foreach ($r in $a.Regras) {
    if (@('S-1-5-32-544', 'S-1-5-18') -contains $r.Sid) { continue }
    if ($sidsComuns.ContainsKey($r.Sid)) { $problemas += "$($sidsComuns[$r.Sid]) têm acesso"; continue }
    if ($r.Grava -and $podemGravar -notcontains $r.Sid) { $problemas += "$($r.Nome) pode gravar" }
    elseif (-not $r.Grava -and $podemLer -notcontains $r.Sid -and $podemGravar -notcontains $r.Sid) { $problemas += "$($r.Nome) pode ler" }
  }
  $problemas = @($problemas | Select-Object -Unique)
  if ($problemas.Count -eq 0) { Item-Ok "$caminho" } else { Item-Falha "$caminho — $($problemas -join '; ')" }
}

$sqlSids = @(Contas-DoSqlServerLocal | ForEach-Object { Sid-De $_ } | Where-Object { $_ })
Conferir-Pasta $Root @() @($sidApi, $sidWeb) $true
Conferir-Pasta (Join-Path $Root 'apps\api') @() @($sidApi, $sidWeb) $false
Conferir-Pasta (Join-Path $Root 'logs') @($sidApi, $sidWeb) @() $false
Conferir-Pasta (Join-Path $Root 'storage') @($sidApi) @($sidWeb) $false
Conferir-Pasta (Join-Path $Root 'backup') $sqlSids @() $true
Conferir-Pasta (Join-Path $Root 'config') @() @() $true
Conferir-Pasta (Join-Path $Root 'config\api.env') @() @($sidApi) $false
Conferir-Pasta (Join-Path $Root 'config\web.env') @() @($sidWeb) $false
Conferir-Pasta (Join-Path $Root 'config\backup.env') @() @() $false

# ── Configuração ───────────────────────────────────────────────────────────────
Secao 'Configuração (só nomes, nunca valores)'
$api = Ler-Env (Join-Path $Root 'config\api.env')
$web = Ler-Env (Join-Path $Root 'config\web.env')
$bkp = Ler-Env (Join-Path $Root 'config\backup.env')
$faltas = @(Avaliar-EnvDaApi $api) + @(Avaliar-EnvDoWeb $web)
if (-not $bkp['DATABASE_URL_MIGRACAO']) { $faltas += 'backup.env sem DATABASE_URL_MIGRACAO (login de manutenção)' }
elseif ($api['DATABASE_URL']) {
  try {
    if ((Ler-ConexaoSql $api['DATABASE_URL']).Usuario -eq (Ler-ConexaoSql $bkp['DATABASE_URL_MIGRACAO']).Usuario) { $faltas += 'api.env e backup.env usam o MESMO login do banco (a aplicação deve usar o nxt_app, sem DDL)' }
  } catch { $faltas += 'conexão do banco ilegível em api.env ou backup.env' }
}
if ($faltas.Count -eq 0) { Item-Ok 'api.env, web.env e backup.env com o obrigatório' } else { $faltas | ForEach-Object { Item-Falha $_ } }
if ($bkp['BACKUP_COPIA_PARA']) { Item-Ok "cópia externa do backup configurada" }
elseif ($bkp['BACKUP_SEM_COPIA_EXTERNA'] -eq 'sim') { Item-Aviso 'cópia externa do backup DISPENSADA (aceitável só em homologação/teste)' }
else { Item-Falha 'sem cópia externa do backup e sem dispensa' }
if ($bkp['BACKUP_CERTIFICADO']) { Item-Ok 'backup cifrado (certificado configurado)' } else { Item-Aviso 'backup sem cifra (BACKUP_CERTIFICADO vazio)' }

# ── Rede e resposta ────────────────────────────────────────────────────────────
Secao 'Rede e resposta'
$portaApi = '3001'; if ($api['PORT']) { $portaApi = $api['PORT'] }
$portaWeb = '3000'; if ($web['PORT']) { $portaWeb = $web['PORT'] }
foreach ($p in @($portaApi, $portaWeb)) {
  $ends = @(Get-NetTCPConnection -State Listen -LocalPort ([int]$p) -ErrorAction SilentlyContinue | ForEach-Object { $_.LocalAddress } | Select-Object -Unique)
  if ($ends.Count -eq 0) { Item-Falha "nada ouvindo na porta $p"; continue }
  $prob = @(Avaliar-Escuta $ends)
  if ($prob.Count -eq 0) { Item-Ok "porta $p só em $($ends -join ', ')" } else { Item-Falha "porta $p $($prob -join '; ')" }
}
try {
  $c = Consultar-Http "http://127.0.0.1:$portaApi/api/health"
  if ($c -eq 200) { Item-Ok '/api/health respondeu 200' } else { Item-Falha "/api/health respondeu $c" }
} catch { Item-Falha "/api/health não respondeu ($($_.Exception.Message))" }
try {
  $c = Consultar-Http "http://127.0.0.1:$portaWeb/"
  if ($c -ge 200 -and $c -lt 400) { Item-Ok "web respondeu $c" } else { Item-Falha "web respondeu $c" }
} catch { Item-Falha "web não respondeu ($($_.Exception.Message))" }

# ── Versão ─────────────────────────────────────────────────────────────────────
Secao 'Versão'
$v = Ler-VersaoDaPasta $Root
if (-not $v) { Item-Falha "não consegui ler a versão em $Root\package.json" }
elseif ($VersaoEsperada -and (Comparar-Versao $v $VersaoEsperada) -ne 0) { Item-Falha "versão instalada $v, esperada $VersaoEsperada" }
else { Item-Ok "versão instalada: $v" }

# ── Backup ─────────────────────────────────────────────────────────────────────
Secao 'Backup'
foreach ($t in @('nxt-backup', 'nxt-restore-teste')) {
  if ((Invocar-Externo 'schtasks.exe' @('/Query', '/TN', $t)).Codigo -eq 0) { Item-Ok "tarefa $t agendada" } else { Item-Falha "tarefa $t não está agendada" }
}
function Conferir-Estado([string]$arquivo, [string]$nome, [int]$horas) {
  if (-not (Test-Path $arquivo)) { Item-Falha "$nome nunca rodou ($arquivo não existe)"; return }
  try { $e = Get-Content -Raw -Encoding UTF8 $arquivo | ConvertFrom-Json } catch { Item-Falha "$arquivo ilegível"; return }
  $quando = [datetime]$e.quando
  $idade = ((Get-Date) - $quando).TotalHours
  if ($e.resultado -eq 'falha') { Item-Falha "último $nome FALHOU em $($quando.ToString('yyyy-MM-dd HH:mm')): $($e.mensagem)" }
  elseif ($idade -gt $horas) { Item-Falha ("último $nome há {0:N0} h (limite {1} h)" -f $idade, $horas) }
  elseif ($e.resultado -eq 'aviso') { Item-Aviso "último $nome com aviso: $($e.mensagem)" }
  else { Item-Ok "último $nome ok em $($quando.ToString('yyyy-MM-dd HH:mm'))" }
}
Conferir-Estado (Join-Path $Root 'logs\backup-estado.json') 'backup' 26
Conferir-Estado (Join-Path $Root 'logs\restore-estado.json') 'teste de restauração' (24 * 35)

# ── Resultado ──────────────────────────────────────────────────────────────────
Write-Host ''
if ($script:falhas -gt 0) {
  Write-Host "FALHOU: $($script:falhas) item(ns) com falha, $($script:avisos) aviso(s)." -ForegroundColor Red
  exit 1
}
if ($script:avisos -gt 0) { Write-Host "TUDO CERTO, com $($script:avisos) aviso(s)." -ForegroundColor Green } else { Write-Host 'TUDO CERTO.' -ForegroundColor Green }
exit 0
