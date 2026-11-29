/* Conferência de versão (A-05, R-03).
 *
 * 1. Todos os package.json do monorepo (raiz + workspaces) com a MESMA versão. O
 *    número que o cliente vê sai daqui; um pacote esquecido em 2.2.0 faz o pacote de
 *    produção dizer uma coisa e o código outra, e ninguém percebe até o suporte.
 * 2. Uma linha de Node só: `.nvmrc` (desenvolvimento), `engines` (instalação) e o CI
 *    (`node-version-file: .nvmrc`) concordam. Antes eram três: >=20, 22 e 24.
 *
 * Uso: node tools/check-versao.mjs   (sai 1 e lista os problemas)
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/** @param {{caminho: string, versao: string | undefined}[]} pacotes */
export function conferirVersoes(pacotes) {
  const referencia = pacotes[0]
  const problemas = []
  for (const p of pacotes) {
    if (!p.versao) problemas.push(`${p.caminho} não tem "version" (esperado ${referencia.versao}).`)
    else if (p.versao !== referencia.versao) {
      problemas.push(
        `${p.caminho} está em ${p.versao}, mas ${referencia.caminho} está em ${referencia.versao}.`,
      )
    }
  }
  return problemas
}

const numeros = (v) =>
  v
    .replace(/^v/, '')
    .split('.')
    .map((n) => Number(n) || 0)
const comparar = (a, b) => {
  const [x, y] = [numeros(a), numeros(b)]
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

/** Avalia um intervalo simples de semver (comparadores separados por espaço,
 *  `^N`, `N`, `N.x`). Basta para `engines`; não é um semver completo. */
export function aceita(intervalo, versao) {
  return intervalo
    .trim()
    .split(/\s+/)
    .every((c) => {
      let m
      if ((m = c.match(/^(>=|<=|>|<|=)?v?(\d+(?:\.\d+){0,2})$/)) && m[1]) {
        const d = comparar(versao, m[2])
        return { '>=': d >= 0, '<=': d <= 0, '>': d > 0, '<': d < 0, '=': d === 0 }[m[1]]
      }
      if ((m = c.match(/^\^?v?(\d+)(?:\.(?:\d+|x|\*))*$/)))
        return numeros(versao)[0] === Number(m[1])
      throw new Error(`intervalo de engines não entendido: "${c}"`)
    })
}

/** @param {{nvmrc?: string, engines?: string, ci?: string}} entrada */
export function conferirLinhaDoNode({ nvmrc, engines, ci }) {
  const problemas = []
  const linha = Number(
    String(nvmrc ?? '')
      .trim()
      .replace(/^v/, '')
      .split('.')[0],
  )
  if (!linha) return ['.nvmrc ausente ou sem número de versão (ex.: "24").']

  if (!engines) problemas.push('package.json sem "engines.node".')
  else {
    try {
      if (!aceita(engines, `${linha}.0.0`))
        problemas.push(`engines.node "${engines}" não aceita o Node ${linha} do .nvmrc.`)
      else if (aceita(engines, `${linha + 1}.0.0`) || aceita(engines, `${linha - 1}.99.99`)) {
        problemas.push(
          `engines.node "${engines}" aceita outra linha além do Node ${linha}; use ">=${linha} <${linha + 1}".`,
        )
      }
    } catch (e) {
      problemas.push(e.message)
    }
  }

  if (ci !== undefined) {
    const passos = (ci.match(/actions\/setup-node@/g) ?? []).length
    const comArquivo = (ci.match(/node-version-file:\s*['"]?\.nvmrc['"]?/g) ?? []).length
    if (/^\s*node-version:\s/m.test(ci) || comArquivo < passos) {
      problemas.push(
        'Todo actions/setup-node do CI deve usar "node-version-file: .nvmrc", não uma versão fixa.',
      )
    }
  }
  return problemas
}

function pacotesDoRepo(raiz) {
  const raizPkg = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8'))
  const caminhos = ['package.json']
  for (const padrao of raizPkg.workspaces ?? []) {
    const base = padrao.replace(/\/\*$/, '')
    if (!existsSync(join(raiz, base))) continue
    for (const d of readdirSync(join(raiz, base), { withFileTypes: true })) {
      if (d.isDirectory() && existsSync(join(raiz, base, d.name, 'package.json')))
        caminhos.push(`${base}/${d.name}/package.json`)
    }
  }
  return caminhos.map((caminho) => ({
    caminho,
    versao: JSON.parse(readFileSync(join(raiz, caminho), 'utf8')).version,
  }))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
  const ler = (p) => (existsSync(join(raiz, p)) ? readFileSync(join(raiz, p), 'utf8') : undefined)
  const pacotes = pacotesDoRepo(raiz)
  const problemas = [
    ...conferirVersoes(pacotes),
    ...conferirLinhaDoNode({
      nvmrc: ler('.nvmrc'),
      engines: JSON.parse(ler('package.json')).engines?.node,
      ci: ler('.github/workflows/ci.yml'),
    }),
  ]
  if (problemas.length) {
    console.error('Versões incoerentes:')
    for (const p of problemas) console.error(`  - ${p}`)
    process.exit(1)
  }
  console.log(
    `Versão ${pacotes[0].versao} em ${pacotes.length} package.json; Node ${ler('.nvmrc').trim()} em .nvmrc, engines e CI.`,
  )
}
