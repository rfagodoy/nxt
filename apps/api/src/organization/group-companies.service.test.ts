import { describe, it, expect, vi } from 'vitest'
import { NotFoundException } from '@nestjs/common'
import { GroupCompaniesService } from './group-companies.service'

type Onde = { id?: string; organizationId?: string }
function prismaFalso() {
  const empresas = [
    {
      id: 'e1',
      organizationId: 'org1',
      codigo: '01',
      razaoSocial: 'Alfa',
      nomeFantasia: null,
      cnpj: null,
      status: 'ATIVO',
      _count: { orgUnits: 3 },
    },
    {
      id: 'e9',
      organizationId: 'org2',
      codigo: '09',
      razaoSocial: 'Outra',
      nomeFantasia: null,
      cnpj: null,
      status: 'ATIVO',
      _count: { orgUnits: 0 },
    },
  ]
  return {
    groupCompany: {
      findFirst: vi.fn(
        async ({ where }: { where: Onde }) =>
          empresas.find((e) => e.id === where.id && e.organizationId === where.organizationId) ??
          null,
      ),
      findMany: vi.fn(async ({ where }: { where: Onde }) =>
        empresas.filter((e) => e.organizationId === where.organizationId),
      ),
      update: vi.fn(async () => ({})),
      delete: vi.fn(async () => ({})),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
    },
  }
}

describe('GroupCompaniesService', () => {
  it('lista só as empresas da organização, com a contagem de unidades', async () => {
    const { rows } = await new GroupCompaniesService(prismaFalso() as never).findAll('org1')
    expect(rows).toEqual([
      {
        id: 'e1',
        codigo: '01',
        razaoSocial: 'Alfa',
        nomeFantasia: null,
        cnpj: null,
        status: 'ATIVO',
        unidades: 3,
      },
    ])
  })
  it('empresa de outra organização: 404 e nada é alterado', async () => {
    const prisma = prismaFalso()
    const svc = new GroupCompaniesService(prisma as never)
    await expect(svc.findOne('e9', 'org1')).rejects.toBeInstanceOf(NotFoundException)
    await expect(svc.update('e9', { razaoSocial: 'x' } as never, 'org1')).rejects.toBeInstanceOf(
      NotFoundException,
    )
    await expect(svc.remove('e9', 'org1')).rejects.toBeInstanceOf(NotFoundException)
    expect(prisma.groupCompany.update).not.toHaveBeenCalled()
    expect(prisma.groupCompany.delete).not.toHaveBeenCalled()
  })
  it('a criação grava na organização do token, mesmo que o corpo traga outra', async () => {
    const prisma = prismaFalso()
    await new GroupCompaniesService(prisma as never).create(
      { razaoSocial: 'Nova', organizationId: 'org2' } as never,
      'org1',
    )
    expect(prisma.groupCompany.create.mock.calls[0][0].data.organizationId).toBe('org1')
  })
})
