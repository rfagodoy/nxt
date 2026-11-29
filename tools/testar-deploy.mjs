#!/usr/bin/env node
/* Testa os scripts de implantação sem instalar nada.
 *
 * 1. Sintaxe: todo deploy/**\/*.ps1 passa pelo parser do PowerShell e todo .sh por
 *    `bash -n`. Erro de sintaxe num instalador só aparece no servidor do cliente — o
 *    pior lugar para descobrir.
 * 2. Testes das funções: deploy/windows/testes/*.testes.ps1 e
 *    deploy/linux/testes/*.testes.sh. A lógica que dá para testar (versão, .env, ACL,
 *    conexão do banco, espera do health…) mora em nxt-comum.ps1 / nxt-comum.sh
 *    justamente para isso.
 *
 * Cada parte roda quando o interpretador existe na máquina (powershell.exe ou pwsh;
 * bash) e é listada como "pulada" quando não existe — o CI Linux roda a parte do bash,
 * a máquina Windows roda as duas (Git Bash).
 *
 * Uso: node tools/testar-deploy.mjs
 */
import { readdirSync, statSync } from 'node:fs'
import { join, extname, relative, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const DEPLOY = join(RAIZ, 'deploy')

function arquivos(dir) {
  const saida = []
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) saida.push(...arquivos(caminho))
    else saida.push(caminho)
  }
  return saida
}

function existe(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  return !r.error && r.status === 0
}

const powershell = ['powershell.exe', 'pwsh'].find((c) =>
  existe(c, ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.Major']),
)
const bash = existe('bash', ['-c', 'true']) ? 'bash' : null

const todos = arquivos(DEPLOY)
const ps1 = todos.filter((f) => extname(f).toLowerCase() === '.ps1')
const sh = todos.filter((f) => extname(f).toLowerCase() === '.sh')
const rel = (f) => relative(RAIZ, f).replace(/\\/g, '/')

const falhas = []

/* Chamado a partir do pwsh (o shell padrão do runner Windows), o powershell.exe 5.1 herda o
   PSModulePath do pwsh e não acha os módulos dele: some até o Get-FileHash. Sem a variável,
   o 5.1 monta o próprio caminho — o mesmo de um Windows Server de verdade. */
const ambienteSemModulosDoPwsh = () => {
  const env = { ...process.env }
  for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k]
  return env
}

function rodar(rotulo, cmd, args) {
  const env = cmd === 'powershell.exe' ? ambienteSemModulosDoPwsh() : process.env
  const r = spawnSync(cmd, args, { encoding: 'utf8', cwd: RAIZ, env })
  const saida = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim()
  if (r.status !== 0) {
    falhas.push(rotulo)
    console.log(`\n✗ ${rotulo}\n${saida}`)
  } else {
    console.log(`\n✓ ${rotulo}`)
    if (process.env.VERBOSO) console.log(saida)
    else {
      const ultima = saida.split(/\r?\n/).pop()
      if (ultima) console.log(`  ${ultima}`)
    }
  }
}

if (powershell) {
  // ParseFile devolve os erros em vez de lançar: é preciso listar e sair com 1.
  const lista = ps1.map((f) => `'${f.replace(/'/g, "''")}'`).join(',')
  const script = [
    '$erros = 0',
    `foreach ($f in @(${lista})) {`,
    '  $t = $null; $e = $null',
    '  [void][System.Management.Automation.Language.Parser]::ParseFile($f, [ref]$t, [ref]$e)',
    '  foreach ($x in $e) { $erros++; Write-Output ("{0}:{1}: {2}" -f $f, $x.Extent.StartLineNumber, $x.Message) }',
    '}',
    'if ($erros -gt 0) { exit 1 }',
    `Write-Output "${ps1.length} arquivo(s) .ps1 sem erro de sintaxe"`,
  ].join('\n')
  rodar('sintaxe dos .ps1 (parser do PowerShell)', powershell, [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    script,
  ])
  /* As funções dos instaladores do Windows chamam cmd.exe, Event Log, icacls…: só fazem
     sentido no Windows. No pwsh do Linux (o CI) vale a sintaxe; os testes das funções
     rodam na máquina Windows (Git Bash) e no job pacote-windows. */
  if (process.platform !== 'win32')
    console.log('\n- fora do Windows: testes das funções dos .ps1 pulados (só a sintaxe vale aqui)')
  for (const t of process.platform === 'win32'
    ? ps1.filter((f) => f.endsWith('.testes.ps1'))
    : []) {
    rodar(`testes ${rel(t)}`, powershell, [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      t,
    ])
  }
} else {
  console.log('\n- PowerShell não encontrado: sintaxe e testes dos .ps1 pulados')
}

if (bash) {
  let comErro = 0
  for (const f of sh) {
    const r = spawnSync(bash, ['-n', f], { encoding: 'utf8' })
    if (r.status !== 0) {
      comErro++
      falhas.push(`sintaxe ${rel(f)}`)
      console.log(`\n✗ sintaxe ${rel(f)}\n${r.stderr}`)
    }
  }
  if (comErro === 0) console.log(`\n✓ sintaxe dos .sh (bash -n): ${sh.length} arquivo(s) sem erro`)
  for (const t of sh.filter((f) => f.endsWith('.testes.sh'))) {
    rodar(`testes ${rel(t)}`, bash, [rel(t)])
  }
} else {
  console.log('\n- bash não encontrado: sintaxe e testes dos .sh pulados')
}

if (falhas.length > 0) {
  console.error(`\nREPROVADO: ${falhas.length} falha(s)`)
  process.exit(1)
}
console.log('\nOK — scripts de implantação testados.')
