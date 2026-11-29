/* Pacote de produção (D-06, D-12, R-01, R-05).
 *
 * Antes, a instalação copiava a pasta construída na máquina de quem entregava — com o
 * node_modules inteiro (vitest, eslint, Nest CLI…), o que estivesse fora do lockfile e
 * qualquer .env esquecido. Agora o pacote sai de um script:
 *
 *   1. build limpo: clona o commit atual numa pasta nova, `npm ci` + `prisma generate` +
 *      `npm run build` (com --sem-build, usa o build que já está na árvore — é o que o
 *      CI faz, logo depois de construir e testar);
 *   2. copia o layout que o instalador espera (deploy/windows/install-nxt.ps1), sem
 *      .env, cache, fontes do web e testes;
 *   3. `npm ci --omit=dev --ignore-scripts` dentro da cópia: só dependências de
 *      produção, exatamente as do package-lock.json;
 *   4. o que o --ignore-scripts pulou e a produção precisa: engines do Prisma (o
 *      instalador roda `prisma migrate deploy`) e o client gerado;
 *   5. troca os links de workspace (@nxt/*) por cópias reais — link não sobrevive ao
 *      zip nem ao robocopy;
 *   6. confere que não há ferramenta de desenvolvimento, grava VERSAO.txt, zipa e grava
 *      o SHA-256 ao lado (<zip>.sha256, formato do sha256sum).
 *
 * O pacote é por plataforma: engines do Prisma e binários nativos (sharp, swc) mudam.
 *
 * Uso: node tools/montar-pacote.mjs [--sem-build] [--permitir-sujo] [--saida <pasta>]
 */
import { createHash } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
  cpSync,
  lstatSync,
  statSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative, resolve, basename } from 'node:path'

/** Mesma lista de `deploy/windows/install-nxt.ps1` (foreach $parte in ...). */
export const LAYOUT = [
  'apps/api',
  'apps/web',
  'packages',
  'deploy',
  'tools',
  'node_modules',
  'package.json',
  'package-lock.json',
]

const FORA = [
  /(^|\/)node_modules(\/|$)/, // vem do npm ci de produção, não da árvore de build
  /(^|\/)\.env(\.(?!example$)[^/]*)?$/, // segredo nunca vai no pacote; o exemplo vai
  /^apps\/web\/\.next\/cache(\/|$)/,
  /^apps\/web\/src(\/|$)/, // o Next roda do .next
  /(^|\/)\.turbo(\/|$)/,
  /\.tsbuildinfo$/,
  /(^|\/)uploads(\/|$)/,
  /(^|\/)test(\/|$)/,
  /\.test\.[cm]?[jt]sx?$/,
  /(^|\/)(scratchpad|\.nxt-roteiros|pacote)(\/|$)/,
]

/** Decide se um caminho relativo à raiz entra no pacote. */
export function deveCopiar(caminho) {
  const c = caminho.split('\\').join('/')
  return !FORA.some((r) => r.test(c))
}

export function sha256DoArquivo(caminho) {
  return new Promise((ok, erro) => {
    const h = createHash('sha256')
    createReadStream(caminho)
      .on('data', (d) => h.update(d))
      .on('end', () => ok(h.digest('hex')))
      .on('error', erro)
  })
}

export const linhaSha256 = (hash, nome) => `${hash}  ${nome}\n`

export const nomeDoPacote = (versao, plataforma, arq = 'x64') =>
  `nxt-${versao}-${plataforma === 'win32' ? 'windows' : plataforma}-${arq}`

/* Se algum destes aparecer no node_modules do pacote, uma devDependency vazou. */
const SO_DESENVOLVIMENTO = [
  'vitest',
  'eslint',
  '@nestjs/cli',
  'turbo',
  'typescript-eslint',
  '@playwright/test',
  'prettier',
]
export const proibidosNoPacote = (instalados) =>
  instalados.filter((n) => SO_DESENVOLVIMENTO.includes(n))

/* O Next.js declara o Playwright como dependência opcional de pares (peer). O lockfile o
   marca "devOptional", e o `npm ci --omit=dev` o instala mesmo assim. Em produção ninguém
   o usa: sai do pacote antes da conferência (achado do CI da integração, 29/11/2026). */
/* O pacote não leva apps/web/src (o Next roda do .next), mas o next.config é lido no
   `next start`: o que ele importar de src/ some e o web não sobe. */
