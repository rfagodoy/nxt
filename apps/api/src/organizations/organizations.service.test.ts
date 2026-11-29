import { describe, it, expect, vi } from 'vitest'
import { NotFoundException } from '@nestjs/common'
import { OrganizationsService } from './organizations.service'

const ORGS = [
  { id: 'org1', slug: 'nxt', name: 'Nxt' },
  { id: 'org2', slug: 'outra', name: 'Outra' },
]
const prismaFalso = () => ({
  organization: {
    findFirst: vi.fn(
      async ({ where }: { where: { slug: string; id: string } }) =>
        ORGS.find((o) => o.slug === where.slug && o.id === where.id) ?? null,
    ),
  },
})

describe('OrganizationsService.findBySlug (IDOR entre organizações)', () => {
  it('devolve a própria organização', async () => {
    await expect(
      new OrganizationsService(prismaFalso() as never).findBySlug('nxt', 'org1'),
    ).resolves.toMatchObject({ id: 'org1' })
  })
  it('slug de outra organização: 404, e a consulta usa o id do token', async () => {
    const prisma = prismaFalso()
    await expect(
      new OrganizationsService(prisma as never).findBySlug('outra', 'org1'),
    ).rejects.toBeInstanceOf(NotFoundException)
    expect(prisma.organization.findFirst).toHaveBeenCalledWith({
      where: { slug: 'outra', id: 'org1' },
    })
  })
})
