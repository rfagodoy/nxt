import { describe, it, expect, vi } from 'vitest'
import { BadRequestException, ConflictException } from '@nestjs/common'
import { Prisma } from '@nxt/database'
import { UsersService } from './users.service'

const autor = { sub: 'admin1', name: 'Admin' }

function montar(
  opcoes: {
    alvo?: Record<string, unknown> | null
    outrosAdmins?: number
    emailEmUso?: boolean
    erroNaTransacao?: unknown
  } = {},
) {
  const alvo =
    opcoes.alvo === undefined
      ? {
          id: 'u1',
          organizationId: 'org_a',
          email: 'ana@empresa.com.br',
          name: 'Ana',
          role: 'user',
          status: 'ATIVO',
        }
      : opcoes.alvo
  const prisma: Record<string, any> = {
    user: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if ('email' in where) return opcoes.emailEmUso ? { id: 'outro' } : null
        return alvo
      }),
      count: vi.fn(async () => opcoes.outrosAdmins ?? 1),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...alvo, ...data })),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'novo',
        ...data,
      })),
    },
    refreshToken: { updateMany: vi.fn(async () => ({ count: 1 })) },
    userAuditLog: { create: vi.fn(async () => ({})) },
  }
  prisma.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => {
    if (opcoes.erroNaTransacao) throw opcoes.erroNaTransacao
    return fn(prisma)
  })
  return { prisma, service: new UsersService(prisma as never) }
}

describe('UsersService.create (S-05, S-47, L-08)', () => {
  it('nasce com senha provisória e grava a trilha', async () => {
    const { prisma, service } = montar()
    await service.create(
      'org_a',
      { name: 'Bia', email: 'Bia@Empresa.com.br', password: 'Provisoria-forte-1' },
      autor,
    )
    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: 'bia@empresa.com.br', mustChangePassword: true }),
      }),
    )
    expect(prisma.userAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ evento: 'CRIADO', autorId: 'admin1' }),
    })
  })

  it('recusa e-mail já usado em QUALQUER organização, com a mesma mensagem', async () => {
    const { prisma, service } = montar({ emailEmUso: true })
    await expect(
      service.create(
        'org_a',
        { name: 'Bia', email: 'bia@empresa.com.br', password: 'Provisoria-forte-1' },
        autor,
      ),
    ).rejects.toThrow(new ConflictException('Já existe um usuário com esse e-mail'))
    // a busca não filtra pela organização: e-mail é único no sistema inteiro
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { email: 'bia@empresa.com.br' },
      select: { id: true },
    })
    expect(prisma.user.create).not.toHaveBeenCalled()
  })
})

describe('UsersService.update (S-16, S-24, L-08)', () => {
  it('troca de papel: transação serializável, derruba as sessões e grava a trilha', async () => {
    const { prisma, service } = montar()
    await service.update('org_a', 'u1', { role: 'admin' }, autor)
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    })
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: 'admin', sessionVersion: { increment: 1 } }),
      }),
    )
    expect(prisma.refreshToken.updateMany).toHaveBeenCalled()
    expect(prisma.userAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        evento: 'PAPEL_ALTERADO',
        userId: 'u1',
        organizationId: 'org_a',
        autor: 'Admin',
      }),
    })
  })

  it('só o nome: não derruba sessão', async () => {
    const { prisma, service } = montar()
    await service.update('org_a', 'u1', { name: 'Ana Lima' }, autor)
    const data = prisma.user.update.mock.calls[0][0].data
    expect(data.sessionVersion).toBeUndefined()
    expect(prisma.refreshToken.updateMany).not.toHaveBeenCalled()
  })

  it('último admin ativo: recusa dentro da transação, sem gravar', async () => {
    const { prisma, service } = montar({
      alvo: {
        id: 'u1',
        organizationId: 'org_a',
        email: 'a@b.com.br',
        name: 'Ana',
        role: 'admin',
        status: 'ATIVO',
      },
      outrosAdmins: 0,
    })
    await expect(
      service.update('org_a', 'u1', { status: 'INATIVO' }, autor),
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(prisma.user.update).not.toHaveBeenCalled()
    expect(prisma.userAuditLog.create).not.toHaveBeenCalled()
  })

  it('conflito de serialização (duas alterações ao mesmo tempo) → 409 com mensagem clara', async () => {
    const erro = new Prisma.PrismaClientKnownRequestError('conflito', {
      code: 'P2034',
      clientVersion: 'x',
    })
    const { service } = montar({ erroNaTransacao: erro })
    await expect(service.update('org_a', 'u1', { role: 'admin' }, autor)).rejects.toBeInstanceOf(
      ConflictException,
    )
  })
})

