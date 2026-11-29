<#
.SYNOPSIS
  Backup do Nxt (banco + anexos) com verificação, cifra, cópia externa, retenção e
  aviso de falha — versão Windows.

.DESCRIPTION
  Equivalente ao backup-nxt.sh. A lógica de backup em si mora no .sql, para que os dois
  sistemas façam exatamente a mesma coisa e um DBA possa revisar sem ler PowerShell.

  Lê tudo do backup.env (só Administradores e SYSTEM leem):
    DATABASE_URL_MIGRACAO     conexão do login de MANUTENÇÃO (nxt_migrate). O login da
                              aplicação (nxt_app) não tem permissão de backup, de
                              propósito — antes o backup usava ele e falhava.
    BACKUP_COPIA_PARA         cópia FORA desta máquina (\\servidor\backups\nxt)
    BACKUP_SEM_COPIA_EXTERNA  "sim" = dispensa explícita (homologação/teste)
    BACKUP_CERTIFICADO        certificado que cifra o .bak (criar-certificado-backup.sql)
    BACKUP_DIAS               retenção, em dias (padrão 14)
  Os parâmetros, quando passados, valem mais que o arquivo.

  Aviso (B-14): sucesso e falha vão para o Event Log (Aplicativo, fonte nxt-backup,
  eventos 1000 = ok, 1001 = aviso, 1002 = falha) e para <Logs>\backup-estado.json, que o
  verificar-instalacao lê. Falha que só aparece num .log que ninguém abre não é aviso.

.PARAMETER Destino
  Pasta dos arquivos. Precisa ser VISTA PELO SQL SERVER (se o banco estiver noutra
  máquina, use um caminho de rede que o serviço do SQL Server enxergue).

.PARAMETER CopiaPara
  Segunda cópia, FORA desta máquina. Quem grava aqui é a conta que executa ESTE script
  (o .bak primário é gravado pelo serviço do SQL Server). Agendado como SYSTEM, o
  acesso à rede sai como a conta de máquina (DOMINIO\SERVIDOR$) — é ela que precisa
  ter permissão. Se a cópia externa falhar, o script termina com erro mesmo com o
  backup local íntegro: o objetivo é justamente não depender desta máquina.

.PARAMETER Motivo
  Entra no nome do arquivo (ex.: antes-de-3.0.0). O instalador usa no backup que
  precede a atualização.

.EXAMPLE
  # Rodar agora (o agendamento é feito por agendar-backup.ps1):
  powershell -NoProfile -ExecutionPolicy Bypass -File C:\nxt\deploy\backup\backup-nxt.ps1
#>
[CmdletBinding()]
param(
  [string]$Config  = 'C:\nxt\config\backup.env',
  [string]$Destino = 'C:\nxt\backup',
  [string]$Storage = 'C:\nxt\storage',
  [string]$Logs    = 'C:\nxt\logs',
  [string]$CopiaPara = '',
  [string]$Certificado = '',
  [int]$Dias = 0,
  [string]$Motivo = '',
  [string]$SqlCmd = 'sqlcmd'
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\windows\nxt-comum.ps1')

$estado = Join-Path $Logs 'backup-estado.json'
$extra = @{}

function Log($m) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) }

function Registrar-Evento([string]$tipo, [int]$id, [string]$mensagem) {
  try {
    if (-not [Diagnostics.EventLog]::SourceExists('nxt-backup')) { New-EventLog -LogName Application -Source 'nxt-backup' }
    Write-EventLog -LogName Application -Source 'nxt-backup' -EntryType $tipo -EventId $id -Message $mensagem
  } catch {
    Log "AVISO: não consegui registrar no Event Log ($($_.Exception.Message))."
  }
}

