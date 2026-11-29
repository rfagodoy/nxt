import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ForbiddenException, HttpException, UnauthorizedException } from '@nestjs/common'
import * as jwt from 'jsonwebtoken'
import { AuthService } from '../auth.service'
import { hashPassword } from '../password'
import { MAX_FAILED_ATTEMPTS } from '../jwt.constants'
import { SegundoFatorService } from './segundo-fator.service'
import { base32Decodificar, codigoTotp, passoDoInstante } from './totp'
import type { PrismaService } from '../../prisma.service'
import type { IpThrottleService } from '../ip-throttle.service'
import type { MailerService } from '../../notifications/mailer.service'

/* Fluxo do segundo fator (S-08) com um Prisma falso em memória: cadastro, login em dois
   passos, contador de falhas, reuso de código e de desafio, recuperação e desativação.
   O caminho contra o banco de verdade é o roteiro tools/smoke/smoke-segundo-fator.mjs. */

type Linha = Record<string, unknown> & { id: string }

function bancoFalso() {
  const t = {
    users: [] as Linha[],
    codigos: [] as Linha[],
    desafios: [] as Linha[],
    refresh: [] as Linha[],
    eventos: [] as Linha[],
  }
  let seq = 0
  const novoId = () => `id${++seq}`
  const casa = (linha: Linha, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([k, v]) => {
      if (k === 'OR') return (v as Record<string, unknown>[]).some((w) => casa(linha, w))
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        const op = v as { lt?: number; in?: unknown[]; gte?: Date }
        if ('lt' in op) return typeof linha[k] === 'number' && (linha[k] as number) < op.lt!
        if ('in' in op) return op.in!.includes(linha[k])
        if ('gte' in op) return (linha[k] as Date) >= op.gte!
      }
      return (linha[k] ?? null) === v
    })
  const aplicar = (linha: Linha, data: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && 'increment' in (v as object)) {
        linha[k] = ((linha[k] as number) ?? 0) + (v as { increment: number }).increment
      } else linha[k] = v
    }
  }
  const tabela = (lista: Linha[]) => ({
    findFirst: async ({ where }: { where: Record<string, unknown> }) =>
      lista.find((l) => casa(l, where)) ?? null,
    findUnique: async ({ where }: { where: Record<string, unknown> }) =>
      lista.find((l) => casa(l, where)) ?? null,
    findMany: async ({ where }: { where: Record<string, unknown> }) =>
      lista.filter((l) => casa(l, where)),
    count: async ({ where }: { where: Record<string, unknown> }) =>
      lista.filter((l) => casa(l, where)).length,
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const l = { id: novoId(), createdAt: new Date(), ...data } as Linha
      lista.push(l)
      return l
    },
    createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
      for (const d of data) lista.push({ id: novoId(), usadoEm: null, ...d } as Linha)
      return { count: data.length }
    },
    update: async ({ where, data }: { where: Record<string, unknown>; data: Linha }) => {
      const l = lista.find((x) => casa(x, where))!
      aplicar(l, data)
      return l
    },
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Linha }) => {
      const achados = lista.filter((l) => casa(l, where))
      achados.forEach((l) => aplicar(l, data))
      return { count: achados.length }
    },
    deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
      const antes = lista.length
      for (let i = lista.length - 1; i >= 0; i--) if (casa(lista[i], where)) lista.splice(i, 1)
      return { count: antes - lista.length }
    },
  })
  const prisma = {
    user: tabela(t.users),
    codigoDeRecuperacao: tabela(t.codigos),
    desafioDeSegundoFator: tabela(t.desafios),
    refreshToken: tabela(t.refresh),
    loginEvent: tabela(t.eventos),
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
  }
  return { prisma: prisma as unknown as PrismaService, t }
}

const SENHA = 'Senha-Certa-2026'
const ENV = {
  jwt: process.env.AUTH_JWT_SECRET,
  mail: process.env.MAIL_ENCRYPTION_KEY,
  mfa: process.env.AUTH_MFA_ADMIN_OBRIGATORIO,
}
let HASH = ''

