import { describe, expect, it, vi } from 'vitest'
import { ConflictException } from '@nestjs/common'
import { ImportService } from './import.service'

/* L-09/E-05: o import grava um LOTE; cada pacote é uma transação com registro, trilha e
   antes/depois. S-22: a regra da tela padrão vale na conferência. */

const SHA = 'a'.repeat(64)
const linhaParceiro = (razao: string) => ({
  categoria: 'PJ_EST',
  razaoSocial: razao,
  status: 'ATIVO',
})

function prismaFalso(opts: { falhaEm?: string } = {}) {
  const transacoes: number[] = []
  let n = 0
  const tx = {
    partner: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (data.razaoSocial === opts.falhaEm) throw new Error('falha provocada')
        return { id: `p${++n}`, updatedAt: new Date('2026-11-29T10:00:00Z'), ...data }
      }),
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    partnerAuditLog: { create: vi.fn() },
    importacaoRegistro: { create: vi.fn() },
    importacaoLote: { update: vi.fn() },
  }
  const fora = {
    partner: { findMany: vi.fn(async () => []) },
    contract: { findMany: vi.fn(async () => []) },
    importacaoLote: {
      create: vi.fn(async () => ({ id: 'lote1' })),
      update: vi.fn(),
      findFirst: vi.fn(),
    },
    importacaoRegistro: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => {
      transacoes.push(1)
      return fn(tx)
    }),
  }
  return { fora, tx, transacoes }
}

describe('importação em lote', () => {
  it('grava lote com hash e contagens; registro, trilha e antes/depois pelo tx', async () => {
    const { fora, tx } = prismaFalso()
    const svc = new ImportService(fora as never)
    const r = await svc.aplicar(
      'parceiros',
      [linhaParceiro('A'), linhaParceiro('B'), linhaParceiro('C')],
      'org',
      'CRIAR',
      { nome: 'Ana', id: 'u1' },
      { nome: 'base.xlsx', sha256: SHA },
    )
    expect(r.loteId).toBe('lote1')
    expect(r.aplicado).toEqual({ criados: 3, atualizados: 0, falhas: 0 })
    expect(fora.importacaoLote.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        arquivoNome: 'base.xlsx',
        arquivoSha256: SHA,
        autor: 'Ana',
        tipo: 'parceiros',
      }),
    })
    expect(
      (
        fora.importacaoLote.create.mock.calls[0] as unknown as [
          { data: { conteudoSha256: string } },
        ]
      )[0].data.conteudoSha256,
    ).toMatch(/^[0-9a-f]{64}$/)
    expect(fora.$transaction).toHaveBeenCalledTimes(1) // 3 linhas = 1 pacote
    expect(tx.importacaoRegistro.create).toHaveBeenCalledTimes(3)
    expect(tx.partnerAuditLog.create).toHaveBeenCalledTimes(3)
    const reg = (
      tx.importacaoRegistro.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }]
    )[0].data
    expect(reg).toMatchObject({
      loteId: 'lote1',
      linha: 2,
      acao: 'CRIAR',
      entidadeTipo: 'PARCEIRO',
      antes: null,
    })
    expect(fora.importacaoLote.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ criados: 3, erros: 0, duracaoMs: expect.any(Number) }),
      }),
    )
  })

  it('linha que falha derruba só o pacote: é refeito linha a linha e só ela vira ERRO', async () => {
    const { fora } = prismaFalso({ falhaEm: 'B' })
    const svc = new ImportService(fora as never)
    const r = await svc.aplicar(
      'parceiros',
      [linhaParceiro('A'), linhaParceiro('B'), linhaParceiro('C')],
      'org',
      'CRIAR',
      { nome: 'Ana' },
      { nome: 'x.xlsx', sha256: SHA },
    )
    expect(r.aplicado).toEqual({ criados: 2, atualizados: 0, falhas: 1 })
    expect(r.linhas.find((l) => l.linha === 3)).toMatchObject({ acao: 'ERRO' })
    expect(fora.$transaction).toHaveBeenCalledTimes(4) // o pacote + 3 refeitas
  })

  it('regra da tela padrão recusa a linha na conferência (S-22)', async () => {
    const { fora } = prismaFalso()
    const conferencia = {
      telaPadrao: vi.fn(async () => null),
      conferir: vi.fn(async ({ depois }: { depois: Record<string, unknown> }) => {
        if (depois.razaoSocial === 'B')
          throw Object.assign(new Error('x'), {
            getResponse: () => ({ message: 'Para ativar, preencha: “Endereço”' }),
          })
      }),
    }
    const r = await new ImportService(fora as never, conferencia as never).avaliar(
      'parceiros',
      [linhaParceiro('A'), linhaParceiro('B')],
      'org',
      'CRIAR',
    )
    expect(conferencia.telaPadrao).toHaveBeenCalledTimes(1)
    expect(conferencia.conferir).toHaveBeenCalledWith(expect.objectContaining({ modo: 'sistema' }))
    expect(r.linhas[1]).toMatchObject({
      acao: 'ERRO',
      problemas: [{ mensagem: 'Para ativar, preencha: “Endereço”' }],
    })
    expect(r.criar).toBe(1)
  })
})

