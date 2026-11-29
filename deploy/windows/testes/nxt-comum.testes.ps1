<#
  Testes das funções de deploy\windows\nxt-comum.ps1.

  Sem Pester de propósito: o Windows Server traz o Pester 3, de sintaxe diferente do 5
  da máquina de desenvolvimento, e um teste que só roda numa das duas não protege nada.
  O harness abaixo cabe em vinte linhas e roda igual no PowerShell 5.1 e no 7.

  Uso: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\windows\testes\nxt-comum.testes.ps1
  (ou node tools/testar-deploy.mjs, que roda este e os do Linux)
#>
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\nxt-comum.ps1')

$script:falhas = 0
$script:total = 0

function Deve([string]$nome, [scriptblock]$teste) {
  $script:total++
  try {
    $r = & $teste
    if ($r -isnot [bool] -or -not $r) { throw "esperava `$true, veio: $r" }
    Write-Host "  ok  $nome"
  } catch {
    $script:falhas++
    Write-Host "  XX  $nome -- $($_.Exception.Message)" -ForegroundColor Red
  }
}

function DeveLancar([string]$nome, [scriptblock]$teste) {
  $script:total++
  $lancou = $false
  try { & $teste | Out-Null } catch { $lancou = $true }
  if ($lancou) { Write-Host "  ok  $nome" }
  else { $script:falhas++; Write-Host "  XX  $nome -- não lançou" -ForegroundColor Red }
}