beforeAll(async () => {
  process.env.AUTH_JWT_SECRET = 'segredo-de-teste-do-jwt-com-tamanho-suficiente'
  process.env.MAIL_ENCRYPTION_KEY = 'chave-de-teste-do-secret-box-com-tamanho'
  HASH = await hashPassword(SENHA)
})
afterAll(() => {
  process.env.AUTH_JWT_SECRET = ENV.jwt
  process.env.MAIL_ENCRYPTION_KEY = ENV.mail
  process.env.AUTH_MFA_ADMIN_OBRIGATORIO = ENV.mfa
})

function montar(papel = 'user') {
  const { prisma, t } = bancoFalso()
  t.users.push({
    id: 'u1',
    email: 'ana@x.com',
    name: 'Ana',
    role: papel,
    organizationId: 'org',
    passwordHash: HASH,
    status: 'ATIVO',
    failedLoginAttempts: 0,
    lockedUntil: null,
    sessionVersion: 0,
    mustChangePassword: false,
    segundoFatorSegredo: null,
    segundoFatorPendente: null,
    segundoFatorAtivadoEm: null,
    segundoFatorUltimoPasso: null,
  })
  t.refresh.push({ id: 'r0', userId: 'u1', revokedAt: null })
  const auth = new AuthService(
    prisma,
    { check: () => true } as unknown as IpThrottleService,
    {} as MailerService,
  )
  const mfa = new SegundoFatorService(prisma)
  return { auth, mfa, t, user: t.users[0] }
}

const codigoDe = (segredo: string, instante: Date) =>
  codigoTotp(base32Decodificar(segredo), passoDoInstante(instante))

/** Ativa o segundo fator 2 minutos atrás, para o login "agora" usar outro passo. */
async function ativar(mfa: SegundoFatorService) {
  const antes = new Date(Date.now() - 120_000)
  const { segredo } = await mfa.iniciarCadastro('u1')
  const { codigosDeRecuperacao } = await mfa.confirmar('u1', codigoDe(segredo, antes), antes)
  return { segredo, codigosDeRecuperacao }
}

async function erroDe(p: Promise<unknown>): Promise<HttpException> {
  try {
    await p
  } catch (e) {
    return e as HttpException
  }
  throw new Error('era para ter falhado')
}

describe('cadastro do segundo fator', () => {
  beforeEach(() => {
    delete process.env.AUTH_MFA_ADMIN_OBRIGATORIO
  })

  it('o cadastro guarda o segredo cifrado e pendente; devolve URI e QR', async () => {
    const { mfa, user } = montar()
    const r = await mfa.iniciarCadastro('u1')
    expect(r.uri).toContain(`secret=${r.segredo}`)
    expect(r.qrSvg.startsWith('<svg')).toBe(true)
    expect(user.segundoFatorPendente).toMatch(/^v1:/)
    expect(String(user.segundoFatorPendente)).not.toContain(r.segredo)
    expect(user.segundoFatorAtivadoEm).toBeNull()
  })

  it('código errado não ativa', async () => {
    const { mfa, user } = montar()
    await mfa.iniciarCadastro('u1')
    expect((await erroDe(mfa.confirmar('u1', '000000'))).getStatus()).toBe(400)
    expect(user.segundoFatorAtivadoEm).toBeNull()
  })

  it('código certo ativa, gera 10 códigos guardados só como hash e encerra as sessões', async () => {
    const { mfa, user, t } = montar()
    const { codigosDeRecuperacao } = await ativar(mfa)
    expect(user.segundoFatorAtivadoEm).toBeInstanceOf(Date)
    expect(user.segundoFatorPendente).toBeNull()
    expect(user.segundoFatorSegredo).toMatch(/^v1:/)
    expect(codigosDeRecuperacao).toHaveLength(10)
    expect(t.codigos).toHaveLength(10)
    for (const c of t.codigos) expect(String(c.codigoHash)).toMatch(/^scrypt\$/)
    expect(user.sessionVersion).toBe(1)
    expect(t.refresh[0].revokedAt).toBeInstanceOf(Date)
    expect((await mfa.estado('u1')).codigosRestantes).toBe(10)
  })
})

