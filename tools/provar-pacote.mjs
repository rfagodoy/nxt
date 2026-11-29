/* Prova de que o pacote de produção SOBE (D-06).
 *
 * Montar o .zip não basta: a API compilada já quebrou com MODULE_NOT_FOUND por resolver
 * um pacote interno pelo fonte .ts. Isto pega a pasta do pacote (descompactada), aplica
 * as migrações com o Prisma do próprio pacote, sobe a API e o web como os serviços
 * sobem (mesmos diretórios e comandos de deploy/windows/nxt-*.xml) e bate em
 * /api/health e /sign-in. Encerra os dois no fim.
 *
 * Uso: DATABASE_URL=... AUTH_JWT_SECRET=... MAIL_ENCRYPTION_KEY=...  *        node tools/provar-pacote.mjs <pasta-do-pacote> [portaApi] [portaWeb]
 *
 * NODE_ENV da prova: `production`, como o serviço, a menos que PROVA_NODE_ENV diga outro.
 * O CI usa `test`, porque o SQL Server em container tem certificado autoassinado e a API
 * em produção recusa `trustServerCertificate=true` (B-11, conexao-segura.ts) — regra que
 * tem teste próprio. Esta prova é sobre o pacote resolver os módulos e subir.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const pasta = resolve(process.argv[2] ?? '')
const PORTA_API = Number(process.argv[3] ?? 3301)
const PORTA_WEB = Number(process.argv[4] ?? 3300)
const eWindows = process.platform === 'win32'

if (!process.argv[2] || !existsSync(join(pasta, 'VERSAO.txt'))) {
  console.error('Informe a pasta do pacote descompactado (a que tem VERSAO.txt).')
  process.exit(2)
}
for (const v of ['DATABASE_URL', 'AUTH_JWT_SECRET', 'MAIL_ENCRYPTION_KEY']) {
  if (!process.env[v]) {
    console.error(`Defina ${v}.`)
    process.exit(2)
  }
}

const processos = []
function subir(nome, args, cwd, env) {
  const p = spawn(process.execPath, args, {
    cwd,
    env: { ...process.env, NODE_ENV: process.env.PROVA_NODE_ENV || 'production', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const log = []
  p.stdout.on('data', (d) => log.push(String(d)))
  p.stderr.on('data', (d) => log.push(String(d)))
  p.on('exit', (c) => {
    if (c) log.push(`[${nome} saiu com ${c}]`)
  })
  processos.push({ nome, p, log })
  return p
}
function encerrar() {
  for (const { p } of processos) {
    if (p.exitCode !== null) continue
    if (eWindows) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' })
    else p.kill('SIGTERM')
  }
}

async function esperar(url, ms, aceita = (r) => r.ok) {
  const fim = Date.now() + ms
  let ultimo = ''
  while (Date.now() < fim) {
    try {
      const r = await fetch(url, { redirect: 'manual' })
      if (aceita(r)) return r
      ultimo = `HTTP ${r.status}`
    } catch (e) {
      ultimo = e.cause?.code ?? e.message
    }
    if (processos.some(({ p }) => p.exitCode !== null)) break
    await new Promise((ok) => setTimeout(ok, 1000))
  }
  throw new Error(`${url} não respondeu (${ultimo})`)
}

async function main() {
  console.log('1) Migrações com o Prisma do pacote')
  const m = spawnSync(
    process.execPath,
    [
      join('node_modules', 'prisma', 'build', 'index.js'),
      'migrate',
      'deploy',
      '--schema',
      join('packages', 'database', 'prisma', 'schema.prisma'),
    ],
    { cwd: pasta, stdio: 'inherit' },
  )
  if (m.status !== 0) throw new Error('prisma migrate deploy falhou com o Prisma do pacote')

  console.log(`2) API (porta ${PORTA_API}), como o serviço nxt-api`)
  subir('api', [join('dist', 'apps', 'api', 'src', 'main')], join(pasta, 'apps', 'api'), {
    PORT: String(PORTA_API),
  })
  const saude = await esperar(`http://127.0.0.1:${PORTA_API}/api/health`, 90_000)
  console.log(`   /api/health → ${saude.status} ${await saude.text()}`)

  console.log(`3) Web (porta ${PORTA_WEB}), como o serviço nxt-web`)
  const api = `http://127.0.0.1:${PORTA_API}`
  subir(
    'web',
    [
      join('..', '..', 'node_modules', 'next', 'dist', 'bin', 'next'),
      'start',
      '-p',
      String(PORTA_WEB),
      '-H',
      '127.0.0.1',
    ],
    join(pasta, 'apps', 'web'),
    { PORT: String(PORTA_WEB), NXT_API_URL: api, NEXT_PUBLIC_API_URL: api },
  )
  const login = await esperar(`http://127.0.0.1:${PORTA_WEB}/sign-in`, 90_000)
  console.log(`   /sign-in → ${login.status}`)
  console.log('\nO pacote sobe: API e web responderam.')
}

main()
  .catch((e) => {
    console.error(`\nO pacote NÃO subiu: ${e.message}`)
    for (const { nome, log } of processos)
      console.error(`\n--- ${nome} (fim do log) ---\n${log.join('').slice(-3000)}`)
    process.exitCode = 1
  })
  .finally(encerrar)
