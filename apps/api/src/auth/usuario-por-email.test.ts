import { describe, it, expect, vi } from 'vitest'
import { UnauthorizedException } from '@nestjs/common'
import { AuthService } from './auth.service'

function montar(usuarios: Array<Record<string, unknown>>) {
  const prisma = {
    user: {
      findMany: vi.fn(async () => usuarios),
      findFirst: vi.fn(async () => usuarios[0] ?? null),
      update: vi.fn(async () => ({})),
    },
    loginEvent: { create: vi.fn(async () => ({})), count: vi.fn(async () => 0) },
    refreshToken: { create: vi.fn(async () => ({})) },
  }
  return {
    prisma,
    service: new AuthService(prisma as never, { check: () => true } as never, {} as never),
  }
}

const u = (id: string, org: string) => ({
  id,
  organizationId: org,
  email: 'ana@empresa.com.br',
  name: 'Ana',
  role: 'user',
  status: 'ATIVO',
  passwordHash: 'scrypt$00$00',
  failedLoginAttempts: 0,
  lockedUntil: null,
  sessionVersion: 0,
  mustChangePassword: false,
})

describe('e-mail em mais de uma organização (S-47)', () => {
  it('um só cadastro → devolve o usuário', async () => {
    const { service } = montar([u('u1', 'org_a')])
    expect((await service.usuarioPorEmail('ana@empresa.com.br'))?.id).toBe('u1')
  })

  it('o mesmo e-mail em duas organizações → ninguém (não escolhe por sorte)', async () => {
    const { service } = montar([u('u1', 'org_a'), u('u2', 'org_b')])
    expect(await service.usuarioPorEmail('ana@empresa.com.br')).toBeNull()
  })

  it('o login responde a mesma recusa genérica de e-mail inexistente', async () => {
    const { service } = montar([u('u1', 'org_a'), u('u2', 'org_b')])
    await expect(service.login('ana@empresa.com.br', 'qualquer')).rejects.toBeInstanceOf(
      UnauthorizedException,
    )
  })
})