function Nova-PastaTemporaria {
  $p = Join-Path ([IO.Path]::GetTempPath()) ('nxt-teste-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $p | Out-Null
  return $p
}

Write-Host 'Comparar-Versao'
Deve 'menor'                         { (Comparar-Versao '2.3.0' '3.0.0') -eq -1 }
Deve 'igual com v e codinome'        { (Comparar-Versao 'v3.0.0-codd' '3.0.0') -eq 0 }
Deve 'compara número, não texto'     { (Comparar-Versao '3.0.10' '3.0.9') -eq 1 }
Deve 'menor no patch'                { (Comparar-Versao '3.0.0' '3.0.1') -eq -1 }
DeveLancar 'recusa texto que não é versão' { Comparar-Versao 'abc' '1.0.0' }

Write-Host 'Ler-VersaoDaPasta'
Deve 'lê o package.json' {
  $p = Nova-PastaTemporaria
  Set-Content -Path (Join-Path $p 'package.json') -Value '{ "name": "nxt", "version": "3.0.0" }' -Encoding ASCII
  (Ler-VersaoDaPasta $p) -eq '3.0.0'
}
Deve 'pasta sem package.json devolve nulo' { $null -eq (Ler-VersaoDaPasta (Nova-PastaTemporaria)) }

Write-Host 'Ajustar-WebEnv'
Deve 'grava NXT_API_URL com a porta da API' {
  $w = @{ PORT = '3100' }
  Ajustar-WebEnv $w '3005' | Out-Null
  $w['NXT_API_URL'] -eq 'http://127.0.0.1:3005' -and $w['PORT'] -eq '3100' -and $w['NODE_ENV'] -eq 'production'
}
Deve 'porta padrão do web é 3000' { $w = @{}; Ajustar-WebEnv $w '3001' | Out-Null; $w['PORT'] -eq '3000' }
Deve 'remove toda chave NEXT_PUBLIC_ e devolve as removidas' {
  $chave = 'NEXT_PUBLIC_' + 'X'
  $w = @{ $chave = '/api'; OUTRA = 'fica' }
  $removidas = @(Ajustar-WebEnv $w '3001')
  -not $w.ContainsKey($chave) -and $w['OUTRA'] -eq 'fica' -and $removidas.Count -eq 1 -and $removidas[0] -eq $chave
}

Write-Host 'Gravar-Env / Ler-Env'
Deve 'ida e volta preserva os valores, inclusive com =' {
  $arq = Join-Path (Nova-PastaTemporaria) 'x.env'
  Gravar-Env $arq @{ B = '2'; A = 'x=y'; C = 'com espaço' }
  $m = Ler-Env $arq
  $m['A'] -eq 'x=y' -and $m['B'] -eq '2' -and $m['C'] -eq 'com espaço'
}
Deve 'grava sem BOM (o --env-file do Node leria o BOM como parte do nome)' {
  $arq = Join-Path (Nova-PastaTemporaria) 'x.env'
  Gravar-Env $arq @{ A = '1' }
  ([IO.File]::ReadAllBytes($arq))[0] -ne 0xEF
}
Deve 'linhas em ordem alfabética' { ((Linhas-DoEnv @{ B = '2'; A = '1' }) -join ',') -eq 'A=1,B=2' }
Deve 'arquivo inexistente vira mapa vazio' { (Ler-Env 'C:\nao\existe\x.env').Count -eq 0 }

Write-Host 'Novo-Segredo'
Deve '48 bytes em base64 (64 caracteres)' { (Novo-Segredo).Length -eq 64 }
Deve 'duas chamadas, dois segredos' { (Novo-Segredo) -ne (Novo-Segredo) }

Write-Host 'Conferir-Sha256'
Deve 'reconhece o arquivo pelo SHA-256' {
  $arq = Join-Path (Nova-PastaTemporaria) 'x.bin'
  [IO.File]::WriteAllBytes($arq, [Text.Encoding]::ASCII.GetBytes('abc'))
  $tabela = @{ 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' = 'teste' }
  (Conferir-Sha256 $arq $tabela) -eq 'teste'
}
Deve 'arquivo diferente não é reconhecido' {
  $arq = Join-Path (Nova-PastaTemporaria) 'x.bin'
  [IO.File]::WriteAllBytes($arq, [Text.Encoding]::ASCII.GetBytes('abd'))
  $tabela = @{ 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' = 'teste' }
  $null -eq (Conferir-Sha256 $arq $tabela)
}
Deve 'WinSW confiáveis: as duas builds da 2.12.0, só hashes de 64 hex' {
  $WINSW_CONFIAVEIS.Count -eq 2 -and @($WINSW_CONFIAVEIS.Keys | Where-Object { $_ -notmatch '^[0-9a-f]{64}$' }).Count -eq 0
}

Write-Host 'Montar-XmlDoServico'
$modeloWeb = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot '..\nxt-web.xml')
$modeloApi = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot '..\nxt-api.xml')
Deve 'web: raiz trocada, só 127.0.0.1, variáveis com escape de XML' {
  $x = Montar-XmlDoServico $modeloWeb 'D:\apps\nxt' @{ NXT_API_URL = 'http://127.0.0.1:3001'; X = 'a&b' }
  $x.Contains('D:\apps\nxt\apps\web') -and $x.Contains('-H 127.0.0.1') -and $x.Contains('value="a&amp;b"') -and
    $x.Contains('<env name="NXT_API_URL" value="http://127.0.0.1:3001" />') -and -not $x.Contains('@RAIZ@') -and -not $x.Contains('@ENV@')
}
Deve 'web: XML montado é XML válido' {
  $x = Montar-XmlDoServico $modeloWeb 'C:\nxt' @{ PORT = '3000' }
  ([xml]$x).service.id -eq 'nxt-web'
}
Deve 'api: lê o api.env com --env-file, sem segredo no XML' {
  $x = Montar-XmlDoServico $modeloApi 'C:\nxt' @{}
  $x.Contains('--env-file="C:\nxt\config\api.env"') -and -not ($x -match 'DATABASE_URL|AUTH_JWT_SECRET') -and ([xml]$x).service.id -eq 'nxt-api'
}
Deve 'os dois guardam 90 dias de log (padrão 4.1)' {
  ([xml](Montar-XmlDoServico $modeloApi 'C:\nxt' @{})).service.log.keepFiles -eq '90' -and
    ([xml](Montar-XmlDoServico $modeloWeb 'C:\nxt' @{})).service.log.keepFiles -eq '90'
}
Deve 'conta virtual de cada serviço' { $CONTA_DO_SERVICO['nxt-api'] -eq 'NT SERVICE\nxt-api' -and $CONTA_DO_SERVICO['nxt-web'] -eq 'NT SERVICE\nxt-web' }

Write-Host 'Invocar-Externo'
Deve 'stderr com código de saída vira texto, não erro fatal' {
  $x = Invocar-Externo 'cmd.exe' @('/c', 'echo problema 1>&2 & exit 3')
  $x.Codigo -eq 3 -and $x.Saida -like '*problema*'
}

Write-Host 'Regras-DeAcl'
$regras = @(Regras-DeAcl 'C:\nxt' @('NT SERVICE\MSSQLSERVER'))
function Regra([string]$sufixo) { $regras | Where-Object { $_.Caminho -eq ('C:\nxt' + $sufixo) } | Select-Object -First 1 }
function Concede([object]$r, [string]$conta) { @($r.Conceder | Where-Object { $_ -like "$conta*" }) }
Deve 'nenhuma regra concede a Usuários, Usuários autenticados ou Todos' {
  $proibidos = '^(\*S-1-5-32-545|\*S-1-5-11|\*S-1-1-0|Users|Usuários|Authenticated Users|Everyone|Todos)'
  @($regras | ForEach-Object { $_.Conceder } | Where-Object { $_ -match $proibidos }).Count -eq 0
}
Deve 'raiz: herança cortada, Administradores e SYSTEM controle total' {
  $r = Regra ''
  $r.Cortar -and (Concede $r '*S-1-5-32-544:(OI)(CI)F').Count -eq 1 -and (Concede $r '*S-1-5-18:(OI)(CI)F').Count -eq 1
}
Deve 'raiz: contas dos serviços só leitura e execução' {
  $r = Regra ''
  (Concede $r 'NT SERVICE\nxt-api:(OI)(CI)RX').Count -eq 1 -and (Concede $r 'NT SERVICE\nxt-web:(OI)(CI)RX').Count -eq 1 -and
    @($r.Conceder | Where-Object { $_ -like 'NT SERVICE\nxt-*' -and $_ -notlike '*:(OI)(CI)RX' }).Count -eq 0
}
Deve 'escrita (M) das contas dos serviços só em logs, storage e cache do Next' {
  $comM = @($regras | Where-Object { @($_.Conceder | Where-Object { $_ -like 'NT SERVICE\nxt-*' -and $_ -match '\)M$' }).Count -gt 0 } | ForEach-Object { $_.Caminho.Substring(6) })
  ($comM -join ',') -eq '\logs,\storage,\apps\web\.next\cache'
}
Deve 'storage: só a API grava; cache do Next: só o web grava' {
  (Concede (Regra '\storage') 'NT SERVICE\nxt-web').Count -eq 0 -and (Concede (Regra '\apps\web\.next\cache') 'NT SERVICE\nxt-api').Count -eq 0
}
Deve 'backup: herança cortada, sem as contas do Nxt, com a conta do SQL Server' {
  $r = Regra '\backup'
  $r.Cortar -and (Concede $r 'NT SERVICE\nxt-').Count -eq 0 -and (Concede $r 'NT SERVICE\MSSQLSERVER:(OI)(CI)M').Count -eq 1
}
Deve 'conta do SQL Server aparece só no backup' {
  @($regras | Where-Object { (Concede $_ 'NT SERVICE\MSSQLSERVER').Count -gt 0 }).Count -eq 1
}
Deve 'config: herança cortada e sem as contas dos serviços na pasta' {
  $r = Regra '\config'
  $r.Cortar -and (Concede $r 'NT SERVICE\').Count -eq 0
}
Deve 'api.env só a API lê; web.env só o web lê; backup.env nenhum serviço' {
  (Concede (Regra '\config\api.env') 'NT SERVICE\nxt-api:R').Count -eq 1 -and (Concede (Regra '\config\api.env') 'NT SERVICE\nxt-web').Count -eq 0 -and
    (Concede (Regra '\config\web.env') 'NT SERVICE\nxt-web:R').Count -eq 1 -and (Concede (Regra '\config\web.env') 'NT SERVICE\nxt-api').Count -eq 0 -and
    (Concede (Regra '\config\backup.env') 'NT SERVICE\').Count -eq 0
}
Deve 'sem contas de serviço (instalação com -PularServicos): só Administradores e SYSTEM' {
  $sem = @(Regras-DeAcl 'C:\nxt' @() -SemContasDosServicos)
  @($sem | ForEach-Object { $_.Conceder } | Where-Object { $_ -like 'NT SERVICE\*' }).Count -eq 0
}

Write-Host 'Ler-ConexaoSql'
Deve 'porta vira vírgula (sintaxe do sqlcmd) e a senha perde as chaves do Prisma' {
  $c = Ler-ConexaoSql 'sqlserver://srv:1433;database=nxt;user=nxt_migrate;password={a;b};encrypt=true'
  $c.Servidor -eq 'srv,1433' -and $c.Banco -eq 'nxt' -and $c.Usuario -eq 'nxt_migrate' -and $c.Senha -eq 'a;b'
}
Deve 'instância nomeada e username' {
  $c = Ler-ConexaoSql 'sqlserver://srv\INST;database=x;username=u;password=p'
  $c.Servidor -eq 'srv\INST' -and $c.Usuario -eq 'u' -and $c.Senha -eq 'p'
}
Deve 'aceita aspas em volta' { (Ler-ConexaoSql '"sqlserver://s;database=d;user=u;password=p"').Banco -eq 'd' }
DeveLancar 'recusa URL sem banco' { Ler-ConexaoSql 'sqlserver://s;user=u;password=p' }

Write-Host 'Gravar-Estado'
Deve 'grava JSON com resultado, quando e os extras' {
  $arq = Join-Path (Nova-PastaTemporaria) 'estado.json'
  Gravar-Estado $arq 'falha' 'Backup falhou' @{ arquivo = 'x.bak'; cifrado = $false }
  $j = Get-Content -Raw -Encoding UTF8 $arq | ConvertFrom-Json
  $j.resultado -eq 'falha' -and $j.mensagem -eq 'Backup falhou' -and $j.arquivo -eq 'x.bak' -and $j.quando -match '^\d{4}-\d{2}-\d{2}T'
}
DeveLancar 'recusa resultado fora de ok/aviso/falha' { Gravar-Estado (Join-Path (Nova-PastaTemporaria) 'e.json') 'talvez' 'x' @{} }
DeveLancar 'recusa extra com nome de senha' { Gravar-Estado (Join-Path (Nova-PastaTemporaria) 'e.json') 'ok' 'x' @{ senha = '1' } }

Write-Host 'Decidir-CopiaExterna'
Deve 'sem parâmetro, preserva o destino guardado (atualização não perde a cópia)' {
  $d = Decidir-CopiaExterna '' '\\nas\x' $false
  $d.CopiaPara -eq '\\nas\x' -and -not $d.SemCopia
}
Deve 'parâmetro vence o guardado' { (Decidir-CopiaExterna '\\a' '\\b' $false).CopiaPara -eq '\\a' }
Deve 'dispensa explícita aceita sem destino' { $d = Decidir-CopiaExterna '' '' $true; $d.SemCopia -and -not $d.CopiaPara }
Deve 'dispensa guardada continua valendo' { (Decidir-CopiaExterna '' '' $false 'sim').SemCopia }
Deve 'destino informado anula a dispensa guardada' { $d = Decidir-CopiaExterna '\\a' '' $false 'sim'; $d.CopiaPara -eq '\\a' -and -not $d.SemCopia }
DeveLancar 'sem destino e sem dispensa: recusa (produção exige cópia fora)' { Decidir-CopiaExterna '' '' $false }

Write-Host 'Validar-Origem'
Deve 'pasta vazia: aponta os quatro problemas' { @(Validar-Origem (Nova-PastaTemporaria)).Count -eq 4 }
Deve 'pasta construída ou pacote com o mínimo: nenhum problema' {
  $p = Nova-PastaTemporaria
  foreach ($d in @('apps\api\dist', 'apps\web\.next', 'node_modules\prisma\build')) { New-Item -ItemType Directory -Path (Join-Path $p $d) -Force | Out-Null }
  Set-Content -Path (Join-Path $p 'node_modules\prisma\build\index.js') -Value '' -Encoding ASCII
  Set-Content -Path (Join-Path $p 'package.json') -Value '{ "version": "3.0.0" }' -Encoding ASCII
  @(Validar-Origem $p).Count -eq 0
}

Write-Host 'Aguardar-Resposta'
Deve 'espera até responder 2xx' {
  $script:respostas = @(503, 503, 200)
  $script:i = 0
  Aguardar-Resposta 'http://x' 10 { param($u) $r = $script:respostas[$script:i]; $script:i++; $r } -Intervalo 0
}
Deve 'desiste quando o prazo estoura' {
  -not (Aguardar-Resposta 'http://x' 1 { param($u) 503 } -Intervalo 1)
}
Deve 'erro de conexão conta como "ainda não"' {
  $script:j = 0
  Aguardar-Resposta 'http://x' 10 { param($u) $script:j++; if ($script:j -lt 2) { throw 'recusada' }; 204 } -Intervalo 0
}

Write-Host 'Separar-SenhaDoSeed'
$saidaSeed = @('Organização provisionada: org_nxt', '====================', 'Senha inicial do administrador: Xy7-segredo', 'Troque no primeiro acesso.', '====================', 'Admin provisionado: ti@x.com.br')
Deve 'a senha fica só no bloco' {
  $r = Separar-SenhaDoSeed $saidaSeed
  $r.Bloco.Count -eq 4 -and ($r.Bloco -join ' ') -like '*Xy7-segredo*' -and -not (($r.Resto -join ' ') -like '*Xy7-segredo*') -and $r.Resto.Count -eq 2
}
Deve 'sem bloco (senha passada pelo instalador): tudo é resto' { $r = Separar-SenhaDoSeed @('a', 'b'); $r.Bloco.Count -eq 0 -and $r.Resto.Count -eq 2 }
Deve 'bloco sem fechamento: nada é escondido' { $r = Separar-SenhaDoSeed @('====', 'x'); $r.Bloco.Count -eq 0 -and $r.Resto.Count -eq 2 }

Write-Host 'Avaliar-EnvDaApi / Avaliar-EnvDoWeb / Avaliar-Escuta'
$segredoTeste = 'a' * 64
$apiOk = @{ NODE_ENV = 'production'; DATABASE_URL = 'sqlserver://s;database=d'; AUTH_JWT_SECRET = $segredoTeste; MAIL_ENCRYPTION_KEY = $segredoTeste; WEB_URL = 'https://nxt.empresa.com.br' }
Deve 'api.env completo: nenhuma falta' { @(Avaliar-EnvDaApi $apiOk).Count -eq 0 }
Deve 'segredo curto: aponta o NOME, nunca o valor' {
  $m = $apiOk.Clone(); $m['AUTH_JWT_SECRET'] = 'curto-XYZ'
  $f = @(Avaliar-EnvDaApi $m)
  $f.Count -eq 1 -and $f[0] -like '*AUTH_JWT_SECRET*' -and $f[0] -notlike '*curto-XYZ*'
}
Deve 'faltando banco e fora de produção: duas faltas' {
  $m = $apiOk.Clone(); $m.Remove('DATABASE_URL'); $m['NODE_ENV'] = 'development'
  @(Avaliar-EnvDaApi $m).Count -eq 2
}
Deve 'web.env certo: nenhuma falta' { @(Avaliar-EnvDoWeb @{ NXT_API_URL = 'http://127.0.0.1:3001'; PORT = '3000' }).Count -eq 0 }
Deve 'web.env com chave NEXT_PUBLIC_ ou API fora da máquina: aponta' {
  @(Avaliar-EnvDoWeb @{ NXT_API_URL = 'http://127.0.0.1:3001'; ('NEXT_PUBLIC_' + 'X') = '/api' }).Count -eq 1 -and
    @(Avaliar-EnvDoWeb @{ NXT_API_URL = 'http://10.0.0.5:3001' }).Count -eq 1 -and @(Avaliar-EnvDoWeb @{}).Count -eq 1
}
Deve 'porta ouvindo fora de 127.0.0.1/::1 é problema' {
  @(Avaliar-Escuta @('127.0.0.1', '::1')).Count -eq 0 -and @(Avaliar-Escuta @('127.0.0.1', '0.0.0.0')).Count -eq 1 -and @(Avaliar-Escuta @('::')).Count -eq 1
}

Write-Host ''
if ($script:falhas -gt 0) {
  Write-Host "REPROVADO: $($script:falhas) de $($script:total) teste(s)" -ForegroundColor Red
  exit 1
}
Write-Host "OK: $($script:total) teste(s)"