describe('UsersService.changePassword pelo admin (S-05, S-15)', () => {
  it('senha redefinida nasce provisória, derruba as sessões e grava a trilha sem a senha', async () => {
    const { prisma, service } = montar()
    await service.changePassword('org_a', 'u1', 'Provisoria-forte-2', autor)
    const data = prisma.user.update.mock.calls[0][0].data
    expect(data).toMatchObject({ mustChangePassword: true, sessionVersion: { increment: 1 } })
    expect(prisma.refreshToken.updateMany).toHaveBeenCalled()
    const trilha = prisma.userAuditLog.create.mock.calls[0][0].data
    expect(trilha.evento).toBe('SENHA_REDEFINIDA')
    expect(JSON.stringify(trilha)).not.toContain('Provisoria-forte-2')
  })
})

describe('UsersService.redefinirSegundoFator (S-08, L-08)', () => {
  const comSegundoFator = {
    id: 'u1',
    organizationId: 'org_a',
    email: 'ana@empresa.com.br',
    name: 'Ana',
    role: 'admin',
    status: 'ATIVO',
    segundoFatorSegredo: 'v1:cifrado',
    segundoFatorAtivadoEm: new Date(),
    segundoFatorPendente: null,
  }

  function comTabelas(alvo: Record<string, unknown>) {
    const m = montar({ alvo })
    m.prisma.codigoDeRecuperacao = { deleteMany: vi.fn(async () => ({ count: 10 })) }
    m.prisma.desafioDeSegundoFator = { deleteMany: vi.fn(async () => ({ count: 0 })) }
    return m
  }

  it('apaga segredo e códigos, derruba as sessões e grava a trilha sem segredo', async () => {
    const { prisma, service } = comTabelas(comSegundoFator)
    await service.redefinirSegundoFator('org_a', 'u1', autor)
    const data = prisma.user.update.mock.calls[0][0].data
    expect(data).toMatchObject({
      segundoFatorSegredo: null,
      segundoFatorPendente: null,
      segundoFatorAtivadoEm: null,
      segundoFatorUltimoPasso: null,
      sessionVersion: { increment: 1 },
    })
    expect(prisma.codigoDeRecuperacao.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } })
    expect(prisma.refreshToken.updateMany).toHaveBeenCalled()
    const trilha = prisma.userAuditLog.create.mock.calls[0][0].data
    expect(trilha).toMatchObject({ evento: 'SEGUNDO_FATOR_REDEFINIDO', autorId: 'admin1' })
    expect(JSON.stringify(trilha)).not.toContain('cifrado')
  })

  it('quem não tem segundo fator: 400, sem gravar nada', async () => {
    const { prisma, service } = comTabelas({ ...comSegundoFator, segundoFatorAtivadoEm: null })
    await expect(service.redefinirSegundoFator('org_a', 'u1', autor)).rejects.toBeInstanceOf(
      BadRequestException,
    )
    expect(prisma.user.update).not.toHaveBeenCalled()
    expect(prisma.userAuditLog.create).not.toHaveBeenCalled()
  })

  it('pessoa de outra organização não é encontrada', async () => {
    const { service } = montar({ alvo: null })
    await expect(service.redefinirSegundoFator('org_a', 'u9', autor)).rejects.toThrow(
      'Usuário não encontrado',
    )
  })
})
