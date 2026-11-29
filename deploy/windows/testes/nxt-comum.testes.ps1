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

Write-Host ''
if ($script:falhas -gt 0) {
  Write-Host "REPROVADO: $($script:falhas) de $($script:total) teste(s)" -ForegroundColor Red
  exit 1
}
Write-Host "OK: $($script:total) teste(s)"