describe('login em dois passos', () => {
  beforeEach(() => {
    delete process.env.AUTH_MFA_ADMIN_OBRIGATORIO
  })

  it('sem segundo fator, o login emite os tokens como antes', async () => {
    const { auth } = montar()
    const r = await auth.login('ana@x.com', SENHA)
    expect(r).toHaveProperty('accessToken')
  })

  it('senha certa + segundo fator: sem tokens, só o desafio (guardado como hash)', async () => {
    const { auth, mfa, t, user } = montar()
    await ativar(mfa)
    user.failedLoginAttempts = 2
    const r = await auth.login('ana@x.com', SENHA)
    expect(r).not.toHaveProperty('accessToken')
    expect(r).toMatchObject({ segundoFator: true, expiraEmMinutos: 5 })
    const desafio = (r as { desafio: string }).desafio
    expect(t.desafios).toHaveLength(1)
    expect(t.desafios[0].tokenHash).not.toBe(desafio)
    // a etapa 1 não zera o contador: senão a senha "compraria" tentativas sem fim
    expect(user.failedLoginAttempts).toBe(2)
    expect(t.eventos.at(-1)).toMatchObject({ success: false, reason: 'mfa_desafio' })
  })

  it('etapa 2: código certo emite os tokens; o mesmo desafio não vale de novo', async () => {
    const { auth, mfa, t } = montar()
    const { segredo } = await ativar(mfa)
    const { desafio } = (await auth.login('ana@x.com', SENHA)) as { desafio: string }
    const r = await auth.loginSegundoFator(desafio, codigoDe(segredo, new Date()))
    expect(r).toHaveProperty('accessToken')
    expect(t.eventos.at(-1)).toMatchObject({ success: true, reason: 'mfa_ok' })
    const outra = new Date(Date.now() + 30_000)
    expect(await erroDe(auth.loginSegundoFator(desafio, codigoDe(segredo, outra)))).toBeInstanceOf(
      UnauthorizedException,
    )
  })

  it('o mesmo código (mesmo passo) não vale duas vezes', async () => {
    const { auth, mfa } = montar()
    const { segredo } = await ativar(mfa)
    const codigo = codigoDe(segredo, new Date())
    const d1 = ((await auth.login('ana@x.com', SENHA)) as { desafio: string }).desafio
    await auth.loginSegundoFator(d1, codigo)
    const d2 = ((await auth.login('ana@x.com', SENHA)) as { desafio: string }).desafio
    const erro = await erroDe(auth.loginSegundoFator(d2, codigo))
    expect(erro).toBeInstanceOf(UnauthorizedException)
    expect(erro.message).toBe('Credenciais inválidas')
  })

  it('código errado conta como falha de login e bloqueia como a senha', async () => {
    const { auth, mfa, user, t } = montar()
    const { segredo } = await ativar(mfa)
    const { desafio } = (await auth.login('ana@x.com', SENHA)) as { desafio: string }
    for (let i = 1; i < MAX_FAILED_ATTEMPTS; i++) {
      const e = await erroDe(auth.loginSegundoFator(desafio, '000000'))
      expect(e.message).toBe('Credenciais inválidas')
      expect(user.failedLoginAttempts).toBe(i)
    }
    await erroDe(auth.loginSegundoFator(desafio, '000000'))
    expect(user.lockedUntil).toBeInstanceOf(Date)
    expect(t.eventos.filter((e) => e.reason === 'mfa_falha')).toHaveLength(MAX_FAILED_ATTEMPTS)
    // bloqueada, nem o código certo entra
    const e = await erroDe(auth.loginSegundoFator(desafio, codigoDe(segredo, new Date())))
    expect(e.getStatus()).toBe(423)
  })

  it('desafio vencido ou inventado responde igual a código errado', async () => {
    const { auth, mfa, t } = montar()
    const { segredo } = await ativar(mfa)
    const { desafio } = (await auth.login('ana@x.com', SENHA)) as { desafio: string }
    t.desafios[0].expiresAt = new Date(Date.now() - 1000)
    const vencido = await erroDe(auth.loginSegundoFator(desafio, codigoDe(segredo, new Date())))
    const inventado = await erroDe(auth.loginSegundoFator('x'.repeat(64), '123456'))
    for (const e of [vencido, inventado]) {
      expect(e).toBeInstanceOf(UnauthorizedException)
      expect(e.message).toBe('Credenciais inválidas')
    }
  })

  it('novo login invalida o desafio anterior', async () => {
    const { auth, mfa } = montar()
    const { segredo } = await ativar(mfa)
    const d1 = ((await auth.login('ana@x.com', SENHA)) as { desafio: string }).desafio
    await auth.login('ana@x.com', SENHA)
    expect(await erroDe(auth.loginSegundoFator(d1, codigoDe(segredo, new Date())))).toBeInstanceOf(
      UnauthorizedException,
    )
  })

  it('código de recuperação entra uma vez só e diz quantos sobraram', async () => {
    const { auth, mfa, t } = montar()
    const { codigosDeRecuperacao } = await ativar(mfa)
    const usar = codigosDeRecuperacao[3].toUpperCase().replace('-', '')
    const d1 = ((await auth.login('ana@x.com', SENHA)) as { desafio: string }).desafio
    const r = await auth.loginSegundoFator(d1, usar)
    expect(r).toMatchObject({ codigosRestantes: 9 })
    expect(t.eventos.at(-1)).toMatchObject({ success: true, reason: 'mfa_recuperacao' })
    const d2 = ((await auth.login('ana@x.com', SENHA)) as { desafio: string }).desafio
    expect(await erroDe(auth.loginSegundoFator(d2, usar))).toBeInstanceOf(UnauthorizedException)
  })
})

