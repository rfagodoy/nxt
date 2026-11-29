/* Roteiro do segundo fator (S-08), direto na API e contra o banco de verdade.
 *
 * Precisa de uma API com a obrigação LIGADA (AUTH_MFA_ADMIN_OBRIGATORIO ausente ou
 * true). No CI ela sobe numa porta própria, porque os outros roteiros usam o admin do
 * seed sem segundo fator e rodam com a obrigação desligada.
 *
 * Cria um administrador de prova (e-mail com marca e horário), percorre o fluxo e o
 * apaga no fim, pelo id. O que precisa ser verdade:
 *  1. admin sem segundo fator entra, mas só cadastra: o resto responde 403 com o código;
 *  2. o cadastro só ativa com um código certo e mostra 10 códigos de recuperação;
 *  3. senha certa não abre sessão: devolve um desafio, trocado pelos tokens com o código;
 *  4. código errado é recusado e conta como falha de login;
 *  5. o mesmo código não vale duas vezes; o desafio também não, nem vencido;
 *  6. código de recuperação vale uma vez;
 *  7. o admin redefine o segundo fator (trilha, sessões derrubadas) e a pessoa volta ao 1;
 *  8. nenhum segredo, código ou desafio na trilha ou no registro de login.
 *
 * Uso: SMOKE_API=http://localhost:3002 node tools/smoke/run-with-env.mjs tools/smoke/smoke-segundo-fator.mjs
 */
import { PrismaClient } from '@prisma/client'
import { createHash, createHmac, randomBytes, scryptSync } from 'node:crypto'

const API = `${process.env.SMOKE_API ?? 'http://localhost:3001'}/api`
const prisma = new PrismaClient()

const EMAIL = `smoke-mfa-${Date.now().toString(36)}@nxt-smoke.com.br`
const SENHA = `Smoke-${randomBytes(9).toString('base64url')}-2026`

let pass = 0,
  fail = 0
const check = (ok, label, extra = '') => {
  if (ok) {
    pass++
    console.log(`  OK   ${label}`)
  } else {
    fail++
    console.log(`  FALHA ${label} ${extra}`)
  }
}

