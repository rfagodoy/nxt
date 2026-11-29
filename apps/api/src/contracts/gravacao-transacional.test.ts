import { describe, expect, it, vi } from 'vitest'
import { ContractsService, mudancasDaCriacao } from './contracts.service'
import { PartnersService, mudancasDaCriacaoDoParceiro } from '../partners/partners.service'

/* B-10/L-05: o registro e a trilha vão na MESMA transação. O prisma falso separa o client
   "de fora" do `tx` da transação: tudo tem de ser gravado pelo `tx`, e a falha da trilha
   tem de rejeitar a operação inteira (no banco, a transação desfaz o registro). */

const mapas = {
  tipo: new Map(),
  condicao: new Map(),
  objeto: new Map(),
  papel: new Map(),
  forma: new Map(),
}

function prismaFalso(opts: { falhaNaTrilha?: boolean; antigo?: Record<string, unknown> } = {}) {
  const trilha = vi.fn(async () => {
    if (opts.falhaNaTrilha) throw new Error('trilha indisponível')
  })
  const tx = {
    contract: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'c1',
        situacao: 'EM_CADASTRO',
        ...data,
      })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...opts.antigo,
        ...data,
      })),
    },
    contractAuditLog: { create: trilha },
    partner: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'p1',
        status: 'EM_CADASTRAMENTO',
        ...data,
      })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...opts.antigo,
        ...data,
      })),
    },
    partnerAuditLog: { create: trilha },
    cnae: { findMany: vi.fn(async () => []) },
  }
  const fora = {
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    appSetting: { findUnique: vi.fn(async () => null) },
    contract: {
      create: vi.fn(),
      update: vi.fn(),
      findFirst: vi.fn(async () => opts.antigo ?? null),
    },
    contractAuditLog: { create: vi.fn() },
    partner: {
      create: vi.fn(),
      update: vi.fn(),
      findFirst: vi.fn(async () => opts.antigo ?? null),
    },
    partnerAuditLog: { create: vi.fn() },
  }
  return { fora, tx, trilha }
}

const contratoNovo = {
  numero: 'CT-1',
  titulo: 'Manutenção',
  tipo: 't',
  partes: [],
  valorTotal: 1234.5,
}

describe('contrato: gravação e trilha na mesma transação', () => {
  it('cria contrato e trilha pelo tx, com o "depois" dos campos', async () => {
    const { fora, tx, trilha } = prismaFalso()
    const svc = new ContractsService(fora as never, {} as never)
    await svc.create(contratoNovo as never, 'org', 'Ana', 'u1')
    expect(fora.$transaction).toHaveBeenCalledTimes(1)
    expect(tx.contract.create).toHaveBeenCalledTimes(1)
    expect(fora.contract.create).not.toHaveBeenCalled()
    expect(fora.contractAuditLog.create).not.toHaveBeenCalled()
    const changes = (
      trilha.mock.calls[0] as unknown as [
        { data: { changes: Array<{ field: string; after: string }> } },
      ]
    )[0].data.changes
    expect(changes.map((c) => c.field)).toEqual(
      expect.arrayContaining(['numero', 'titulo', 'situacao', 'valorTotal']),
    )
    expect(changes.find((c) => c.field === 'valorTotal')!.after).toBe('1.234,50')
  })

  it('se a trilha falha, a criação falha junto', async () => {
    const { fora } = prismaFalso({ falhaNaTrilha: true })
    const svc = new ContractsService(fora as never, {} as never)
    await expect(svc.create(contratoNovo as never, 'org', 'Ana', 'u1')).rejects.toThrow(
      'trilha indisponível',
    )
  })

  it('alteração grava pelo tx e falha junto com a trilha', async () => {
    const antigo = {
      id: 'c1',
      organizationId: 'org',
      numero: 'CT-1',
      titulo: 'A',
      situacao: 'EM_CADASTRO',
      partes: [],
    }
    const { fora, tx } = prismaFalso({ antigo, falhaNaTrilha: true })
    const svc = new ContractsService(fora as never, {} as never)
    await expect(svc.update('c1', { titulo: 'B' } as never, 'org', 'Ana', 'u1')).rejects.toThrow(
      'trilha indisponível',
    )
    expect(tx.contract.update).toHaveBeenCalledTimes(1)
    expect(fora.contract.update).not.toHaveBeenCalled()
  })

  it('mudancasDaCriacao não lista campo vazio', () => {
    const ch = mudancasDaCriacao(
      { numero: 'CT-1', titulo: 'X', descricao: '', situacao: 'EM_CADASTRO' },
      mapas,
    )
    expect(ch.map((c) => c.field)).toEqual(['situacao', 'numero', 'titulo'])
    expect(ch.every((c) => c.before === '—')).toBe(true)
  })
})

describe('parceiro: gravação e trilha na mesma transação', () => {
  const parceiroNovo = {
    categoria: 'PJ_EST',
    razaoSocial: 'Acme',
    contatos: [],
    enderecos: [],
    bancos: [],
    socios: [],
  }

  it('cria parceiro e trilha pelo tx', async () => {
    const { fora, tx, trilha } = prismaFalso()
    const svc = new PartnersService(fora as never)
    await svc.create(parceiroNovo as never, 'org', 'Ana', 'u1')
    expect(tx.partner.create).toHaveBeenCalledTimes(1)
    expect(fora.partner.create).not.toHaveBeenCalled()
    const changes = (
      trilha.mock.calls[0] as unknown as [{ data: { changes: Array<{ field: string }> } }]
    )[0].data.changes
    expect(changes.map((c) => c.field)).toEqual(expect.arrayContaining(['status', 'razaoSocial']))
  })

  it('se a trilha falha, a criação falha junto', async () => {
    const { fora } = prismaFalso({ falhaNaTrilha: true })
    const svc = new PartnersService(fora as never)
    await expect(svc.create(parceiroNovo as never, 'org', 'Ana', 'u1')).rejects.toThrow(
      'trilha indisponível',
    )
  })

  it('mudancasDaCriacaoDoParceiro parte do vazio', () => {
    const ch = mudancasDaCriacaoDoParceiro({ status: 'ATIVO', razaoSocial: 'Acme' })
    expect(ch[0]).toMatchObject({ field: 'status', before: '—', after: 'Ativo' })
  })
})