describe('desfazer importação', () => {
  it('lote já desfeito → 409', async () => {
    const { fora } = prismaFalso()
    fora.importacaoLote.findFirst.mockResolvedValue({
      id: 'lote1',
      desfeitoEm: new Date(),
      desfeitoPor: 'Ana',
      concluidoEm: new Date(),
    } as never)
    await expect(
      new ImportService(fora as never).desfazer('lote1', 'org', { nome: 'Bia' }),
    ).rejects.toBeInstanceOf(ConflictException)
  })

  it('registro alterado depois do lote → 409 sem abrir transação', async () => {
    const { fora } = prismaFalso()
    const v = new Date('2026-11-29T10:00:00Z')
    fora.importacaoLote.findFirst.mockResolvedValue({
      id: 'lote1',
      tipo: 'parceiros',
      desfeitoEm: null,
      concluidoEm: v,
      iniciadoEm: v,
      arquivoNome: 'x',
    } as never)
    fora.importacaoRegistro.findMany.mockResolvedValue([
      {
        linha: 2,
        entidadeTipo: 'PARCEIRO',
        entidadeId: 'p1',
        acao: 'CRIAR',
        antes: null,
        depois: {},
        versaoDepois: v,
      },
    ] as never)
    fora.partner.findMany.mockResolvedValue([
      { id: 'p1', updatedAt: new Date('2026-11-29T11:00:00Z'), arquivadoEm: null },
    ] as never)
    await expect(
      new ImportService(fora as never).desfazer('lote1', 'org', { nome: 'Bia' }),
    ).rejects.toThrow(/alterados depois dela \(linha 2\)/)
    expect(fora.$transaction).not.toHaveBeenCalled()
  })

  it('arquiva o que o lote criou e marca o lote como desfeito, numa transação', async () => {
    const { fora, tx } = prismaFalso()
    const v = new Date('2026-11-29T10:00:00Z')
    fora.importacaoLote.findFirst.mockResolvedValue({
      id: 'lote1',
      tipo: 'parceiros',
      desfeitoEm: null,
      concluidoEm: v,
      iniciadoEm: v,
      arquivoNome: 'x',
    } as never)
    fora.importacaoRegistro.findMany.mockResolvedValue([
      {
        linha: 2,
        entidadeTipo: 'PARCEIRO',
        entidadeId: 'p1',
        acao: 'CRIAR',
        antes: null,
        depois: {},
        versaoDepois: v,
      },
    ] as never)
    fora.partner.findMany.mockResolvedValue([
      { id: 'p1', updatedAt: v, arquivadoEm: null },
    ] as never)
    tx.partner.updateMany.mockResolvedValue({ count: 1 } as never)
    await new ImportService(fora as never).desfazer('lote1', 'org', { nome: 'Bia', id: 'u2' })
    expect(tx.partner.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'p1', organizationId: 'org', updatedAt: v },
        data: expect.objectContaining({ arquivadoPor: 'Bia', arquivadoEm: expect.any(Date) }),
      }),
    )
    expect(
      (tx.partnerAuditLog.create.mock.calls[0] as unknown as [{ data: { event: string } }])[0].data
        .event,
    ).toBe('IMPORTACAO_DESFEITA')
    expect(tx.importacaoLote.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ desfeitoPor: 'Bia' }) }),
    )
  })
})