export const importaDeSrc = (codigoDoNextConfig) =>
  /from\s+['"]\.\/src\//.test(codigoDoNextConfig) ||
  /require\(\s*['"]\.\/src\//.test(codigoDoNextConfig)

export const PARES_DE_TESTE = ['@playwright/test', 'playwright', 'playwright-core']

/* ─── execução ─────────────────────────────────────────────────────────────── */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const eWindows = process.platform === 'win32'

function rodar(cmd, args, cwd, extra = {}) {
  console.log(`  $ ${cmd} ${args.join(' ')}   (${relative(RAIZ, cwd) || '.'})`)
  const r = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: eWindows,
    env: { ...process.env, ...extra },
  })
  if (r.status !== 0) throw new Error(`falhou: ${cmd} ${args.join(' ')} (código ${r.status})`)
}
const saidaDe = (cmd, args, cwd) =>
  spawnSync(cmd, args, { cwd, encoding: 'utf8', shell: eWindows }).stdout?.trim() ?? ''

function copiarFiltrado(origem, destino, raizRel) {
  const st = lstatSync(origem)
  if (!deveCopiar(raizRel)) return
  if (st.isDirectory()) {
    mkdirSync(destino, { recursive: true })
    for (const nome of readdirSync(origem))
      copiarFiltrado(join(origem, nome), join(destino, nome), `${raizRel}/${nome}`)
  } else if (st.isFile()) {
    cpSync(origem, destino)
  }
}

/** Troca node_modules/@nxt/* (links de workspace) por cópias reais dos pacotes. */
function materializarWorkspaces(pasta) {
  const escopo = join(pasta, 'node_modules', '@nxt')
  if (!existsSync(escopo)) return
  const pacotes = Object.fromEntries(
    readdirSync(join(pasta, 'packages'))
      .filter((d) => existsSync(join(pasta, 'packages', d, 'package.json')))
      .map((d) => [
        JSON.parse(readFileSync(join(pasta, 'packages', d, 'package.json'), 'utf8')).name,
        join(pasta, 'packages', d),
      ]),
  )
  for (const nome of readdirSync(escopo)) {
    const link = join(escopo, nome)
    rmSync(link, { recursive: true, force: true }) // em link/junção, remove só o link
    const real = pacotes[`@nxt/${nome}`]
    if (real)
      cpSync(real, link, {
        recursive: true,
        filter: (o) => !/[\\/]node_modules([\\/]|$)/.test(relative(real, o)),
      })
    // @nxt/api e @nxt/web são as próprias aplicações: ninguém as importa, o link só sai
  }
}

function zipar(pasta, zip) {
  rmSync(zip, { force: true })
  if (eWindows) {
    // bsdtar do Windows (System32) grava .zip com -a; o tar do Git Bash não sabe
    const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    rodar(tar, ['-a', '-c', '-f', zip, '-C', pasta, '.'], dirname(pasta))
  } else {
    rodar('zip', ['-qry', zip, '.'], pasta)
  }
}

async function main() {
  const args = process.argv.slice(2)
  const semBuild = args.includes('--sem-build')
  const permitirSujo = args.includes('--permitir-sujo')
  const iSaida = args.indexOf('--saida')
  const saida = resolve(RAIZ, iSaida >= 0 ? args[iSaida + 1] : 'pacote')

  const commit = saidaDe('git', ['rev-parse', 'HEAD'], RAIZ)
  const sujo = saidaDe('git', ['status', '--porcelain', '--untracked-files=no'], RAIZ)
  if (sujo && !permitirSujo) {
    throw new Error(
      'Há mudança não commitada. O pacote tem de corresponder a um commit; commite ou use --permitir-sujo (só para teste).',
    )
  }
  const versao = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8')).version
  const nome = nomeDoPacote(versao, process.platform, process.arch)
  mkdirSync(saida, { recursive: true })

  // 1. build limpo
  let fonte = RAIZ
  if (!semBuild) {
    fonte = join(saida, `fonte-${commit.slice(0, 12)}`)
    console.log(`\n1) Build limpo do commit ${commit.slice(0, 12)} em ${fonte}`)
    rmSync(fonte, { recursive: true, force: true })
    rodar('git', ['clone', '--quiet', '--no-hardlinks', RAIZ, fonte], RAIZ)
    rodar('git', ['checkout', '--quiet', commit], fonte)
    rodar('npm', ['ci'], fonte)
    rodar('npm', ['run', 'db:generate', '--workspace', '@nxt/database'], fonte)
    rodar('npm', ['run', 'build'], fonte)
  } else {
    console.log('\n1) Usando o build que já está na árvore (--sem-build)')
  }
  for (const exigido of [
    'apps/api/dist/apps/api/src/main.js',
    'apps/web/.next/BUILD_ID',
    'packages/database/dist/index.js',
  ]) {
    if (!existsSync(join(fonte, exigido)))
      throw new Error(`Falta ${exigido} na origem: o build não foi feito.`)
  }

  // 2. layout
  const pasta = join(saida, nome)
  console.log(`\n2) Copiando o layout para ${pasta}`)
  rmSync(pasta, { recursive: true, force: true })
  mkdirSync(pasta, { recursive: true })
  for (const parte of LAYOUT) {
    if (parte === 'node_modules') continue
    if (existsSync(join(fonte, parte)))
      copiarFiltrado(join(fonte, parte), join(pasta, parte), parte)
  }

  // 3. só dependências de produção, do lockfile
  console.log('\n3) Dependências de produção')
  rodar('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], pasta)

  // 4. Prisma: engines (migrate deploy no cliente, que pode estar sem internet) e client
  console.log('\n4) Prisma: engines e client gerado')
  rodar('node', [join('node_modules', '@prisma', 'engines', 'scripts', 'postinstall.js')], pasta)
  rodar(
    'node',
    [
      join('node_modules', 'prisma', 'build', 'index.js'),
      'generate',
      '--schema',
      join('packages', 'database', 'prisma', 'schema.prisma'),
    ],
    pasta,
  )

  // 5. links de workspace → cópias
  console.log('\n5) Pacotes internos (@nxt/*) como cópias reais')
  materializarWorkspaces(pasta)

  // 6. conferências
  console.log('\n6) Conferindo o pacote')
  const nm = join(pasta, 'node_modules')
  for (const par of PARES_DE_TESTE) rmSync(join(nm, par), { recursive: true, force: true })
  const instalados = readdirSync(nm).flatMap((d) =>
    d.startsWith('@') ? readdirSync(join(nm, d)).map((s) => `${d}/${s}`) : [d],
  )
  const vazou = proibidosNoPacote(instalados)
  if (vazou.length) throw new Error(`devDependencies no pacote: ${vazou.join(', ')}`)
  if (importaDeSrc(readFileSync(join(pasta, 'apps', 'web', 'next.config.ts'), 'utf8')))
    throw new Error('apps/web/next.config.ts importa de ./src/, que não vai no pacote')
  const engines = readdirSync(join(nm, '@prisma', 'engines'))
  if (!engines.some((f) => f.startsWith('schema-engine')))
    throw new Error('schema-engine do Prisma ausente: o migrate deploy não rodaria no cliente.')
  if (!existsSync(join(nm, '.prisma', 'client', 'index.js')))
    throw new Error('Prisma client não foi gerado.')
  for (const n of readdirSync(join(nm, '@nxt'))) {
    if (lstatSync(join(nm, '@nxt', n)).isSymbolicLink())
      throw new Error(`node_modules/@nxt/${n} continua link`)
  }
  for (const env of ['apps/api/.env', 'apps/web/.env.local', 'apps/web/.env']) {
    if (existsSync(join(pasta, env))) throw new Error(`${env} entrou no pacote`)
  }

  writeFileSync(
    join(pasta, 'VERSAO.txt'),
    [
      `Nxt ${versao}`,
      `commit ${commit}${sujo ? ' (com mudanças não commitadas — NÃO distribuir)' : ''}`,
      `montado em ${new Date().toISOString()}`,
      `plataforma ${process.platform}-${process.arch}, Node ${process.version}`,
      '',
    ].join('\n'),
  )

  const zip = join(saida, `${nome}.zip`)
  console.log(`\n7) Zipando ${basename(zip)}`)
  zipar(pasta, zip)
  const hash = await sha256DoArquivo(zip)
  writeFileSync(`${zip}.sha256`, linhaSha256(hash, basename(zip)))
  const mb = (statSync(zip).size / 1024 / 1024).toFixed(1)
  console.log(`\nPacote: ${zip} (${mb} MB)\nSHA-256: ${hash}\n`)
  if (!semBuild) rmSync(fonte, { recursive: true, force: true })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`\nPacote NÃO montado: ${e.message}`)
    process.exit(1)
  })
}
