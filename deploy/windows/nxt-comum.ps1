<#
  Funções comuns dos scripts de implantação do Windows (instalador, serviços, backup,
  volta e verificação).

  Por que existe: a lógica que decide alguma coisa — comparar versões, montar o .env,
  escolher permissões, ler a conexão do banco — ficava espalhada no meio dos
  instaladores, onde só dava para testar instalando. Aqui ela é pequena, sem efeito
  colateral sempre que possível, e tem teste (testes\nxt-comum.testes.ps1).

  Uso (dot-source):  . (Join-Path $PSScriptRoot 'nxt-comum.ps1')

  Compatível com o Windows PowerShell 5.1 do Windows Server: nada de ??, ?:, && nem
  APIs do .NET Core (ex.: RandomNumberGenerator::Fill não existe no .NET Framework).
#>

# ── Versão ─────────────────────────────────────────────────────────────────────

# Compara duas versões X.Y.Z. Aceita "v" na frente e sufixo de codinome ("3.0.0-codd"),
# que não entra na comparação. Devolve -1, 0 ou 1. Lança se não for versão: comparar
# texto inválido como se fosse zero deixaria instalar por cima de qualquer coisa.
function Comparar-Versao([string]$a, [string]$b) {
  $pa = Converter-Versao $a
  $pb = Converter-Versao $b
  for ($i = 0; $i -lt 3; $i++) {
    if ($pa[$i] -lt $pb[$i]) { return -1 }
    if ($pa[$i] -gt $pb[$i]) { return 1 }
  }
  return 0
}

function Converter-Versao([string]$v) {
  if ($v -notmatch '^\s*v?(\d+)\.(\d+)\.(\d+)') { throw "Versão inválida: '$v' (esperado X.Y.Z)." }
  return @([int]$Matches[1], [int]$Matches[2], [int]$Matches[3])
}

# Versão gravada no package.json da raiz de uma instalação ou de uma origem.
function Ler-VersaoDaPasta([string]$pasta) {
  $pkg = Join-Path $pasta 'package.json'
  if (-not (Test-Path $pkg)) { return $null }
  try {
    $json = Get-Content $pkg -Raw | ConvertFrom-Json
    if ($json.version) { return [string]$json.version }
  } catch { }
  return $null
}

# ── Arquivos .env ──────────────────────────────────────────────────────────────

function Ler-Env([string]$caminho) {
  $mapa = @{}
  if (Test-Path $caminho) {
    # -Encoding UTF8: sem ele o PowerShell 5.1 lê arquivo sem BOM como ANSI e o "ç" vira lixo.
    foreach ($linha in Get-Content -Encoding UTF8 $caminho) {
      if ($linha -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
        $mapa[$Matches[1]] = $Matches[2].Trim().Trim('"')
      }
    }
  }
  return $mapa
}

function Linhas-DoEnv([hashtable]$mapa) {
  return @($mapa.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" })
}

# Grava em UTF-8 SEM BOM. O Set-Content -Encoding UTF8 do PowerShell 5.1 põe BOM, e o
# `node --env-file` leria o BOM como parte do nome da primeira variável — que então
# "some" sem erro nenhum. A permissão do arquivo é aplicada depois, por Aplicar-Acl.
function Gravar-Env([string]$caminho, [hashtable]$mapa) {
  $pasta = Split-Path -Parent $caminho
  if ($pasta -and -not (Test-Path $pasta)) { New-Item -ItemType Directory -Path $pasta -Force | Out-Null }
  [IO.File]::WriteAllLines($caminho, [string[]](Linhas-DoEnv $mapa), (New-Object Text.UTF8Encoding $false))
}

# Ajusta o web.env da instalação (o mapa é alterado no lugar).
#  · NXT_API_URL: endereço interno da API, lido pelo servidor do Next em tempo de
#    execução. O navegador nunca fala com a API direto (decisão do PO, 29/11/2026).
#  · Remove toda chave NEXT_PUBLIC_*: elas são embutidas no bundle no BUILD; num .env
#    de execução não fazem nada além de confundir quem lê. A antiga, do endereço
#    público da API, é exatamente a que a decisão aposentou.
# Devolve os nomes removidos, para o instalador avisar.
function Ajustar-WebEnv([hashtable]$web, [string]$portaApi) {
  if (-not $portaApi) { $portaApi = '3001' }
  $removidas = @($web.Keys | Where-Object { $_ -like 'NEXT_PUBLIC_*' })
  foreach ($k in $removidas) { $web.Remove($k) }
  $web['NODE_ENV'] = 'production'
  if (-not $web['PORT']) { $web['PORT'] = '3000' }
  $web['NXT_API_URL'] = "http://127.0.0.1:$portaApi"
  return $removidas
}

# ── Programas externos ─────────────────────────────────────────────────────────

# Roda um executável e devolve @{ Codigo; Saida } sem lançar. No PowerShell 5.1, com
# $ErrorActionPreference = 'Stop', redirecionar o stderr de um .exe (2>&1) transforma a
# PRIMEIRA linha de stderr em erro fatal — mesmo com código de saída 0. Aqui o stderr
# vira texto e quem decide se é falha é o código de saída.
function Invocar-Externo([string]$exe, [string[]]$argumentos) {
  $anterior = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $saida = & $exe @argumentos 2>&1 | ForEach-Object { "$_" }
    return @{ Codigo = $LASTEXITCODE; Saida = (@($saida) -join "`n") }
  } finally {
    $ErrorActionPreference = $anterior
  }
}

