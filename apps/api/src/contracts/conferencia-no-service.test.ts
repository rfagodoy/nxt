import { describe, expect, it, vi } from 'vitest'
import { UnprocessableEntityException } from '@nestjs/common'
import { ContractsService } from './contracts.service'
import { PartnersService } from '../partners/partners.service'

/* S-22: a conferência da tela mora no service. Recusada, nada é gravado; sem a origem da
   tela (conector do workflow, importação), vale o modo 'sistema'. */
function prisma() {
  const cria = () =>
    vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'x',
      status: 'EM_CADASTRAMENTO',
      situacao: 'EM_CADASTRO',
      ...data,
    }))
  const tx = {
    contract: { create: cria() },
    contractAuditLog: { create: vi.fn() },
    partner: { create: cria() },
    partnerAuditLog: { create: vi.fn() },
    cnae: { findMany: vi.fn(async () => []) },
  }
  return {
    tx,
    fora: {
      $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
      appSetting: { findUnique: vi.fn(async () => null) },
    },
  }
}
const recusa = () => ({
  conferir: vi.fn(async () => {
    throw new UnprocessableEntityException('Para ativar, preencha: “Tipo”')
  }),
})

describe('conferência da tela no service', () => {
  it('contrato recusado não chega a abrir a transação', async () => {
    const { fora, tx } = prisma()
    const conf = recusa()
    const svc = new ContractsService(fora as never, {} as never, conf as never)
    await expect(
      svc.create({ numero: 'C', titulo: 'T', tipo: 't', partes: [] } as never, 'org'),
    ).rejects.toBeInstanceOf(UnprocessableEntityException)
    expect(fora.$transaction).not.toHaveBeenCalled()
    expect(tx.contract.create).not.toHaveBeenCalled()
  })
  it('sem origem de tela (conector, importação) confere no modo sistema', async () => {
    const { fora } = prisma()
    const conf = { conferir: vi.fn(async () => undefined) }
    await new ContractsService(fora as never, {} as never, conf as never).create(
      { numero: 'C', titulo: 'T', tipo: 't', partes: [] } as never,
      'org',
    )
    expect(conf.conferir).toHaveBeenCalledWith(
      expect.objectContaining({ modo: 'sistema', subject: 'CONTRATO', entidadeId: null }),
    )
  })
  it('com origem de tela confere no modo tela, com os personalizados', async () => {
    const { fora } = prisma()
    const conf = { conferir: vi.fn(async () => undefined) }
    const actor = { sub: 'u1', name: 'Ana', roles: [] }
    await new PartnersService(fora as never, conf as never).create(
      { categoria: 'PJ_EST', razaoSocial: 'A' } as never,
      'org',
      'Ana',
      'u1',
      {
        actor: actor as never,
        origem: { tarefaId: 't1', telaId: 's1' },
        customDepois: { f1: 'x' },
      },
    )
    expect(conf.conferir).toHaveBeenCalledWith(
      expect.objectContaining({
        modo: 'tela',
        subject: 'FORNECEDOR',
        customDepois: { f1: 'x' },
        origem: { tarefaId: 't1', telaId: 's1' },
      }),
    )
  })
})
