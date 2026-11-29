import { describe, expect, it, vi } from 'vitest'
import { ConflictException } from '@nestjs/common'
import { ContractsService } from '../contracts/contracts.service'
import { PartnersService } from '../partners/partners.service'
import { ProcessesService } from '../processes/processes.service'

/* Arquivar grava a marca e a trilha NA MESMA transação e nunca apaga nada. */

function modelo(atual: Record<string, unknown> | null, count = 1) {
  return {
    findFirst: vi.fn(async () => atual),
    updateMany: vi.fn(async () => ({ count })),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  }
}

function prisma(m: Record<string, unknown>) {
  const tx = { ...m }
  return { tx, fora: { $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)) } }
}

describe('arquivar contrato', () => {
  it('marca, grava ARQUIVADO com antes/depois e não apaga', async () => {
    const contract = modelo({ arquivadoEm: null, arquivadoPor: null })
    const trilha = { create: vi.fn() }
    const { fora } = prisma({ contract, contractAuditLog: trilha })
    await new ContractsService(fora as never, {} as never).arquivar(
      'c1',
      'org',
      { nome: 'Ana', id: 'u1' },
      'duplicado',
    )
    expect(contract.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'c1', organizationId: 'org', arquivadoEm: null } }),
    )
    expect(contract.delete).not.toHaveBeenCalled()
    const dados = (trilha.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0]
      .data
    expect(dados).toMatchObject({
      event: 'ARQUIVADO',
      motivo: 'duplicado',
      user: 'Ana',
      userId: 'u1',
    })
    expect((dados.changes as Array<{ before: string }>)[0].before).toBe('Em uso')
  })
  it('arquivar o que já está arquivado é 409, sem trilha', async () => {
    const trilha = { create: vi.fn() }
    const { fora } = prisma({
      contract: modelo({ arquivadoEm: new Date(), arquivadoPor: 'Bia' }),
      contractAuditLog: trilha,
    })
    await expect(
      new ContractsService(fora as never, {} as never).arquivar('c1', 'org', { nome: 'Ana' }),
    ).rejects.toBeInstanceOf(ConflictException)
    expect(trilha.create).not.toHaveBeenCalled()
  })
  it('corrida: outro arquivou entre a leitura e a gravação → 409', async () => {
    const { fora } = prisma({
      contract: modelo({ arquivadoEm: null }, 0),
      contractAuditLog: { create: vi.fn() },
    })
    await expect(
      new ContractsService(fora as never, {} as never).arquivar('c1', 'org', { nome: 'Ana' }),
    ).rejects.toBeInstanceOf(ConflictException)
  })
  it('alterar contrato arquivado é 409', async () => {
    const fora = {
      contract: { findFirst: vi.fn(async () => ({ id: 'c1', arquivadoEm: new Date() })) },
      appSetting: { findUnique: vi.fn(async () => null) },
    }
    await expect(
      new ContractsService(fora as never, {} as never).update(
        'c1',
        { titulo: 'x' } as never,
        'org',
      ),
    ).rejects.toBeInstanceOf(ConflictException)
  })
})

describe('restaurar parceiro', () => {
  it('limpa a marca e grava RESTAURADO', async () => {
    const partner = modelo({ arquivadoEm: new Date(), arquivadoPor: 'Ana' })
    const trilha = { create: vi.fn() }
    const { fora } = prisma({ partner, partnerAuditLog: trilha })
    await new PartnersService(fora as never).restaurar('p1', 'org', { nome: 'Bia' })
    expect(partner.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { arquivadoEm: null, arquivadoPor: null, arquivadoPorId: null },
      }),
    )
    expect(
      (trilha.create.mock.calls[0] as unknown as [{ data: { event: string } }])[0].data.event,
    ).toBe('RESTAURADO')
  })
  it('restaurar o que não está arquivado é 409', async () => {
    const { fora } = prisma({
      partner: modelo({ arquivadoEm: null }),
      partnerAuditLog: { create: vi.fn() },
    })
    await expect(
      new PartnersService(fora as never).restaurar('p1', 'org', { nome: 'Bia' }),
    ).rejects.toBeInstanceOf(ConflictException)
  })
})

describe('workflow', () => {
  const svc = (pd: ReturnType<typeof modelo>, trilha = { create: vi.fn() }) =>
    new ProcessesService(
      prisma({ processDefinition: pd, processAuditLog: trilha }).fora as never,
      {} as never,
    )

  it('ativo não arquiva: inative antes', async () => {
    await expect(
      svc(modelo({ status: 'ACTIVE', arquivadoEm: null })).arquivar('w1', 'org', {
        name: 'Ana',
        sub: 'u1',
      }),
    ).rejects.toThrow(/Inative-o antes/)
  })
  it('arquivar guarda o status de antes; restaurar volta para ele', async () => {
    const pd = modelo({ status: 'INACTIVE', arquivadoEm: null })
    await svc(pd).arquivar('w1', 'org', { name: 'Ana', sub: 'u1' })
    expect(pd.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'ARCHIVED', statusAntesDeArquivar: 'INACTIVE' }),
      }),
    )
    expect(pd.delete).not.toHaveBeenCalled()

    const pd2 = modelo({
      status: 'ARCHIVED',
      arquivadoEm: new Date(),
      statusAntesDeArquivar: 'DRAFT',
    })
    await svc(pd2).restaurar('w1', 'org', { name: 'Ana', sub: 'u1' })
    expect(pd2.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'DRAFT', arquivadoEm: null }),
      }),
    )
  })
})