# ── Segredos ───────────────────────────────────────────────────────────────────

# Segredo forte o bastante para assinar JWT. `New-Guid` NÃO serve: é previsível demais
# para material criptográfico.
function Novo-Segredo {
  $bytes = New-Object byte[] 48
  $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return [Convert]::ToBase64String($bytes)
}

# ── Executáveis de terceiros ───────────────────────────────────────────────────

# WinSW aceito pelo instalador, pelo SHA-256 (R-04). O WinSW roda como serviço, com a
# conta do Nxt, a cada boot: um .exe trocado no caminho vira código rodando no
# servidor para sempre. Só a v2.12.0 (jan/2023, a 2.x estável há mais tempo); os
# hashes foram calculados do download oficial:
#   https://github.com/winsw/winsw/releases/tag/v2.12.0
# Para aceitar outra versão, acrescente aqui (com revisão) — não há parâmetro que pule
# esta conferência, de propósito.
$WINSW_CONFIAVEIS = @{
  '05b82d46ad331cc16bdc00de5c6332c1ef818df8ceefcd49c726553209b3a0da' = 'WinSW-x64.exe 2.12.0'
  'b5066b7bbdfba1293e5d15cda3caaea88fbeab35bd5b38c41c913d492aadfc4f' = 'WinSW.NET461.exe 2.12.0'
}

# Devolve o nome conhecido do arquivo (valor da tabela) ou $null.
function Conferir-Sha256([string]$arquivo, [hashtable]$permitidos) {
  if (-not (Test-Path $arquivo)) { return $null }
  $hash = (Get-FileHash -Algorithm SHA256 -Path $arquivo).Hash.ToLowerInvariant()
  if ($permitidos.ContainsKey($hash)) { return $permitidos[$hash] }
  return $null
}

# ── Serviços ───────────────────────────────────────────────────────────────────

# Conta virtual de cada serviço (D-07). Não tem senha, não loga interativamente e só
# tem o que se conceder a ela — o oposto do LocalSystem, que pode tudo na máquina.
$CONTA_DO_SERVICO = @{
  'nxt-api' = 'NT SERVICE\nxt-api'
  'nxt-web' = 'NT SERVICE\nxt-web'
}