function Falhar([string]$m) {
  [Console]::Error.WriteLine(("[{0}] FALHOU: {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m))
  try { Gravar-Estado $estado 'falha' $m $extra } catch { }
  Registrar-Evento 'Error' 1002 "Backup do Nxt FALHOU: $m"
  exit 1
}

try {
  if (-not (Test-Path $Config)) { Falhar "Configuração não encontrada: $Config" }
  $cfg = Ler-Env $Config
  $url = $cfg['DATABASE_URL_MIGRACAO']
  if (-not $url -and $cfg['DATABASE_URL']) {
    # Instalação antiga: o agendamento apontava para o api.env. Funciona só se o login
    # da aplicação tiver permissão de backup — o que o criar-usuarios-do-banco.sql tira.
    $url = $cfg['DATABASE_URL']
    Log "AVISO: $Config não tem DATABASE_URL_MIGRACAO; usando DATABASE_URL (credencial da aplicação). Rode o instalador com -DatabaseUrlMigracao."
  }
  if (-not $url) { Falhar "Nem DATABASE_URL_MIGRACAO nem DATABASE_URL em $Config" }
  $c = Ler-ConexaoSql $url

  if (-not $CopiaPara) { $CopiaPara = [string]$cfg['BACKUP_COPIA_PARA'] }
  $semCopia = ($cfg['BACKUP_SEM_COPIA_EXTERNA'] -eq 'sim')
  if (-not $Certificado) { $Certificado = [string]$cfg['BACKUP_CERTIFICADO'] }
  if (-not $Certificado) { $Certificado = '-' }
  if ($Dias -le 0) { if ($cfg['BACKUP_DIAS']) { $Dias = [int]$cfg['BACKUP_DIAS'] } else { $Dias = 14 } }

  if (-not (Test-Path $Destino)) { New-Item -ItemType Directory -Path $Destino | Out-Null }
  $rotulo = Get-Date -Format 'yyyyMMdd-HHmm'
  $motivoLimpo = ($Motivo -replace '[^A-Za-z0-9._-]', '')
  if ($motivoLimpo) { $rotulo = "$rotulo-$motivoLimpo" }
  $arquivo = Join-Path $Destino "$($c.Banco)-$rotulo.bak"
  $extra = @{ arquivo = $arquivo; cifrado = ($Certificado -ne '-'); copiaExterna = [string]$CopiaPara; motivo = $motivoLimpo }

  Log "Backup do banco $($c.Banco) em $($c.Servidor)"
  # Senha e variáveis pelo ambiente (ver Invocar-Sqlcmd em nxt-comum.ps1).
  $x = Invocar-Sqlcmd $SqlCmd $c @('-i', (Join-Path $PSScriptRoot 'backup-sqlserver.sql')) @{
    BANCO = $c.Banco; DESTINO = (Join-Path $Destino ''); ROTULO = $rotulo; CERTIFICADO = $Certificado
  }
  if ($x.Saida) { Write-Host $x.Saida }
  if ($x.Codigo -ne 0) { Falhar 'BACKUP DATABASE falhou (veja a mensagem do SQL Server acima).' }

  if (-not (Test-Path $arquivo) -or (Get-Item $arquivo).Length -eq 0) {
    Falhar "O SQL Server disse que gravou, mas $arquivo não existe ou está vazio. Se o banco estiver em outra máquina, Destino precisa ser um caminho que O SERVIÇO DO SQL SERVER enxergue."
  }
  Log ("Banco: {0:N1} MB em {1}" -f ((Get-Item $arquivo).Length / 1MB), $arquivo)

  # Anexos ficam FORA do banco: restaurar só o banco devolve um sistema com documentos
  # quebrados, apontando para arquivo que não existe mais.
  $zip = $null
  if ((Test-Path $Storage) -and @(Get-ChildItem $Storage -Force -ErrorAction SilentlyContinue).Count -gt 0) {
    $zip = Join-Path $Destino "storage-$rotulo.zip"
    Compress-Archive -Path (Join-Path $Storage '*') -DestinationPath $zip -CompressionLevel Optimal -Force
    Log ("Anexos: {0:N1} MB" -f ((Get-Item $zip).Length / 1MB))
  } else {
    Log "Anexos: nada a arquivar em $Storage"
  }

  # Só o que ESTE backup gera. Filtrar por extensão apagaria qualquer .bak/.zip alheio
  # largado na pasta — risco real quando o destino é um compartilhamento de rede.
  function Copias-Antigas($pasta, $limite) {
    Get-ChildItem $pasta -File -ErrorAction SilentlyContinue |
      Where-Object { $_.LastWriteTime -lt $limite -and ($_.Name -like "$($c.Banco)-*.bak" -or $_.Name -like 'storage-*.zip') }
  }
  $limite = (Get-Date).AddDays(-$Dias)

  # Cópia FORA da máquina: é o que separa "tenho backup" de "sobrevivo a perder o
  # servidor". Disco, fonte e sala são pontos únicos de falha do destino primário.
  if ($CopiaPara) {
    if (-not (Test-Path $CopiaPara)) {
      try { New-Item -ItemType Directory -Path $CopiaPara -Force | Out-Null }
      catch { Falhar "Destino externo inacessível ($CopiaPara): $($_.Exception.Message). O backup LOCAL está íntegro em $Destino." }
    }
    $copiados = 0
    foreach ($origem in @($arquivo, $zip)) {
      if (-not $origem -or -not (Test-Path $origem)) { continue }
      $alvo = Join-Path $CopiaPara (Split-Path -Leaf $origem)
      try { Copy-Item $origem $alvo -Force }
      catch { Falhar "Falha ao copiar para $CopiaPara : $($_.Exception.Message). O backup LOCAL está íntegro em $Destino." }
      # Conferir o TAMANHO: cópia truncada por queda de rede é falha silenciosa.
      if ((Get-Item $alvo).Length -ne (Get-Item $origem).Length) {
        Falhar "Cópia externa incompleta: $alvo tem tamanho diferente do original. Não confie nela."
      }
      $copiados++
    }
    Log "Cópia externa: $copiados arquivo(s) em $CopiaPara"
    $velhosFora = @(Copias-Antigas $CopiaPara $limite)
    $velhosFora | Remove-Item -Force -ErrorAction SilentlyContinue
    Log "Retenção externa: $($velhosFora.Count) arquivo(s) com mais de $Dias dias removido(s)"
  }

  # Retenção só DEPOIS de o backup novo existir, ter passado na verificação e ter sido
  # copiado para fora: apagar antes deixaria uma janela sem nenhuma cópia válida.
  $velhos = @(Copias-Antigas $Destino $limite)
  $velhos | Remove-Item -Force
  Log "Retenção: $($velhos.Count) arquivo(s) com mais de $Dias dias removido(s)"

  $avisos = @()
  if ($Certificado -eq '-') { $avisos += 'backup NÃO cifrado (sem BACKUP_CERTIFICADO)' }
  if (-not $CopiaPara) {
    if ($semCopia) { $avisos += 'sem cópia externa (dispensada no backup.env)' }
    else { $avisos += 'sem cópia externa: o backup está na mesma máquina que ele protege' }
  }
  if ($avisos.Count -gt 0) {
    $m = "Backup concluído com aviso: $($avisos -join '; ')."
    Log "AVISO: $m"
    Gravar-Estado $estado 'aviso' $m $extra
    Registrar-Evento 'Warning' 1001 "$m Arquivo: $arquivo"
  } else {
    Gravar-Estado $estado 'ok' 'Backup concluído.' $extra
    Registrar-Evento 'Information' 1000 "Backup do Nxt concluído: $arquivo"
  }
  Log 'Backup concluído.'
} catch {
  Falhar $_.Exception.Message
}
