import { describe, expect, it, vi } from 'vitest'
import { BadRequestException, ConflictException } from '@nestjs/common'
import { fraseDeConflito, mesmaVersao, versaoDoPedido } from './edicao-simultanea'
import { ContractsService } from '../contracts/contracts.service'
import { PartnersService } from '../partners/partners.service'

const lida = new Date('2026-11-29T17:00:00.000Z')
const depois = new Date('2026-11-29T17:32:00.000Z')

describe('regras da edição simultânea', () => {
  it('frase diz quem alterou e quando', () => {
    expect(fraseDeConflito('contrato', { user: 'Ana', createdAt: depois })).toBe(
      'Este contrato foi alterado por Ana em 29/11/2026 às 14:32, depois que você o abriu. Recarregue para ver a versão atual — nada do que você fez agora foi gravado.',
    )
    expect(fraseDeConflito('parceiro', null)).toMatch(/^Este parceiro foi alterado, depois/)
  })
  it('versão ausente não controla; inválida é 400', () => {
    expect(versaoDoPedido(undefined)).toBeUndefined()
    expect(versaoDoPedido('')).toBeUndefined()
    expect(versaoDoPedido(lida.toISOString())).toEqual(lida)
    expect(() => versaoDoPedido('ontem')).toThrow(BadRequestException)
  })
  it('compara ao milissegundo', () => {
    expect(mesmaVersao(lida, new Date(lida.toISOString()))).toBe(true)
    expect(mesmaVersao(lida, depois)).toBe(false)
  })
})

function prismaFalso(modelo: 'contract' | 'partner', gravado: Record<string, unknown>, count = 1) {
  const trilhaModelo = modelo === 'contract' ? 'contractAuditLog' : 'partnerAuditLog'
  const trilha = {
    create: vi.fn(),
    findFirst: vi.fn(async () => ({ user: 'Ana', createdAt: depois })),
  }
  const m = {
    findFirst: vi.fn(async () => gravado),
    updateMany: vi.fn(async () => ({ count })),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...gravado, ...data })),
  }
  const tx = { [modelo]: m, [trilhaModelo]: trilha, cnae: { findMany: async () => [] } }
  const fora = {
    [modelo]: m,
    [trilhaModelo]: trilha,
    appSetting: { findUnique: async () => null },
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  }
  return { fora, m, trilha }
}

describe('contrato com versão', () => {
  const gravado = {
    id: 'c1',
    organizationId: 'org',
    numero: 'CT-1',
    titulo: 'A',
    situacao: 'EM_CADASTRO',
    partes: [],
    arquivadoEm: null,
    updatedAt: depois,
  }
  it('versão velha → 409 com quem alterou, sem gravar nem trilhar', async () => {
    const { fora, m, trilha } = prismaFalso('contract', gravado)
    const svc = new ContractsService(fora as never, {} as never)
    const p = svc.update(
      'c1',
      { titulo: 'B', versao: lida.toISOString() } as never,
      'org',
      'Bia',
      'u2',
    )
    await expect(p).rejects.toBeInstanceOf(ConflictException)
    await expect(p).rejects.toThrow(/alterado por Ana/)
    expect(m.update).not.toHaveBeenCalled()
    expect(m.updateMany).not.toHaveBeenCalled()
    expect(trilha.create).not.toHaveBeenCalled()
  })
  it('corrida: a versão bateu na leitura, mas outro gravou antes → 409', async () => {
    const { fora } = prismaFalso('contract', { ...gravado, updatedAt: lida }, 0)
    const svc = new ContractsService(fora as never, {} as never)
    await expect(
      svc.update('c1', { titulo: 'B', versao: lida.toISOString() } as never, 'org', 'Bia', 'u2'),
    ).rejects.toBeInstanceOf(ConflictException)
  })
  it('versão certa grava pelo UPDATE condicional', async () => {
    const { fora, m } = prismaFalso('contract', { ...gravado, updatedAt: lida })
    const svc = new ContractsService(fora as never, {} as never)
    await svc.update('c1', { titulo: 'B', versao: lida.toISOString() } as never, 'org', 'Bia', 'u2')
    expect(m.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'c1', organizationId: 'org', updatedAt: lida } }),
    )
  })
  it('sem versão (conector, rotina) grava como antes', async () => {
    const { fora, m } = prismaFalso('contract', gravado)
    await new ContractsService(fora as never, {} as never).update(
      'c1',
      { titulo: 'B' } as never,
      'org',
      'Bia',
      'u2',
    )
    expect(m.update).toHaveBeenCalled()
  })
})

describe('parceiro com versão', () => {
  it('versão velha → 409', async () => {
    const gravado = {
      id: 'p1',
      organizationId: 'org',
      categoria: 'PJ_EST',
      razaoSocial: 'Acme',
      status: 'ATIVO',
      arquivadoEm: null,
      updatedAt: depois,
    }
    const { fora, m } = prismaFalso('partner', gravado)
    await expect(
      new PartnersService(fora as never).update(
        'p1',
        { razaoSocial: 'X', versao: lida.toISOString() } as never,
        'org',
        'Bia',
        'u2',
      ),
    ).rejects.toThrow(/Este parceiro foi alterado por Ana/)
    expect(m.update).not.toHaveBeenCalled()
  })
})