# Monta o XML do WinSW a partir do modelo: troca @RAIZ@ pela pasta da instalação e
# põe um <env> por variável no lugar do marcador <!-- @ENV@ -->.
function Montar-XmlDoServico([string]$modelo, [string]$raiz, [hashtable]$variaveis) {
  $raiz = $raiz.TrimEnd('\')
  $linhas = @()
  if ($variaveis) {
    foreach ($par in ($variaveis.GetEnumerator() | Sort-Object Name)) {
      $nome = [Security.SecurityElement]::Escape([string]$par.Name)
      $valor = [Security.SecurityElement]::Escape([string]$par.Value)
      $linhas += "<env name=`"$nome`" value=`"$valor`" />"
    }
  }
  $xml = $modelo.Replace('@RAIZ@', $raiz)
  return $xml.Replace('<!-- @ENV@ -->', ($linhas -join "`r`n  "))
}

# ── Permissões da pasta (D-08) ─────────────────────────────────────────────────

# SIDs em vez de nomes: "Administradores"/"Administrators" muda com o idioma do Windows.
$SID_ADMINISTRADORES = '*S-1-5-32-544'
$SID_SYSTEM = '*S-1-5-18'

# Regras de permissão da instalação, na ordem em que precisam ser aplicadas. Pura: só
# monta a lista (o teste confere), quem executa é Aplicar-Acl.
#
# A raiz corta a herança de C:\ — que deixa qualquer usuário autenticado CRIAR e
# ALTERAR arquivos em pastas novas. Com ela herdada, um usuário local podia trocar o
# JavaScript da API e ganhar o privilégio do serviço. Depois:
#   · Administradores e SYSTEM: controle total em tudo;
#   · contas dos serviços: ler e executar a aplicação, gravar só onde precisam
#     (logs: as duas; storage: a API; cache do Next: o web);
#   · backup: sem as contas do Nxt (o .bak tem todos os dados); com a conta do SQL
#     Server local, que é quem grava o arquivo;
#   · config: só Administradores e SYSTEM; cada serviço lê o seu .env e nenhum lê o
#     backup.env (credencial de migração e backup).
function Regras-DeAcl([string]$raiz, [string[]]$contasSql, [switch]$SemContasDosServicos) {
  $raiz = $raiz.TrimEnd('\')
  $api = $CONTA_DO_SERVICO['nxt-api']
  $web = $CONTA_DO_SERVICO['nxt-web']
  $adm = @("$($SID_ADMINISTRADORES):(OI)(CI)F", "$($SID_SYSTEM):(OI)(CI)F")
  $servicos = -not $SemContasDosServicos

  $regras = @()
  $raizConcede = $adm
  if ($servicos) { $raizConcede += @("$($api):(OI)(CI)RX", "$($web):(OI)(CI)RX") }
  $regras += @{ Caminho = $raiz; Cortar = $true; ReiniciarFilhos = $true; Conceder = $raizConcede }
  if ($servicos) {
    $regras += @{ Caminho = "$raiz\logs"; Cortar = $false; Conceder = @("$($api):(OI)(CI)M", "$($web):(OI)(CI)M") }
    $regras += @{ Caminho = "$raiz\storage"; Cortar = $false; Conceder = @("$($api):(OI)(CI)M") }
    $regras += @{ Caminho = "$raiz\apps\web\.next\cache"; Cortar = $false; Criar = $true; Conceder = @("$($web):(OI)(CI)M") }
  }
  $backup = $adm
  foreach ($c in @($contasSql | Where-Object { $_ })) { $backup += "$($c):(OI)(CI)M" }
  $regras += @{ Caminho = "$raiz\backup"; Cortar = $true; Conceder = $backup }
  $regras += @{ Caminho = "$raiz\config"; Cortar = $true; Conceder = $adm }
  if ($servicos) {
    $regras += @{ Caminho = "$raiz\config\api.env"; Cortar = $false; Conceder = @("$($api):R") }
    $regras += @{ Caminho = "$raiz\config\web.env"; Cortar = $false; Conceder = @("$($web):R") }
  }
  return $regras
}

function Aplicar-Acl([object[]]$regras) {
  foreach ($r in $regras) {
    if (-not (Test-Path $r.Caminho)) {
      if ($r.Criar) { New-Item -ItemType Directory -Path $r.Caminho -Force | Out-Null } else { continue }
    }
    $argumentos = @($r.Caminho)
    if ($r.Cortar) { $argumentos += '/inheritance:r' }
    $argumentos += '/grant:r'
    $argumentos += $r.Conceder
    $x = Invocar-Externo 'icacls.exe' $argumentos
    if ($x.Codigo -ne 0) { throw "icacls falhou em $($r.Caminho) ($($x.Codigo)): $($x.Saida)" }
    if ($r.ReiniciarFilhos) {
      # Tira a permissão explícita antiga dos filhos (cópias antigas, .env de versões
      # anteriores): daqui para baixo, só herança + as regras seguintes.
      $x = Invocar-Externo 'icacls.exe' @((Join-Path $r.Caminho '*'), '/reset', '/T', '/C', '/Q')
      if ($x.Codigo -ne 0) { throw "icacls /reset falhou em $($r.Caminho) ($($x.Codigo)): $($x.Saida)" }
    }
  }
}

# Contas dos serviços do SQL Server DESTA máquina (padrão e instâncias nomeadas). É o
# serviço do SQL Server — não o script — quem grava o .bak na pasta de backup.
function Contas-DoSqlServerLocal {
  $contas = @()
  $servicos = @(Get-CimInstance Win32_Service -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -eq 'MSSQLSERVER' -or $_.Name -like 'MSSQL$*' })
  foreach ($s in $servicos) {
    $n = [string]$s.StartName
    # LocalSystem já tem controle total pela regra de SYSTEM.
    if ($n -and $n -ne 'LocalSystem' -and $n -notlike 'NT AUTHORITY\SYSTEM') { $contas += $n }
  }
  return $contas
}

# ── Banco ──────────────────────────────────────────────────────────────────────

# Lê a DATABASE_URL do Prisma (sqlserver://host:porta;database=…;user=…;password=…)
# no formato que o sqlcmd entende. Duas armadilhas que este parser resolve:
#  · porta: o Prisma usa "host:1433", o sqlcmd usa "host,1433" (com dois-pontos ele
#    procura uma instância chamada 1433);
#  · senha com ";" ou "=": o Prisma exige {chaves} em volta — que não fazem parte da
#    senha.
function Ler-ConexaoSql([string]$url) {
  $u = $url.Trim().Trim('"')
  if ($u -notmatch '^sqlserver://([^;]+)(;.*)?$') { throw 'A conexão não é do SQL Server (esperado sqlserver://servidor;database=...).' }
  $alvo = $Matches[1]
  $resto = [string]$Matches[2]
  $campos = @{}
  $nome = ''; $valor = ''; $lendoValor = $false; $chave = 0
  foreach ($ch in ($resto.TrimStart(';') + ';').ToCharArray()) {
    if ($chave -gt 0) {
      if ($ch -eq '}') { $chave-- } else { $valor += $ch }
      continue
    }
    if ($ch -eq ';') {
      if ($nome) { $campos[$nome.Trim().ToLowerInvariant()] = $valor }
      $nome = ''; $valor = ''; $lendoValor = $false
    } elseif (-not $lendoValor -and $ch -eq '=') {
      $lendoValor = $true
    } elseif ($lendoValor -and $ch -eq '{' -and $valor -eq '') {
      $chave++
    } elseif ($lendoValor) {
      $valor += $ch
    } else {
      $nome += $ch
    }
  }
  $servidor = $alvo
  if ($alvo -match '^(.+):(\d+)$') { $servidor = "$($Matches[1]),$($Matches[2])" }
  $usuario = $campos['user']
  if (-not $usuario) { $usuario = $campos['username'] }
  if (-not $campos['database']) { throw 'A conexão não informa o banco (database=...).' }
  return @{ Servidor = $servidor; Banco = $campos['database']; Usuario = $usuario; Senha = $campos['password'] }
}

# ── Estado das rotinas (backup, restauração) ───────────────────────────────────

# Grava o resultado da última execução em JSON (logs\backup-estado.json etc.). É o que
# o verificar-instalacao lê e o que um monitoramento externo pode olhar: falha de
# backup que só aparece num .log que ninguém abre não é aviso.
function Gravar-Estado([string]$arquivo, [string]$resultado, [string]$mensagem, [hashtable]$extra) {
  if (@('ok', 'aviso', 'falha') -notcontains $resultado) { throw "Resultado inválido: $resultado" }
  $dados = [ordered]@{ resultado = $resultado; quando = (Get-Date).ToString('o'); mensagem = $mensagem }
  if ($extra) {
    foreach ($k in ($extra.Keys | Sort-Object)) {
      if ($k -match 'senha|password|secret|chave') { throw "O estado não guarda credencial ($k)." }
      $dados[$k] = $extra[$k]
    }
  }
  $pasta = Split-Path -Parent $arquivo
  if ($pasta -and -not (Test-Path $pasta)) { New-Item -ItemType Directory -Path $pasta -Force | Out-Null }
  [IO.File]::WriteAllText($arquivo, (New-Object PSObject -Property $dados | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
}

# Roda o sqlcmd com a conexão lida por Ler-ConexaoSql. Senha e variáveis do script vão
# pelo AMBIENTE, nunca pela linha de comando:
#  · senha (SQLCMDPASSWORD): com -P ela aparece na lista de processos;
#  · variáveis $(X) do .sql: o sqlcmd também as lê do ambiente. Pela linha de comando
#    (-v X="..."), um caminho com espaço ou terminado em \ chega cortado — o
#    PowerShell 5.1 e o parser do sqlcmd não concordam sobre aspas.
# Devolve @{ Codigo; Saida } (ver Invocar-Externo).
function Invocar-Sqlcmd([string]$sqlcmd, [hashtable]$conexao, [string[]]$argumentos, [hashtable]$variaveis) {
  $nomes = @('SQLCMDPASSWORD')
  $env:SQLCMDPASSWORD = $conexao.Senha
  if ($variaveis) {
    foreach ($k in $variaveis.Keys) { Set-Item -Path "Env:\$k" -Value ([string]$variaveis[$k]); $nomes += $k }
  }
  try {
    return Invocar-Externo $sqlcmd (@('-S', $conexao.Servidor, '-U', $conexao.Usuario, '-C', '-b', '-f', 'i:65001') + $argumentos)
  } finally {
    foreach ($k in $nomes) { Remove-Item -Path "Env:\$k" -ErrorAction SilentlyContinue }
  }
}

# ── Cópia do backup fora do servidor (B-19) ────────────────────────────────────

$MENSAGEM_COPIA_OBRIGATORIA = @'
Produção exige cópia do backup FORA deste servidor: backup que mora na mesma máquina
não sobrevive à perda dela. Passe -BackupCopiaPara \servidor\backups\nxt (a conta de
máquina DOMINIO\SERVIDOR$ precisa gravar lá) ou, só em homologação/teste, confirme
com -SemCopiaExterna.
'@

# Decide o destino da cópia externa. O parâmetro vale mais que o guardado no
# backup.env; sem parâmetro, o guardado continua (uma atualização não pode apagar a
# cópia configurada). Sem destino nenhum, só com dispensa explícita — agora ou já
# guardada. Devolve @{ CopiaPara; SemCopia }.
function Decidir-CopiaExterna([string]$parametro, [string]$guardado, [bool]$semCopia, [string]$semCopiaGuardado = '') {
  $destino = $parametro
  if (-not $destino) { $destino = $guardado }
  if ($destino) { return @{ CopiaPara = $destino; SemCopia = $false } }
  if ($semCopia -or $semCopiaGuardado -eq 'sim') { return @{ CopiaPara = ''; SemCopia = $true } }
  throw $MENSAGEM_COPIA_OBRIGATORIA
}

# ── Instalação e atualização (B-08, D-09) ──────────────────────────────────────

# Problemas da pasta de origem (vazio = serve). Aceita a pasta construída (npm run
# build) e a pasta do PACOTE de produção (mesmo layout, só dependências de produção).
# O Prisma CLI é exigido porque a migração roda com ele, local: sem ele o `npx` iria
# buscar na internet — e servidor de cliente costuma não ter saída.
function Validar-Origem([string]$pasta) {
  $problemas = @()
  if (-not (Test-Path (Join-Path $pasta 'apps\api\dist'))) { $problemas += "sem build da API ($pasta\apps\api\dist): rode 'npm run build' ou use o pacote de produção" }
  if (-not (Test-Path (Join-Path $pasta 'apps\web\.next'))) { $problemas += "sem build do web ($pasta\apps\web\.next): rode 'npm run build' ou use o pacote de produção" }
  $v = Ler-VersaoDaPasta $pasta
  $versaoOk = $false
  if ($v) { try { Converter-Versao $v | Out-Null; $versaoOk = $true } catch { } }
  if (-not $versaoOk) { $problemas += "sem versão válida no $pasta\package.json" }
  if (-not (Test-Path (Join-Path $pasta 'node_modules\prisma\build\index.js'))) { $problemas += "sem o Prisma CLI ($pasta\node_modules\prisma): o pacote precisa trazê-lo para aplicar as migrações sem internet" }
  return $problemas
}

# Código HTTP de uma URL, sem seguir redirecionamento (a página inicial do web
# redireciona para o login, e isso já prova que ele está de pé). Lança se não conectar.
function Consultar-Http([string]$url) {
  $req = [Net.HttpWebRequest]::Create($url)
  $req.AllowAutoRedirect = $false
  $req.Timeout = 5000
  try {
    $resp = $req.GetResponse()
    $codigo = [int]$resp.StatusCode
    $resp.Close()
    return $codigo
  } catch [Net.WebException] {
    if ($_.Exception.Response) { $codigo = [int]$_.Exception.Response.StatusCode; $_.Exception.Response.Close(); return $codigo }
    throw
  }
}

# Repete a consulta até responder 2xx/3xx ou estourar o prazo. Erro de conexão conta
# como "ainda não subiu". $Consultar é injetável para o teste.
function Aguardar-Resposta([string]$url, [int]$segundos, [scriptblock]$Consultar, [int]$Intervalo = 3) {
  if (-not $Consultar) { $Consultar = { param($u) Consultar-Http $u } }
  $limite = (Get-Date).AddSeconds($segundos)
  do {
    try {
      $codigo = [int](& $Consultar $url)
      if ($codigo -ge 200 -and $codigo -lt 400) { return $true }
    } catch { }
    if ((Get-Date) -ge $limite) { break }
    if ($Intervalo -gt 0) { Start-Sleep -Seconds $Intervalo }
  } while ((Get-Date) -lt $limite)
  return $false
}

# Separa a saída do seed: a senha gerada do administrador vem uma única vez, entre
# linhas de "====" (packages/database/prisma/seed.mjs, quando ADMIN_PASSWORD falta).
# O instalador mostra o resto na hora e guarda o bloco só na memória, para repeti-lo no
# fim da instalação — nunca em log nem em arquivo. Devolve @{ Bloco; Resto }.
function Separar-SenhaDoSeed([string[]]$linhas) {
  $bloco = @(); $resto = @(); $dentro = $false; $fechado = $false
  foreach ($l in $linhas) {
    $marca = ($l -match '^s*={4,}s*$')
    if (-not $fechado -and $marca) {
      $bloco += $l
      if ($dentro) { $dentro = $false; $fechado = $true } else { $dentro = $true }
      continue
    }
    if ($dentro) { $bloco += $l } else { $resto += $l }
  }
  # Bloco sem fechamento: não é o formato esperado; tudo volta para a saída normal.
  if ($dentro) { return @{ Bloco = @(); Resto = @($linhas) } }
  return @{ Bloco = $bloco; Resto = $resto }
}

# ── Verificação pós-instalação (D-11) ──────────────────────────────────────────
# As mensagens citam só o NOME da variável: a saída do verificar-instalacao vai para
# chamado de suporte, e valor de .env não pode ir junto.

function Avaliar-EnvDaApi([hashtable]$api) {
  $faltas = @()
  foreach ($k in @('DATABASE_URL', 'MAIL_ENCRYPTION_KEY', 'WEB_URL')) {
    if (-not $api[$k]) { $faltas += "api.env sem $k" }
  }
  if (-not $api['AUTH_JWT_SECRET']) { $faltas += 'api.env sem AUTH_JWT_SECRET' }
  elseif (([string]$api['AUTH_JWT_SECRET']).Length -lt 32) { $faltas += 'api.env: AUTH_JWT_SECRET curto demais (mínimo 32 caracteres)' }
  if ($api['NODE_ENV'] -ne 'production') { $faltas += 'api.env: NODE_ENV não é production' }
  return $faltas
}

function Avaliar-EnvDoWeb([hashtable]$web) {
  $faltas = @()
  if (-not $web['NXT_API_URL']) { $faltas += 'web.env sem NXT_API_URL' }
  elseif ($web['NXT_API_URL'] -notmatch '^http://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?/?$') { $faltas += 'web.env: NXT_API_URL não aponta para esta máquina (127.0.0.1)' }
  foreach ($k in @($web.Keys | Where-Object { $_ -like 'NEXT_PUBLIC_*' })) { $faltas += "web.env: $k não vale em execução (remova)" }
  return $faltas
}

# Endereços em que uma porta ouve; qualquer um fora do loopback é problema (só o nginx
# fala com o mundo — decisão do PO de 29/11/2026).
function Avaliar-Escuta([string[]]$enderecos) {
  return @($enderecos | Where-Object { $_ -and @('127.0.0.1', '::1') -notcontains $_ } | ForEach-Object { "ouvindo em $_ (deveria ser só 127.0.0.1)" })
}
