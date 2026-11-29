import { describe, it, expect } from 'vitest'
import { BadRequestException, NotFoundException } from '@nestjs/common'
import { TitularService } from './titular.service'
import { RegistroLgpdService } from './registro-lgpd.service'

/* P-08: exportar, corrigir e eliminar (anonimizar) os dados do titular, sempre com o
   registro do pedido. Dados sintéticos. */

const PF = {
  id: 'p1',
  organizationId: 'o1',
  categoria: 'PF_BR',
  razaoSocial: 'Fulano de Teste',
  documento: '11122233344',
  rg: '1234567',
  anonimizadoEm: null as Date | null,
  contatos: [{ email: 'fulano@exemplo.invalid' }],
}

function bancoFalso(contratos: Array<Record<string, unknown>> = []) {
  const registros: Array<Record<string, unknown>> = []
  const atualizados: Array<Record<string, unknown>> = []
  const trilhas: Array<Record<string, unknown>> = []
  const db = {
    partner: {
      findFirst: async ({ where }: { where: { id: string; organizationId: string } }) =>
        where.id === PF.id && where.organizationId === PF.organizationId ? { ...PF } : null,
      update: async ({ data }: { data: Record<string, unknown> }) => {
        atualizados.push(data)
        return data
      },
    },
    partnerAuditLog: {
      findMany: async () => [{ id: 'l1', event: 'ALTERADO', changes: [] }],
      create: async ({ data }: { data: Record<string, unknown> }) => {
        trilhas.push(data)
        return data
      },
    },
    screenFieldValue: {
      findMany: async () => [{ fieldId: 'f1', fieldLabelSnapshot: 'Apelido', value: 'Ful' }],
    },
    contract: { findMany: async () => contratos },
    registroLgpd: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        registros.push(data)
        return data
      },
    },
  }
  const prisma = { ...db, $transaction: async (fn: (tx: typeof db) => Promise<unknown>) => fn(db) }
  return {
    s: new TitularService(prisma as never, new RegistroLgpdService(prisma as never)),
    registros,
    atualizados,
    trilhas,
  }
}

const autor = { id: 'adm', nome: 'Admin Teste' }
const pedido = { protocolo: 'LGPD-2026-001', canal: 'e-mail' }

describe('TitularService.exportar', () => {
  it('devolve cadastro completo, campos personalizados, histórico e contratos, e registra o pedido sem o dado', async () => {
    const b = bancoFalso([
      {
        id: 'c1',
        numero: 'CT-1',
        titulo: 'Serviço',
        situacao: 'ATIVO',
        partes: [{ ref_id: 'p1' }],
      },
    ])
    const r = await b.s.exportar('o1', 'p1', pedido, autor)
    expect(r.parceiro.documento).toBe('11122233344')
    expect(r.camposPersonalizados).toEqual([{ campo: 'Apelido', valor: 'Ful' }])
    expect(r.historico).toHaveLength(1)
    expect(r.contratos).toEqual([{ numero: 'CT-1', titulo: 'Serviço', situacao: 'ATIVO' }])
    expect(b.registros[0]).toMatchObject({
      tipo: 'TITULAR_EXPORTACAO',
      alvoTipo: 'PARCEIRO',
      alvoId: 'p1',
      autorId: 'adm',
    })
    const detalhe = String(b.registros[0].detalhe)
    expect(JSON.parse(detalhe)).toEqual({ protocolo: 'LGPD-2026-001', canal: 'e-mail' })
    expect(detalhe).not.toMatch(/11122233344|Fulano|exemplo\.invalid/)
  })

  it('parceiro de outra organização: não encontrado e nada registrado', async () => {
    const b = bancoFalso()
    await expect(b.s.exportar('outra', 'p1', pedido, autor)).rejects.toBeInstanceOf(
      NotFoundException,
    )
    expect(b.registros).toHaveLength(0)
  })
})

describe('TitularService.registrarCorrecao', () => {
  it('registra o pedido de correção', async () => {
    const b = bancoFalso()
    await b.s.registrarCorrecao('o1', 'p1', { ...pedido, observacao: 'corrigir endereço' }, autor)
    expect(b.registros[0]).toMatchObject({ tipo: 'TITULAR_CORRECAO', alvoId: 'p1' })
  })
})

describe('TitularService.anonimizar', () => {
  it('recusa com contrato em andamento e não altera nada', async () => {
    const b = bancoFalso([
      { id: 'c1', numero: 'CT-1', situacao: 'ATIVO', partes: [{ ref_id: 'p1' }] },
    ])
    await expect(b.s.anonimizar('o1', 'p1', pedido, autor)).rejects.toThrow(/CT-1/)
    await expect(b.s.anonimizar('o1', 'p1', pedido, autor)).rejects.toBeInstanceOf(
      BadRequestException,
    )
    expect(b.atualizados).toHaveLength(0)
    expect(b.registros).toHaveLength(0)
  })

  it('com contratos encerrados: anonimiza, grava ANONIMIZADO na trilha e registra a eliminação', async () => {
    const b = bancoFalso([
      { id: 'c1', numero: 'CT-1', situacao: 'ENCERRADO', partes: [{ ref_id: 'p1' }] },
    ])
    await b.s.anonimizar('o1', 'p1', pedido, autor)
    expect(b.atualizados[0]).toMatchObject({ documento: null, rg: null, contatos: [] })
    expect(b.trilhas[0]).toMatchObject({ partnerId: 'p1', event: 'ANONIMIZADO', userId: 'adm' })
    expect(b.registros[0]).toMatchObject({ tipo: 'TITULAR_ELIMINACAO', alvoId: 'p1' })
  })
})