async function chamar(metodo, rota, { body, token } = {}) {
  const r = await fetch(`${API}${rota}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: r.status, body: await r.json().catch(() => null) }
}
const post = (rota, body, token) => chamar('POST', rota, { body, token })
const get = (rota, token) => chamar('GET', rota, { token })

// Mesmo formato de apps/api/src/auth/password.ts (scrypt$salt$hash).
const hashSenha = (plain) => {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${scryptSync(plain, salt, 64).toString('hex')}`
}

// TOTP da RFC 6238 (o mesmo de apps/api/src/auth/segundo-fator/totp.ts), para gerar o código.
const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function base32(texto) {
  const bytes = []
  let bits = 0,
    valor = 0
  for (const c of texto.replace(/=/g, '').toUpperCase()) {
    valor = ((valor << 5) | ALFABETO.indexOf(c)) & 0xffff
    bits += 5
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}
const passoAgora = () => Math.floor(Date.now() / 30_000)
function totp(segredo, passo = passoAgora()) {
  const contador = Buffer.alloc(8)
  contador.writeBigUInt64BE(BigInt(passo))
  const h = createHmac('sha1', base32(segredo)).update(contador).digest()
  const o = h[h.length - 1] & 0x0f
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]
  return String(n % 1_000_000).padStart(6, '0')
}

const entrar = () => post('/auth/login', { email: EMAIL, password: SENHA })
const etapa2 = (desafio, codigo) => post('/auth/login/segundo-fator', { desafio, codigo })
const usuario = () => prisma.user.findFirst({ where: { email: EMAIL } })

async function main() {
  const org = await prisma.organization.findFirst()
  if (!org) throw new Error('nenhuma organização no banco')
  const criado = await prisma.user.create({
    data: {
      organizationId: org.id,
      email: EMAIL,
      name: 'Smoke Segundo Fator',
      role: 'admin',
      status: 'ATIVO',
      passwordHash: hashSenha(SENHA),
    },
  })
  const segredosVistos = []
  try {
    console.log('\n1) Admin sem segundo fator entra, mas só cadastra')
    const l0 = await entrar()
    check(l0.status === 200 && !!l0.body?.accessToken, 'login só com a senha emite sessão')
    const t0 = l0.body?.accessToken
    const bloqueado = await get('/contracts?take=1', t0)
    check(
      bloqueado.status === 403 && bloqueado.body?.codigo === 'SEGUNDO_FATOR_OBRIGATORIO',
      'o resto responde 403 SEGUNDO_FATOR_OBRIGATORIO',
      `${bloqueado.status} ${JSON.stringify(bloqueado.body)} — a API está com AUTH_MFA_ADMIN_OBRIGATORIO=false?`,
    )
    const me = await get('/auth/me', t0)
    check(me.status === 200 && me.body?.segundoFatorPendente === true, '/auth/me continua e avisa')
    const estado = await get('/auth/segundo-fator', t0)
    check(
      estado.status === 200 && estado.body?.ativo === false && estado.body?.obrigatorio === true,
      'estado: inativo e obrigatório',
    )

    console.log('\n2) Cadastro só ativa com código certo')
    const cad = await post('/auth/segundo-fator/cadastro', {}, t0)
    const segredo = cad.body?.segredo
    segredosVistos.push(segredo)
    check(
      cad.status === 200 && /^[A-Z2-7]{32}$/.test(segredo ?? ''),
      'segredo de 20 bytes em base32',
    )
    check(
      cad.body?.uri?.startsWith('otpauth://totp/Nxt:') && cad.body?.uri?.includes('issuer=Nxt'),
      'URI otpauth com emissor Nxt',
    )
    check(cad.body?.qrSvg?.startsWith('<svg'), 'QR em SVG')
    const pendente = await usuario()
    check(
      !!pendente.segundoFatorPendente &&
        !pendente.segundoFatorPendente.includes(segredo) &&
        !pendente.segundoFatorAtivadoEm,
      'no banco: pendente, cifrado, ainda não ativo',
    )
    const errado = await post('/auth/segundo-fator/confirmar', { codigo: '000000' }, t0)
    check(errado.status === 400, 'código errado não ativa', String(errado.status))
    // o código do passo ANTERIOR (tolerância de um passo): o login logo depois usa o atual
    const p = passoAgora()
    const conf = await post('/auth/segundo-fator/confirmar', { codigo: totp(segredo, p - 1) }, t0)
    const recuperacao = conf.body?.codigosDeRecuperacao ?? []
    segredosVistos.push(...recuperacao)
    check(conf.status === 200 && recuperacao.length === 10, '10 códigos de recuperação')
    const ativo = await usuario()
    check(!!ativo.segundoFatorAtivadoEm && !ativo.segundoFatorPendente, 'ativo no banco')
    const hashes = await prisma.codigoDeRecuperacao.findMany({ where: { userId: criado.id } })
    check(
      hashes.length === 10 && hashes.every((h) => h.codigoHash.startsWith('scrypt$')),
      'códigos guardados só como hash scrypt',
    )
    check((await get('/auth/me', t0)).status === 401, 'a ativação encerrou a sessão anterior')

    console.log('\n3) Login em dois passos')
    const l1 = await entrar()
    check(
      l1.status === 200 && l1.body?.segundoFator === true && !l1.body?.accessToken,
      'senha certa: sem tokens, só o desafio',
    )
    const d1 = l1.body?.desafio
    segredosVistos.push(d1)

    console.log('\n4) Código errado conta como falha')
    const e1 = await etapa2(d1, '000000')
    check(e1.status === 401, 'código errado → 401', String(e1.status))
    check((await usuario()).failedLoginAttempts === 1, 'falha contada na conta')
    const ok1 = await etapa2(d1, totp(segredo, p))
    check(ok1.status === 200 && !!ok1.body?.accessToken, 'código certo → tokens')
    check((await usuario()).failedLoginAttempts === 0, 'sucesso zera o contador')
    check((await get('/contracts?take=1', ok1.body?.accessToken)).status === 200, 'sessão lê dados')

    console.log('\n5) Reuso do código e do desafio')
    const reusoDesafio = await etapa2(d1, totp(segredo, p + 1))
    check(reusoDesafio.status === 401, 'desafio já usado → 401', String(reusoDesafio.status))
    const d2 = (await entrar()).body?.desafio
    const reusoCodigo = await etapa2(d2, totp(segredo, p))
    check(reusoCodigo.status === 401, 'o mesmo código de novo → 401', String(reusoCodigo.status))
    const d3 = (await entrar()).body?.desafio
    await prisma.desafioDeSegundoFator.updateMany({
      where: { tokenHash: createHash('sha256').update(d3).digest('hex') },
      data: { expiresAt: new Date(Date.now() - 1000) },
    })
    const vencido = await etapa2(d3, totp(segredo, p + 1))
    check(vencido.status === 401, 'desafio vencido → 401', String(vencido.status))

    console.log('\n6) Código de recuperação vale uma vez')
    const d4 = (await entrar()).body?.desafio
    const rec = await etapa2(d4, recuperacao[0].toUpperCase())
    check(rec.status === 200 && rec.body?.codigosRestantes === 9, 'entra e sobram 9')
    const d5 = (await entrar()).body?.desafio
    check((await etapa2(d5, recuperacao[0])).status === 401, 'o mesmo código de recuperação → 401')
    const tokenAdmin = rec.body?.accessToken

    console.log('\n7) Admin redefine o segundo fator')
    const red = await post(`/users/${criado.id}/segundo-fator/redefinir`, {}, tokenAdmin)
    check(red.status === 200, 'redefinição aceita', `${red.status} ${JSON.stringify(red.body)}`)
    check((await get('/auth/me', tokenAdmin)).status === 401, 'sessões derrubadas na hora')
    const trilha = await prisma.userAuditLog.findMany({ where: { userId: criado.id } })
    check(
      trilha.some((t) => t.evento === 'SEGUNDO_FATOR_REDEFINIDO' && t.autorId === criado.id),
      'trilha SEGUNDO_FATOR_REDEFINIDO em user_audit_logs',
    )
    const depois = await usuario()
    check(!depois.segundoFatorAtivadoEm && !depois.segundoFatorSegredo, 'segredo apagado no banco')
    const l6 = await entrar()
    check(!!l6.body?.accessToken, 'próximo login só com a senha')
    const deNovo = await get('/contracts?take=1', l6.body?.accessToken)
    check(
      deNovo.status === 403 && deNovo.body?.codigo === 'SEGUNDO_FATOR_OBRIGATORIO',
      'e, sendo admin, volta a ser obrigado a cadastrar',
    )

    console.log('\n8) Nada de segredo na trilha nem no registro de login')
    const eventos = await prisma.loginEvent.findMany({ where: { userId: criado.id } })
    const motivos = new Set(eventos.map((e) => e.reason))
    for (const m of [
      'mfa_desafio',
      'mfa_ok',
      'mfa_falha',
      'mfa_recuperacao',
      'mfa_desafio_invalido',
    ])
      check(motivos.has(m), `login_events registra ${m}`)
    const texto = JSON.stringify([eventos, trilha])
    check(
      segredosVistos.filter(Boolean).every((s) => !texto.includes(s)),
      'nenhum segredo, código ou desafio gravado',
    )
  } finally {
    // apaga só o que criou, pelo id (códigos e desafios vão junto, em cascata)
    await prisma.user.delete({ where: { id: criado.id } }).catch((e) => {
      console.error(`não consegui apagar o usuário de prova ${criado.id}: ${e.message}`)
    })
  }
  console.log(`\n${pass} ok · ${fail} falha(s)`)
  if (fail > 0) process.exitCode = 1
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
