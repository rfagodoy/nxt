import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BadRequestException, NotFoundException } from '@nestjs/common'
import { OrgUnitsService } from './org-units.service'

/* Árvore falsa: org1/empresa e1 → raiz r ─ a ─ a1 ; r ─ b. A unidade x é de outra empresa
   (e2); a y é de OUTRA organização. O prisma falso respeita o `where` das consultas. */
type U = {
  id: string
  nome: string
  organizationId: string
  groupCompanyId: string
  parentId: string | null
}
const UNIDADES: U[] = [
  { id: 'r', nome: 'Raiz', organizationId: 'org1', groupCompanyId: 'e1', parentId: null },
  { id: 'a', nome: 'Área A', organizationId: 'org1', groupCompanyId: 'e1', parentId: 'r' },
  { id: 'a1', nome: 'Setor A1', organizationId: 'org1', groupCompanyId: 'e1', parentId: 'a' },
  { id: 'b', nome: 'Área B', organizationId: 'org1', groupCompanyId: 'e1', parentId: 'r' },
  { id: 'x', nome: 'Outra empresa', organizationId: 'org1', groupCompanyId: 'e2', parentId: null },
  {
    id: 'y',
    nome: 'Outra organização',
    organizationId: 'org2',
    groupCompanyId: 'e9',
    parentId: null,
  },
]

type Onde = Record<string, unknown>
function casa(u: U, where: Onde): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (k === 'OR') return true // busca por texto: o filtro de texto não é o que se testa aqui
    const atual = (u as unknown as Record<string, unknown>)[k]
    if (v && typeof v === 'object') {
      const cond = v as { in?: unknown[]; notIn?: unknown[] }
      if (cond.in) return cond.in.includes(atual)
      if (cond.notIn) return !cond.notIn.includes(atual)
    }
    return atual === v
  })
}

function prismaFalso(unidades = UNIDADES) {
  return {
    orgUnit: {
      findFirst: vi.fn(
        async ({ where }: { where: Onde }) => unidades.find((u) => casa(u, where)) ?? null,
      ),
      findMany: vi.fn(async ({ where }: { where: Onde }) =>
        unidades
          .filter((u) => casa(u, where))
          .map((u) => ({
            ...u,
            _count: { children: 0 },
            groupCompany: { razaoSocial: 'E', nomeFantasia: null },
          })),
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Onde }) => ({
        ...unidades.find((u) => u.id === where.id),
        ...data,
      })),
      deleteMany: vi.fn(async ({ where }: { where: Onde }) => ({
        count: unidades.filter((u) => casa(u, where)).length,
      })),
      create: vi.fn(async ({ data }: { data: Onde }) => data),
    },
  }
}

let prisma: ReturnType<typeof prismaFalso>
let svc: OrgUnitsService
beforeEach(() => {
  prisma = prismaFalso()
  svc = new OrgUnitsService(prisma as never)
})

const idsApagados = () =>
  (prisma.orgUnit.deleteMany.mock.calls[0][0].where as { id: { in: string[] } }).id.in
    .slice()
    .sort()

describe('OrgUnitsService — isolamento por organização', () => {
  it('toda leitura leva o organizationId do token', async () => {
    await svc.findChildren('e1', undefined, 'org1')
    await svc.search('e1', 'Área', 'org1')
    await svc.searchForOrg('org1', '')
    expect(prisma.orgUnit.findMany).toHaveBeenCalledTimes(3)
    for (const call of prisma.orgUnit.findMany.mock.calls)
      expect(call[0].where.organizationId).toBe('org1')
  })
  it('unidade de outra organização não é encontrada e nada é alterado', async () => {
    await expect(svc.findOne('y', 'org1')).rejects.toBeInstanceOf(NotFoundException)
    await expect(svc.update('y', { nome: 'x' } as never, 'org1')).rejects.toBeInstanceOf(
      NotFoundException,
    )
    await expect(svc.remove('y', 'org1')).rejects.toBeInstanceOf(NotFoundException)
    expect(prisma.orgUnit.update).not.toHaveBeenCalled()
    expect(prisma.orgUnit.deleteMany).not.toHaveBeenCalled()
  })
  it('a criação grava na organização do token, mesmo que o corpo traga outra', async () => {
    await svc.create(
      { nome: 'Nova', groupCompanyId: 'e1', organizationId: 'org2' } as never,
      'org1',
    )
    expect(prisma.orgUnit.create.mock.calls[0][0].data.organizationId).toBe('org1')
  })
})

describe('OrgUnitsService — mover sem soltar a árvore', () => {
  it('não pode ser subordinada a si mesma', async () => {
    await expect(svc.update('a', { parentId: 'a' } as never, 'org1')).rejects.toBeInstanceOf(
      BadRequestException,
    )
  })
  it('destino de outra empresa é recusado', async () => {
    await expect(svc.update('a', { parentId: 'x' } as never, 'org1')).rejects.toThrow(
      /outra empresa/,
    )
  })
  it('destino de outra organização não é encontrado', async () => {
    await expect(svc.update('a', { parentId: 'y' } as never, 'org1')).rejects.toBeInstanceOf(
      NotFoundException,
    )
  })
  it('destino abaixo dela é recusado, com o nome das duas', async () => {
    await expect(svc.update('a', { parentId: 'a1' } as never, 'org1')).rejects.toThrow(
      /Área A.*Setor A1/,
    )
    expect(prisma.orgUnit.update).not.toHaveBeenCalled()
  })
  it('mover para um ramo vizinho grava o novo pai', async () => {
    await svc.update('a', { parentId: 'b' } as never, 'org1')
    expect(prisma.orgUnit.update).toHaveBeenCalledWith({
      where: { id: 'a' },
      data: { parentId: 'b' },
    })
  })
  it('pai vazio vira raiz (null)', async () => {
    await svc.update('a', { parentId: '' } as never, 'org1')
    expect(prisma.orgUnit.update.mock.calls[0][0].data.parentId).toBeNull()
  })
  it('destinos possíveis excluem ela e a subárvore, e ficam na mesma empresa', async () => {
    const { destinos } = await svc.moveTargets('a', 'org1')
    expect(destinos.map((d) => d.id).sort()).toEqual(['b', 'r'])
  })
})

describe('OrgUnitsService — remover', () => {
  it('remove a unidade e toda a subárvore num comando só', async () => {
    await svc.remove('a', 'org1')
    expect(prisma.orgUnit.deleteMany).toHaveBeenCalledTimes(1)
    expect(idsApagados()).toEqual(['a', 'a1'])
  })
  it('a busca da subárvore termina mesmo com ciclo gravado no banco', async () => {
    prisma = prismaFalso(UNIDADES.map((u) => (u.id === 'r' ? { ...u, parentId: 'a1' } : u)))
    svc = new OrgUnitsService(prisma as never)
    await svc.remove('r', 'org1')
    expect(idsApagados()).toEqual(['a', 'a1', 'b', 'r'])
  })
})