describe('obrigatório para admin e desativação', () => {
  beforeEach(() => {
    delete process.env.AUTH_MFA_ADMIN_OBRIGATORIO
  })

  const claims = (token: string) => jwt.decode(token) as Record<string, unknown>

  it('admin sem segundo fator recebe a marca no token; com a obrigação desligada, não', async () => {
    const { auth } = montar('admin')
    const r = (await auth.login('ana@x.com', SENHA)) as { accessToken: string }
    expect(claims(r.accessToken).segundo_fator_pendente).toBe(true)
    process.env.AUTH_MFA_ADMIN_OBRIGATORIO = 'false'
    const r2 = (await auth.login('ana@x.com', SENHA)) as { accessToken: string }
    expect(claims(r2.accessToken).segundo_fator_pendente).toBe(false)
  })

  it('admin não desativa o próprio segundo fator com a obrigação ligada', async () => {
    const { mfa } = montar('admin')
    const { segredo } = await ativar(mfa)
    const e = await erroDe(mfa.desativar('u1', SENHA, codigoDe(segredo, new Date())))
    expect(e).toBeInstanceOf(ForbiddenException)
  })

  it('usuário desativa só com a senha E um código válido', async () => {
    const { mfa, user, t } = montar()
    const { segredo } = await ativar(mfa)
    const agora = new Date()
    expect(
      (await erroDe(mfa.desativar('u1', 'errada', codigoDe(segredo, agora)))).getStatus(),
    ).toBe(400)
    expect((await erroDe(mfa.desativar('u1', SENHA, '000000'))).getStatus()).toBe(400)
    await mfa.desativar('u1', SENHA, codigoDe(segredo, agora))
    expect(user.segundoFatorAtivadoEm).toBeNull()
    expect(user.segundoFatorSegredo).toBeNull()
    expect(t.codigos).toHaveLength(0)
  })
})
