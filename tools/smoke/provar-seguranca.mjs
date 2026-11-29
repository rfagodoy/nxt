/* Prova de segurança por chamada direta ao servidor (S-25c, padrão 6.4).
 *
 * Fala com a API por fora da tela, do jeito que um analista de segurança testaria, e
 * confere que cada tentativa foi RECUSADA com o código certo e que o banco NÃO mudou:
 *
 *   1. sem sessão, ou com token forjado              → 401
 *   2. usuário comum em rota de administrador        → 403
 *   3. id de outra organização                       → 404/403, sem dado da outra
 *   4. campo fora da lista branca do pedido          → 400
 *   5. senha provisória em rota comum                → 403 TROCA_DE_SENHA_OBRIGATORIA
 *   6. inativar ou trocar o papel derruba a sessão   → 401 na requisição seguinte
 *
 * Cria duas organizações de prova (marca PROVA-SEG), roda e remove tudo no fim.
 * Não aponte para base de cliente.
 *
 * Uso (API de pé):
 *   node tools/smoke/run-with-env.mjs tools/smoke/provar-seguranca.mjs
 *   NXT_API=http://127.0.0.1:3121/api node tools/smoke/run-with-env.mjs tools/smoke/provar-seguranca.mjs
 */
import { PrismaClient } from '@prisma/client'
import { randomBytes, randomUUID, scryptSync, createHmac } from 'crypto'

const API = process.env.NXT_API || 'http://127.0.0.1:3001/api'
const prisma = new PrismaClient()
const MARCA = 'PROVA-SEG'
const SENHA = 'Prova-seg-forte-2026'
const sx = randomUUID().slice(0, 8)
const ORG_P = `org_prova_p_${sx}`
const ORG_Q = `org_prova_q_${sx}`
const email = (quem) => `prova-${quem}-${sx}@nxt-prova.com.br`

let pass = 0
let fail = 0
const check = (ok, rotulo, extra = '') => {
  if (ok) {
    pass++
    console.log(`  OK    ${rotulo}`)
  } else {
    fail++
    console.log(`  FALHA ${rotulo} ${extra}`)
  }
}

// Mesmo formato de apps/api/src/auth/password.ts (scrypt$salt$hash).
const hashSenha = (plain) => {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${scryptSync(plain, salt, 64).toString('hex')}`
}

async function chamar(metodo, caminho, { token, corpo } = {}) {
  const r = await fetch(`${API}${caminho}`, {
    method: metodo,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  })
  const texto = await r.text()
  let json = null
  try {
    json = JSON.parse(texto)
  } catch {
    /* sem corpo JSON */
  }
  return { status: r.status, texto, json }
}

async function entrar(quem) {
  const r = await chamar('POST', '/auth/login', { corpo: { email: email(quem), password: SENHA } })
  if (r.status !== 200) throw new Error(`login de ${quem} falhou: ${r.status} ${r.texto}`)
  return r.json.accessToken
}

/** JWT com a assinatura de outra chave: tem o formato certo e as claims de um admin. */
function tokenForjado(sub, org) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const corpo = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, org_id: org, role: 'admin', realm_access: { roles: ['admin'] }, sv: 0, iss: 'nxt', exp: Math.floor(Date.now() / 1000) + 600 })}`
  return `${corpo}.${createHmac('sha256', 'chave-errada').update(corpo).digest('base64url')}`
}

