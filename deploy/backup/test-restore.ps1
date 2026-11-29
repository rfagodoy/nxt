<#
.SYNOPSIS
  PROVA que o backup presta: restaura o mais recente num banco paralelo, confere e
  registra o resultado.

.DESCRIPTION
  O script mais importante desta pasta. Backup nunca restaurado é esperança, não
  proteção — e a hora de descobrir que o arquivo está corrompido, truncado ou vazio não
  pode ser a hora do desastre.

  NÃO toca o banco de produção: restaura em <banco>_restore_teste e remove ao final.
  Usa o login de MANUTENÇÃO do backup.env (DATABASE_URL_MIGRACAO), que pode criar o
  banco paralelo; o da aplicação não pode, de propósito.

  Registro (B-15): cada execução acrescenta uma linha em <Logs>\restore-teste-registro.csv
  (quando, arquivo, usuários na produção e no restaurado, resultado) e grava
  <Logs>\restore-estado.json; o Event Log recebe o resultado (fonte nxt-backup, eventos
  2000 = ok, 2002 = falha). É a evidência de que a restauração foi executada.

.EXAMPLE
  # Rodar agora (o agendamento mensal é feito por agendar-backup.ps1):
  powershell -NoProfile -ExecutionPolicy Bypass -File C:\nxt\deploy\backup\test-restore.ps1
#>
[CmdletBinding()]
param(
  [string]$Config = 'C:\nxt\config\backup.env',
  [string]$Destino = 'C:\nxt\backup',
  [string]$Logs = 'C:\nxt\logs',
  # "-" = pasta de dados padrão da instância (lida do próprio SQL Server).
  [string]$PastaDados = '-',
  [string]$SqlCmd = 'sqlcmd',
  [switch]$Manter
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\windows\nxt-comum.ps1')

$estado = Join-Path $Logs 'restore-estado.json'
$registro = Join-Path $Logs 'restore-teste-registro.csv'
$extra = @{}

function Log($m) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) }

function Registrar-Evento([string]$tipo, [int]$id, [string]$mensagem) {
  try {
    if (-not [Diagnostics.EventLog]::SourceExists('nxt-backup')) { New-EventLog -LogName Application -Source 'nxt-backup' }
    Write-EventLog -LogName Application -Source 'nxt-backup' -EntryType $tipo -EventId $id -Message $mensagem
  } catch { Log "AVISO: não consegui registrar no Event Log ($($_.Exception.Message))." }
}

function Registrar-Linha([string]$resultado, [string]$mensagem) {
  try {
    if (-not (Test-Path $registro)) {
      [IO.File]::WriteAllText($registro, "quando;arquivo;usuarios_producao;usuarios_restaurado;resultado;mensagem`r`n", (New-Object Text.UTF8Encoding $false))
    }
    $linha = '{0};{1};{2};{3};{4};{5}' -f (Get-Date).ToString('o'), $extra['arquivo'], $extra['usuariosProducao'], $extra['usuariosRestaurado'], $resultado, ($mensagem -replace '[;\r\n]', ' ')
    [IO.File]::AppendAllText($registro, "$linha`r`n", (New-Object Text.UTF8Encoding $false))
  } catch { Log "AVISO: não consegui gravar $registro ($($_.Exception.Message))." }
}

function Falhar([string]$m) {
  [Console]::Error.WriteLine(("[{0}] FALHOU: {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m))
  try { Gravar-Estado $estado 'falha' $m $extra } catch { }
  Registrar-Linha 'falha' $m
  Registrar-Evento 'Error' 2002 "Teste de restauração do Nxt FALHOU: $m"
  exit 1
}

try {
  if (-not (Test-Path $Config)) { Falhar "Configuração não encontrada: $Config" }
  $cfg = Ler-Env $Config
  $url = $cfg['DATABASE_URL_MIGRACAO']
  if (-not $url) { $url = $cfg['DATABASE_URL']; if ($url) { Log 'AVISO: sem DATABASE_URL_MIGRACAO; usando DATABASE_URL.' } }
  if (-not $url) { Falhar "Nem DATABASE_URL_MIGRACAO nem DATABASE_URL em $Config" }
  $c = Ler-ConexaoSql $url
  $alvo = "$($c.Banco)_restore_teste"

  $bak = Get-ChildItem $Destino -Filter "$($c.Banco)-*.bak" -File -ErrorAction SilentlyContinue |
         Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $bak) { Falhar "Nenhum backup encontrado em $Destino" }
  $extra = @{ arquivo = $bak.FullName }
  Log ("Backup mais recente: {0} ({1:N1} MB)" -f $bak.FullName, ($bak.Length / 1MB))

  function Sq([string[]]$a, [hashtable]$v) { Invocar-Sqlcmd $SqlCmd $c $a $v }

  Log "Restaurando em $alvo (o banco de produção NÃO é tocado)"
  $x = Sq @('-i', (Join-Path $PSScriptRoot 'restore-sqlserver.sql')) @{
    ARQUIVO = $bak.FullName; ALVO = $alvo; PRODUCAO = $c.Banco; PASTA = $PastaDados; MOVER = 'sim'; PERMITIR_PRODUCAO = 'nao'
  }
  if ($x.Saida) { Write-Host $x.Saida }
  if ($x.Codigo -ne 0) { Falhar 'O restore falhou — o backup NÃO serve. Trate como incidente: hoje você não tem cópia utilizável.' }

  # Restore que "funciona" mas devolve banco vazio é o modo de falha mais traiçoeiro,
  # porque o comando termina com sucesso.
  $consulta = 'SET NOCOUNT ON; SELECT CAST(COUNT(*) AS VARCHAR) FROM users'
  $vivo  = ((Sq @('-d', $c.Banco, '-h', '-1', '-W', '-Q', $consulta)).Saida) -replace '\s', ''
  $copia = ((Sq @('-d', $alvo,    '-h', '-1', '-W', '-Q', $consulta)).Saida) -replace '\s', ''
  $extra['usuariosProducao'] = $vivo
  $extra['usuariosRestaurado'] = $copia
  Log "Usuários — produção: $vivo | restaurado: $copia"
  if (-not ($copia -match '^\d+$') -or [int]$copia -eq 0) { Falhar 'O banco restaurado não tem usuários. O arquivo existe mas não serve.' }

  if (-not $Manter) {
    $x = Sq @('-Q', "IF DB_ID('$alvo') IS NOT NULL BEGIN ALTER DATABASE [$alvo] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$alvo]; END")
    if ($x.Codigo -ne 0) { Log "AVISO: não consegui remover $alvo — remova à mão: $($x.Saida)" } else { Log 'Banco de teste removido' }
  } else {
    Log "Banco de teste MANTIDO para inspeção: $alvo"
  }

  Gravar-Estado $estado 'ok' 'Restauração validada: o backup é utilizável.' $extra
  Registrar-Linha 'ok' 'restauração validada'
  Registrar-Evento 'Information' 2000 "Teste de restauração do Nxt OK: $($bak.FullName) ($copia usuário(s))"
  Log 'RESTORE VALIDADO — o backup é utilizável.'
} catch {
  Falhar $_.Exception.Message
}
