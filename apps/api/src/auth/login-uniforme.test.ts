import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpException, UnauthorizedException } from '@nestjs/common'

vi.mock('./password', async (importOriginal) => {
  const original = await importOriginal<typeof import('./password')>()
  return { ...original, verifyPassword: vi.fn(original.verifyPassword) }
})

import { AuthService } from './auth.service'
import { hashPassword, verifyPassword } from './password'
import { MAX_FAILED_ATTEMPTS } from './jwt.constants'
import type { PrismaService } from '../prisma.service'
import type { IpThrottleService } from './ip-throttle.service'
import type { MailerService } from '../notifications/mailer.service'

const SENHA = 'Senha-Certa-123'
let HASH = ''

function montar(usuario: Record<string, unknown> | null, falhasRecentes = 0) {
  const prisma = {
    user: {
      findFirst: vi.fn(async () => usuario),
      findMany: vi.fn(async () => (usuario ? [usuario] : [])),
      update: vi.fn(async () => ({})),
    },
    loginEvent: {
      create: vi.fn(async () => ({})),
      count: vi.fn(async (_filtro: unknown) => falhasRecentes),
    },
  }
  const ipThrottle = { check: vi.fn(() => true) }
  const service = new AuthService(
    prisma as unknown as PrismaService,
    ipThrottle as unknown as IpThrottleService,
    {} as MailerService,
  )
  return { service, prisma }
}

function usuario(extra: Record<string, unknown> = {}) {
  return {
    id: 'u1',
    email: 'ana@x.com',
    name: 'Ana',
    role: 'user',
    organizationId: 'org',
    passwordHash: HASH,
    status: 'ATIVO',
    failedLoginAttempts: 0,
    lockedUntil: null,
    ...extra,
  }
}

async function erroDe(p: Promise<unknown>): Promise<HttpException> {
  try {
    await p
  } catch (e) {
    return e as HttpException
  }
  throw new Error('era para ter falhado')
}

describe('login responde igual para conta inexistente e senha errada', () => {
  beforeEach(async () => {
    HASH ||= await hashPassword(SENHA)
    vi.mocked(verifyPassword).mockClear()
  })

  it('e-mail inexistente: 401 genérico e o scrypt roda mesmo assim', async () => {
    const { service } = montar(null)
    const erro = await erroDe(service.login('nao@existe.com', 'qualquer'))
    expect(erro).toBeInstanceOf(UnauthorizedException)
    expect(erro.message).toBe('Credenciais inválidas')
    expect(verifyPassword).toHaveBeenCalledTimes(1)
  })

  it('e-mail inexistente com falhas recentes: o mesmo 423 da conta existente bloqueada', async () => {
    const inexistente = await erroDe(
      montar(null, MAX_FAILED_ATTEMPTS).service.login('nao@existe.com', 'x'),
    )
    const bloqueada = await erroDe(
      montar(usuario({ lockedUntil: new Date(Date.now() + 60_000) })).service.login(
        'ana@x.com',
        'x',
      ),
    )
    expect(inexistente.getStatus()).toBe(423)
    expect(bloqueada.getStatus()).toBe(423)
    expect(inexistente.message).toBe(bloqueada.message)
  })

  it('conta inexistente conta falha só pelas tentativas recentes do mesmo e-mail', async () => {
    const { service, prisma } = montar(null, MAX_FAILED_ATTEMPTS - 1)
    await erroDe(service.login('Nao@Existe.com ', 'x'))
    const filtro = vi.mocked(prisma.loginEvent.count).mock.calls[0][0] as unknown as {
      where: { email: string; success: boolean; createdAt: { gte: Date } }
    }
    expect(filtro.where.email).toBe('nao@existe.com')
    expect(filtro.where.success).toBe(false)
    expect(filtro.where.createdAt.gte.getTime()).toBeLessThan(Date.now())
  })

  it('conta existente bloqueada: 423 e o scrypt roda (o tempo não denuncia)', async () => {
    const { service } = montar(usuario({ lockedUntil: new Date(Date.now() + 60_000) }))
    const erro = await erroDe(service.login('ana@x.com', SENHA))
    expect(erro.getStatus()).toBe(423)
    expect(verifyPassword).toHaveBeenCalledTimes(1)
  })

  it('usuário inativo com a senha certa: 401 igual ao da senha errada', async () => {
    const inativo = await erroDe(
      montar(usuario({ status: 'INATIVO' })).service.login('ana@x.com', SENHA),
    )
    const errada = await erroDe(montar(usuario()).service.login('ana@x.com', 'errada'))
    expect(inativo).toBeInstanceOf(UnauthorizedException)
    expect(inativo.message).toBe(errada.message)
    expect(inativo.getStatus()).toBe(errada.getStatus())
  })
})
