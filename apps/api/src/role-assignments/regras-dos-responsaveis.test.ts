import { describe, expect, it, vi } from 'vitest'
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common'
import { exigeAdmin } from './regras-dos-responsaveis'
import { RoleAssignmentsService } from './role-assignments.service'
import { RoleAssignmentsController } from './role-assignments.controller'
import type { PrismaService } from '../prisma.service'
import type { CurrentUserData } from '../auth/current-user.decorator'

describe('exigeAdmin', () => {
  it.each([
    ['CONTRATO', 'c1', false],
    ['PARCEIRO', 'p1', false],
    ['CONTRATO', undefined, true],
    ['PARCEIRO', undefined, true],
    ['ORG', undefined, true],
    ['EMPRESA', 'e1', true],
    ['UNIDADE', 'u1', true],
  ] as const)('%s / %s → %s', (tipo, id, esperado) => {
    expect(exigeAdmin(tipo, id)).toBe(esperado)
  })
})

const PAPEIS = JSON.stringify([
  { id: 'gestor', label: 'Gestor' },
  { id: 'fiscal', label: 'Fiscal' },
])

/** Prisma falso: a organização 'org' tem o contrato c1 e os usuários u1 e u2. */
function prismaFalso(opcoes: { catalogo?: string | null } = {}) {
  const daOrg =
    (ids: string[]) =>
    async ({ where }: { where: { id: string; organizationId: string } }) =>
      where.organizationId === 'org' && ids.includes(where.id) ? 1 : 0
  const prisma = {
    contract: { count: vi.fn(daOrg(['c1'])) },
    partner: { count: vi.fn(daOrg(['p1'])) },
    groupCompany: { count: vi.fn(daOrg(['e1'])) },
    orgUnit: { count: vi.fn(daOrg(['un1'])) },
    user: {
      count: vi.fn(
        async ({ where }: { where: { id: { in: string[] }; organizationId: string } }) =>
          where.organizationId === 'org'
            ? where.id.in.filter((id) => ['u1', 'u2'].includes(id)).length
            : 0,
      ),
      findMany: vi.fn(async () => [{ id: 'u1', name: 'Ana', email: 'ana@x' }]),
    },
    appSetting: {
      findUnique: vi.fn(async () =>
        opcoes.catalogo === null ? null : { value: opcoes.catalogo ?? PAPEIS },
      ),
    },
    roleAssignment: {
      findMany: vi.fn(async () => []),
      deleteMany: vi.fn(() => 'apagar'),
      createMany: vi.fn(() => 'criar'),
    },
    contractAuditLog: { create: vi.fn(async () => ({})) },
    partnerAuditLog: { create: vi.fn(async () => ({})) },
    $transaction: vi.fn(async () => []),
  }
  return prisma
}

function servico(prisma: ReturnType<typeof prismaFalso>) {
  return new RoleAssignmentsService(prisma as unknown as PrismaService)
}

describe('setForEntity confere o alvo antes de gravar', () => {
  it('contrato de outra organização: recusa sem gravar', async () => {
    const prisma = prismaFalso()
    await expect(
      servico(prisma).setForEntity('org', 'CONTRATO', 'c-de-fora', [
        { papelId: 'gestor', userId: 'u1' },
      ]),
    ).rejects.toBeInstanceOf(NotFoundException)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('responsável de outra organização: recusa sem gravar', async () => {
    const prisma = prismaFalso()
    await expect(
      servico(prisma).setForEntity('org', 'CONTRATO', 'c1', [
        { papelId: 'gestor', userId: 'u-de-fora' },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('papel fora do catálogo: recusa sem gravar', async () => {
    const prisma = prismaFalso()
    await expect(
      servico(prisma).setForEntity('org', 'CONTRATO', 'c1', [
        { papelId: 'inventado', userId: 'u1' },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('caso válido: grava, com o mesmo usuário repetido em dois papéis', async () => {
    const prisma = prismaFalso()
    await servico(prisma).setForEntity('org', 'CONTRATO', 'c1', [
      { papelId: 'gestor', userId: 'u1' },
      { papelId: 'fiscal', userId: 'u1' },
    ])
    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
  })

  it('lista vazia num contrato da organização: grava (limpa os responsáveis)', async () => {
    const prisma = prismaFalso()
    await servico(prisma).setForEntity('org', 'CONTRATO', 'c1', [])
    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
  })

  it('global (ORG, sem id) não procura cadastro', async () => {
    const prisma = prismaFalso()
    await servico(prisma).setForEntity('org', 'ORG', undefined, [
      { papelId: 'gestor', userId: 'u2' },
    ])
    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
  })

  it('catálogo ainda não gravado: não barra o papel (o padrão vive só na tela)', async () => {
    const prisma = prismaFalso({ catalogo: null })
    await servico(prisma).setForEntity('org', 'PARCEIRO', 'p1', [
      { papelId: 'gestor', userId: 'u1' },
    ])
    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
  })
})

describe('PUT /role-assignments', () => {
  const comum = { sub: 'u1', roles: ['user'] } as unknown as CurrentUserData
  const admin = { sub: 'a1', roles: ['admin'] } as unknown as CurrentUserData

  function controlador() {
    const svc = { setForEntity: vi.fn(async () => []) }
    return { svc, ctrl: new RoleAssignmentsController(svc as unknown as RoleAssignmentsService) }
  }

  it('usuário comum não troca os Responsáveis globais', () => {
    const { svc, ctrl } = controlador()
    expect(() => ctrl.set('org', { entityType: 'ORG', items: [] }, comum)).toThrow(
      ForbiddenException,
    )
    expect(svc.setForEntity).not.toHaveBeenCalled()
  })

  it('usuário comum não troca os Responsáveis de empresa ou unidade', () => {
    const { ctrl } = controlador()
    expect(() =>
      ctrl.set('org', { entityType: 'EMPRESA', entityId: 'e1', items: [] }, comum),
    ).toThrow(ForbiddenException)
    expect(() =>
      ctrl.set('org', { entityType: 'UNIDADE', entityId: 'un1', items: [] }, comum),
    ).toThrow(ForbiddenException)
  })

  it('usuário comum troca os Responsáveis do contrato', async () => {
    const { svc, ctrl } = controlador()
    await ctrl.set('org', { entityType: 'CONTRATO', entityId: 'c1', items: [] }, comum)
    expect(svc.setForEntity).toHaveBeenCalledTimes(1)
  })

  it('admin troca os globais', async () => {
    const { svc, ctrl } = controlador()
    await ctrl.set('org', { entityType: 'ORG', items: [] }, admin)
    expect(svc.setForEntity).toHaveBeenCalledTimes(1)
  })
})
