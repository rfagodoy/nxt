/* Carga simultânea simples (E-04).
 *
 * O smoke de escala mede o volume (2000 contratos), mas com UM usuário por vez. Isto
 * mede a SIMULTANEIDADE: N conexões abertas ao mesmo tempo nas leituras que todo mundo
 * faz ao abrir o sistema (listas, painel, caixa de tarefas). Usa o autocannon via npx
 * (não vira dependência do projeto) e sai 1 se o p97,5 de alguma rota passar do limite.
 *
 * Opcional, fora do CI: o número só vale na máquina e na base em que foi medido.
 *
 * ⚠️ Todas as conexões saem do mesmo IP, e a API limita 300 requisições/min por IP
 * (THROTTLE_LIMIT): sem subir a API de teste com THROTTLE_LIMIT alto, o que se mede é
 * o limitador respondendo 429, não o sistema. Ver tools/carga/README.md.
 *
 *   NXT_API=http://localhost:3001 NXT_USUARIO=admin@nxt.local NXT_SENHA=... \
 *   CONEXOES=20 DURACAO=15 LIMITE_MS=2000 node tools/carga/carga-simples.mjs
 */
import { spawnSync } from 'node:child_process'

const API = process.env.NXT_API ?? 'http://localhost:3001'
const USUARIO = process.env.NXT_USUARIO ?? 'admin@nxt.local'
const SENHA = process.env.NXT_SENHA
const CONEXOES = Number(process.env.CONEXOES ?? 20)
const DURACAO = Number(process.env.DURACAO ?? 15)
const LIMITE_MS = Number(process.env.LIMITE_MS ?? 2000)
const AUTOCANNON = 'autocannon@8.0.0'

const ROTAS = [
  ['lista de contratos', '/api/contracts?take=50'],
  ['lista de parceiros', '/api/partners?take=50'],
  ['painel', '/api/dashboard/summary'],
  ['caixa de tarefas', '/api/instances/tasks'],
]

async function entrar() {
  if (!SENHA) throw new Error('Defina NXT_SENHA (e NXT_USUARIO, se não for o admin padrão).')
  const r = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: USUARIO, password: SENHA }),
  })
  if (!r.ok) throw new Error(`login ${USUARIO}: ${r.status}`)
  return (await r.json()).accessToken
}

/* no Windows o npx só roda via shell, que quebraria o cabeçalho no espaço */
const aspas = (s) => (process.platform === 'win32' ? `"${s}"` : s)

function medir(token, caminho) {
  const r = spawnSync(
    'npx',
    [
      '--yes',
      AUTOCANNON,
      '--json',
      '-c',
      String(CONEXOES),
      '-d',
      String(DURACAO),
      '-H',
      aspas(`authorization=Bearer ${token}`),
      aspas(`${API}${caminho}`),
    ],
    { encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 },
  )
  if (r.status !== 0) throw new Error(`autocannon falhou em ${caminho}: ${r.stderr?.slice(-400)}`)
  return JSON.parse(r.stdout.slice(r.stdout.indexOf('{')))
}

async function main() {
  const token = await entrar()
  console.log(
    `\nCarga: ${CONEXOES} conexões simultâneas por ${DURACAO}s em cada rota (limite p97,5 = ${LIMITE_MS}ms)\n`,
  )
  console.log('  rota                     req/s    p50     p97,5   p99     erros  não-2xx')
  let acima = 0
  for (const [nome, caminho] of ROTAS) {
    const m = medir(token, caminho)
    const ok = m.latency.p97_5 <= LIMITE_MS && m.errors === 0 && m.non2xx === 0
    if (!ok) acima++
    const codigos = Object.entries(m.statusCodeStats ?? {})
      .filter(([c]) => !c.startsWith('2'))
      .map(([c, v]) => `${c}×${v.count}`)
      .join(' ')
    console.log(
      `  ${ok ? ' ' : '!'}${nome.padEnd(23)} ${String(Math.round(m.requests.average)).padStart(6)} ${String(m.latency.p50).padStart(6)}ms ${String(m.latency.p97_5).padStart(6)}ms ${String(m.latency.p99).padStart(6)}ms ${String(m.errors).padStart(6)} ${String(m.non2xx).padStart(8)} ${codigos}`,
    )
  }
  console.log(
    acima
      ? `\n${acima} rota(s) acima do limite ou com erro.`
      : '\nTodas as rotas dentro do limite.',
  )
  process.exit(acima ? 1 : 0)
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