function tokenSemAssinatura(sub, org) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub, org_id: org, role: 'admin', iss: 'nxt', exp: Math.floor(Date.now() / 1000) + 600 })}.`
}

const ids = {}

async function preparar() {
  const hash = hashSenha(SENHA)
  for (const [org, lado] of [
    [ORG_P, 'P'],
    [ORG_Q, 'Q'],
  ]) {
    await prisma.organization.create({
      data: { id: org, externalId: org, name: `${MARCA}-${lado}`, slug: org },
    })
  }
  const criar = async (quem, org, role, extra = {}) =>
    (
      await prisma.user.create({
        data: {
          organizationId: org,
          email: email(quem),
          name: `${MARCA} ${quem}`,
          role,
          passwordHash: hash,
          mustChangePassword: false,
          ...extra,
        },
      })
    ).id
  ids.adminP = await criar('admin-p', ORG_P, 'admin')
  ids.comumP = await criar('comum-p', ORG_P, 'user')
  ids.inativarP = await criar('inativar-p', ORG_P, 'user')
  ids.rebaixarP = await criar('rebaixar-p', ORG_P, 'admin')
  ids.provisoriaP = await criar('provisoria-p', ORG_P, 'user', { mustChangePassword: true })
  ids.adminQ = await criar('admin-q', ORG_Q, 'admin')
  ids.contratoP = (
    await prisma.contract.create({
      data: {
        organizationId: ORG_P,
        numero: `${MARCA}-P-1`,
        titulo: `${MARCA}-P contrato`,
        tipo: 'SERVICO',
      },
    })
  ).id
  ids.contratoQ = (
    await prisma.contract.create({
      data: {
        organizationId: ORG_Q,
        numero: `${MARCA}-Q-1`,
        titulo: `${MARCA}-Q contrato`,
        tipo: 'SERVICO',
      },
    })
  ).id
  ids.parceiroP = (
    await prisma.partner.create({
      data: { organizationId: ORG_P, categoria: 'PJ_BR', razaoSocial: `${MARCA}-P parceiro` },
    })
  ).id
  ids.parceiroQ = (
    await prisma.partner.create({
      data: { organizationId: ORG_Q, categoria: 'PJ_BR', razaoSocial: `${MARCA}-Q parceiro` },
    })
  ).id
}

async function foto() {
  return JSON.stringify({
    contratos: await prisma.contract.findMany({
      where: { organizationId: { in: [ORG_P, ORG_Q] } },
      orderBy: { id: 'asc' },
    }),
    parceiros: await prisma.partner.findMany({
      where: { organizationId: { in: [ORG_P, ORG_Q] } },
      orderBy: { id: 'asc' },
    }),
    usuarios: await prisma.user.findMany({
      where: { id: { in: [ids.adminP, ids.comumP, ids.provisoriaP, ids.adminQ] } },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        organizationId: true,
        email: true,
        name: true,
        role: true,
        status: true,
        passwordHash: true,
        mustChangePassword: true,
      },
    }),
    contagemDeUsuarios: await prisma.user.count({
      where: { organizationId: { in: [ORG_P, ORG_Q] } },
    }),
  })
}

async function limpar() {
  const orgs = { organizationId: { in: [ORG_P, ORG_Q] } }
  const passos = [
    () => prisma.contract.deleteMany({ where: orgs }),
    () => prisma.partner.deleteMany({ where: orgs }),
    /* As trilhas (user_audit_logs, login_events) ficam: são imutáveis por gatilho (L-06) e
       sobrevivem ao que descrevem. Só os cadastros de prova são apagados. */
    () => prisma.organization.deleteMany({ where: { id: { in: [ORG_P, ORG_Q] } } }),
  ]
  for (const p of passos) await p().catch((e) => console.warn('  limpeza:', String(e)))
}

async function main() {
  const saude = await fetch(`${API}/health`).catch(() => null)
  if (!saude?.ok) {
    console.error(`API fora do ar em ${API}. Suba a API (ou aponte NXT_API) e rode de novo.`)
    process.exit(2)
  }

  await preparar()
  try {
    const admin = await entrar('admin-p')
    const comum = await entrar('comum-p')
    const antes = await foto()

    console.log('\n1. Sem sessão ou com token forjado → 401')
    for (const [m, c, corpo] of [
      ['GET', '/contracts'],
      ['GET', `/contracts/${ids.contratoP}`],
      ['POST', '/partners', { razaoSocial: 'x', categoria: 'PJ_BR' }],
      ['GET', '/users'],
      ['PATCH', `/users/${ids.comumP}`, { role: 'admin' }],
      ['POST', `/contracts/${ids.contratoP}/arquivar`, {}],
    ]) {
      const r = await chamar(m, c, { corpo })
      check(r.status === 401, `${m} ${c} sem token → ${r.status}`)
    }
    for (const [nome, t] of [
      ['assinado com outra chave', tokenForjado(ids.adminP, ORG_P)],
      ['sem assinatura (alg none)', tokenSemAssinatura(ids.adminP, ORG_P)],
    ]) {
      const r = await chamar('GET', '/users', { token: t })
      check(r.status === 401, `token ${nome} → ${r.status}`)
    }

    console.log('\n2. Usuário comum em rota de administrador → 403')
    for (const [m, c, corpo] of [
      ['GET', '/users'],
      [
        'POST',
        '/users',
        { name: 'x', email: email('criado-por-comum'), password: 'Criado-por-comum-2026' },
      ],
      ['PATCH', `/users/${ids.comumP}`, { role: 'admin' }],
      ['PATCH', `/users/${ids.adminP}/password`, { password: 'Tomada-de-conta-2026' }],
      ['POST', `/contracts/${ids.contratoP}/arquivar`, {}],
      ['POST', `/partners/${ids.parceiroP}/arquivar`, {}],
      ['GET', '/notifications/email-config'],
      ['GET', '/health/diagnostico'],
      ['POST', '/import/contratos/aplicar', { linhas: [] }],
    ]) {
      const r = await chamar(m, c, { token: comum, corpo })
      check(r.status === 403, `${m} ${c} como usuário comum → ${r.status}`)
    }

    console.log('\n3. Id de outra organização → recusado, sem dado da outra')
    for (const [m, c, corpo] of [
      ['GET', `/contracts/${ids.contratoQ}`],
      ['PATCH', `/contracts/${ids.contratoQ}`, { titulo: 'invadido' }],
      ['POST', `/contracts/${ids.contratoQ}/arquivar`, {}],
      ['GET', `/partners/${ids.parceiroQ}`],
      ['PATCH', `/partners/${ids.parceiroQ}`, { razaoSocial: 'invadido' }],
      ['POST', `/partners/${ids.parceiroQ}/arquivar`, {}],
      ['PATCH', `/users/${ids.adminQ}`, { status: 'INATIVO' }],
      ['PATCH', `/users/${ids.adminQ}/password`, { password: 'Tomada-de-conta-2026' }],
    ]) {
      const r = await chamar(m, c, { token: admin, corpo })
      check(
        (r.status === 404 || r.status === 403) && !r.texto.includes(`${MARCA}-Q`),
        `${m} ${c} (outra organização) → ${r.status}`,
      )
    }

    console.log('\n4. Campo fora da lista branca → 400')
    for (const [m, c, corpo] of [
      [
        'POST',
        '/users',
        {
          name: 'x',
          email: email('extra'),
          password: 'Campo-extra-forte-2026',
          organizationId: ORG_Q,
        },
      ],
      [
        'POST',
        '/users',
        {
          name: 'x',
          email: email('extra2'),
          password: 'Campo-extra-forte-2026',
          mustChangePassword: false,
        },
      ],
      ['PATCH', `/users/${ids.comumP}`, { passwordHash: 'scrypt$00$00' }],
      ['PATCH', `/users/${ids.comumP}`, { sessionVersion: 0 }],
      ['PATCH', `/users/${ids.comumP}`, { role: 'superadmin' }],
      ['PATCH', `/partners/${ids.parceiroP}`, { organizationId: ORG_Q }],
      ['PATCH', `/contracts/${ids.contratoP}`, { organizationId: ORG_Q }],
    ]) {
      const r = await chamar(m, c, { token: admin, corpo })
      check(
        r.status === 400,
        `${m} ${c} ${Object.keys(corpo)
          .filter((k) => !['name', 'email', 'password'].includes(k))
          .join(',')} → ${r.status}`,
      )
    }

    console.log('\n5. Senha provisória → 403 TROCA_DE_SENHA_OBRIGATORIA')
    const provisoria = await entrar('provisoria-p')
    let r = await chamar('GET', '/contracts', { token: provisoria })
    check(
      r.status === 403 && r.json?.codigo === 'TROCA_DE_SENHA_OBRIGATORIA',
      `GET /contracts com senha provisória → ${r.status} ${r.json?.codigo ?? ''}`,
    )
    r = await chamar('GET', '/auth/me', { token: provisoria })
    check(
      r.status === 200 && r.json?.trocarSenha === true,
      `GET /auth/me com senha provisória → ${r.status} (trocarSenha=${r.json?.trocarSenha})`,
    )

    // o banco não mudou com nenhuma das recusas acima
    check((await foto()) === antes, 'banco intacto depois das tentativas recusadas')

    console.log('\n6. Inativar ou trocar o papel derruba a sessão na hora')
    const vitimaInativa = await entrar('inativar-p')
    check(
      (await chamar('GET', '/contracts', { token: vitimaInativa })).status === 200,
      'usuário ativo lê contratos (controle)',
    )
    r = await chamar('PATCH', `/users/${ids.inativarP}`, {
      token: admin,
      corpo: { status: 'INATIVO' },
    })
    check(r.status === 200, `admin inativa o usuário → ${r.status}`)
    r = await chamar('GET', '/contracts', { token: vitimaInativa })
    check(r.status === 401, `token do inativado na requisição seguinte → ${r.status}`)

    const rebaixado = await entrar('rebaixar-p')
    check(
      (await chamar('GET', '/users', { token: rebaixado })).status === 200,
      'admin lê usuários (controle)',
    )
    r = await chamar('PATCH', `/users/${ids.rebaixarP}`, { token: admin, corpo: { role: 'user' } })
    check(r.status === 200, `admin rebaixa o outro admin → ${r.status}`)
    r = await chamar('GET', '/users', { token: rebaixado })
    check(r.status === 401, `token do rebaixado na requisição seguinte → ${r.status}`)

    const trilha = await prisma.userAuditLog.findMany({
      where: { userId: { in: [ids.inativarP, ids.rebaixarP] } },
      select: { evento: true },
    })
    check(
      trilha.some((t) => t.evento === 'STATUS_ALTERADO') &&
        trilha.some((t) => t.evento === 'PAPEL_ALTERADO'),
      'inativação e troca de papel estão na trilha de usuários',
    )
  } finally {
    await limpar()
    await prisma.$disconnect()
  }

  console.log(`\n${pass} OK, ${fail} falha(s)`)
  process.exit(fail ? 1 : 0)
}

main().catch(async (e) => {
  console.error(e)
  await limpar().catch(() => {})
  await prisma.$disconnect()
  process.exit(1)
})
