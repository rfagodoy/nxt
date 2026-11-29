import { describe, it, expect, beforeAll, vi } from 'vitest'
import { UnauthorizedException, BadRequestException } from '@nestjs/common'
import * as jwt from 'jsonwebtoken'
import { AuthService } from './auth.service'
import { hashPassword } from './password'
import { hashToken } from './token.util'

beforeAll(() => {
  process.env.AUTH_JWT_SECRET =
    process.env.AUTH_JWT_SECRET || 'segredo-de-teste-com-tamanho-suficiente-0123456789'
})

const HORA = 3_600_000

function usuario(extra: Record<string, unknown> = {}) {
  return {
    id: 'u1',
    email: 'ana@empresa.com.br',
    name: 'Ana',
    role: 'user',
    organizationId: 'org_a',
    status: 'ATIVO',
    failedLoginAttempts: 0,
    lockedUntil: null,
    sessionVersion: 4,
    mustChangePassword: false,
    passwordHash: '',
    ...extra,
  }
}

function montar(
  opcoes: { refresh?: Record<string, unknown> | null; user?: Record<string, unknown> } = {},
) {
  const prisma = {
    refreshToken: {
      findUnique: vi.fn(async () => opcoes.refresh ?? null),
      update: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 1 })),
      create: vi.fn(async () => ({})),
    },
    user: {
      findFirst: vi.fn(async () => opcoes.user ?? usuario()),
      update: vi.fn(async () => ({})),
    },
    passwordResetToken: {
      findUnique: vi.fn(),
      update: vi.fn(async () => ({})),
    },
    loginEvent: { create: vi.fn(async () => ({})) },
  }
  const service = new AuthService(prisma as never, { check: () => true } as never, {} as never)
  return { prisma, service }
}

describe('refresh com teto absoluto (S-17)', () => {
  it('sessão iniciada há 13 h → recusa e revoga o refresh', async () => {
    const { prisma, service } = montar({
      refresh: {
        id: 'r1',
        userId: 'u1',
        revokedAt: null,
        expiresAt: new Date(Date.now() + HORA),
        sessionStartedAt: new Date(Date.now() - 13 * HORA),
      },
    })
    await expect(service.refresh('tok')).rejects.toBeInstanceOf(UnauthorizedException)
    expect(prisma.refreshToken.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'r1' } }),
    )
    expect(prisma.refreshToken.create).not.toHaveBeenCalled()
  })

  it('sessão de 1 h → novo par, com o MESMO início de sessão e a versão atual no token', async () => {
    const inicio = new Date(Date.now() - HORA)
    const { prisma, service } = montar({
      refresh: {
        id: 'r1',
        userId: 'u1',
        revokedAt: null,
        expiresAt: new Date(Date.now() + HORA),
        sessionStartedAt: inicio,
      },
    })
    const r = await service.refresh('tok')
    expect(prisma.refreshToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashToken('tok') },
    })
    expect(prisma.refreshToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ sessionStartedAt: inicio }),
    })
    const claims = jwt.decode(r.accessToken) as Record<string, unknown>
    expect(claims.sv).toBe(4)
    expect(claims.auth_time).toBe(Math.floor(inicio.getTime() / 1000))
    expect(claims.trocar_senha).toBe(false)
  })

  it('reuso de refresh revogado → derruba todas as sessões, inclusive os access tokens', async () => {
    const { prisma, service } = montar({
      refresh: {
        id: 'r1',
        userId: 'u1',
        revokedAt: new Date(),
        expiresAt: new Date(Date.now() + HORA),
        sessionStartedAt: new Date(),
      },
    })
    await expect(service.refresh('tok')).rejects.toBeInstanceOf(UnauthorizedException)
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { sessionVersion: { increment: 1 } },
    })
  })
})

describe('troca da própria senha (S-05, S-15)', () => {
  it('limpa a marca de provisória e derruba as sessões', async () => {
    const user = usuario({
      mustChangePassword: true,
      passwordHash: await hashPassword('Provisoria#2026x'),
    })
    const { prisma, service } = montar({ user })
    await service.changePassword('u1', 'Provisoria#2026x', 'Minha-nova-frase-longa')
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: expect.objectContaining({ mustChangePassword: false }),
    })
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { sessionVersion: { increment: 1 } },
    })
    expect(prisma.refreshToken.updateMany).toHaveBeenCalled()
  })

  it('recusa repetir a senha atual (a provisória não pode virar definitiva)', async () => {
    const user = usuario({
      mustChangePassword: true,
      passwordHash: await hashPassword('Provisoria#2026x'),
    })
    const { service } = montar({ user })
    await expect(
      service.changePassword('u1', 'Provisoria#2026x', 'Provisoria#2026x'),
    ).rejects.toBeInstanceOf(BadRequestException)
  })
})
