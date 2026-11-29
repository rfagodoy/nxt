import { describe, it, expect } from 'vitest'
import { BadRequestException } from '@nestjs/common'
import { planoDeRetencao, dadosAnonimizados, validarPrazos, SEM_PRAZOS } from './retencao'
import { RetencaoService } from './retencao.service'
import { RegistroLgpdService } from './registro-lgpd.service'

const AGORA = new Date('2026-11-29T12:00:00Z')
const DIA = 24 * 60 * 60_000

describe('planoDeRetencao', () => {
  it('sem prazo: não configurado, nada a fazer', () => {
    expect(planoDeRetencao(SEM_PRAZOS, AGORA)).toEqual({
      configurado: false,
      parceiros: null,
      trilha: null,
      anexos: null,
    })
  })
  it('com prazo de parceiro: limite = agora − X dias; os outros continuam desligados', () => {
    const p = planoDeRetencao({ ...SEM_PRAZOS, parceiroInativoDias: 30 }, AGORA)
    expect(p.configurado).toBe(true)
    expect(p.parceiros?.getTime()).toBe(AGORA.getTime() - 30 * DIA)
    expect(p.trilha).toBeNull()
    expect(p.anexos).toBeNull()
  })
})

describe('validarPrazos', () => {
  it.each([[0], [-1], [1.5], [36501]])('recusa %s', (n) =>
    expect(validarPrazos({ ...SEM_PRAZOS, trilhaDias: n })).toMatch(/dias/),
  )
  it('aceita vazio e inteiros positivos', () => {
    expect(validarPrazos(SEM_PRAZOS)).toBeNull()
    expect(validarPrazos({ parceiroInativoDias: 1825, trilhaDias: 3650, anexosDias: 1 })).toBeNull()
  })
})

describe('dadosAnonimizados', () => {
  it('PF perde nome, documento, RG, nascimento e as listas', () => {
    const d = dadosAnonimizados({ id: 'abc123456789', categoria: 'PF_BR' }, AGORA)
    expect(d).toMatchObject({
      razaoSocial: 'Titular anonimizado 456789',
      nomeFantasia: null,
      documento: null,
      rg: null,
      orgaoExpedidor: null,
      dataNascimento: null,
      contatos: [],
      enderecos: [],
      bancos: [],
      socios: [],
      anonimizadoEm: AGORA,
    })
  })
  it('PJ mantém CNPJ e razão social; perde contatos, endereços, bancos e sócios', () => {
    const d = dadosAnonimizados({ id: 'x', categoria: 'PJ_BR' }, AGORA)
    expect(d).not.toHaveProperty('documento')
    expect(d).not.toHaveProperty('razaoSocial')
    expect(d).toMatchObject({ contatos: [], socios: [], anonimizadoEm: AGORA })
  })
})

/* Banco falso com o necessário para a rotina. */
function bancoFalso(
  prazos: Record<string, unknown> | null,
  parceiros: Array<Record<string, unknown>> = [],
  contratos: Array<Record<string, unknown>> = [],
) {
  const registros: Array<Record<string, unknown>> = []
  const atualizados: Array<{ id: string; data: Record<string, unknown> }> = []
  const trilhas: Array<Record<string, unknown>> = []
  const buscas: unknown[] = []
  const db = {
    retencaoLgpd: {
      findUnique: async () => prazos,
      upsert: async ({ create }: { create: Record<string, unknown> }) => create,
    },
    partner: {
      findMany: async (args: unknown) => {
        buscas.push(args)
        return parceiros
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        atualizados.push({ id: where.id, data })
        return data
      },
    },
    partnerAuditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        trilhas.push(data)
        return data
      },
      count: async () => 7,
    },
    contractAuditLog: { count: async () => 3 },
    processAuditLog: { count: async () => 2 },
    /* contagem das trilhas por organização: as trilhas não têm FK (L-06), o serviço cruza
       com o cadastro em SQL. 7 de parceiro, 3 de contrato, 2 de workflow. */
    $queryRaw: async (partes: TemplateStringsArray) => {
      const sql = partes.join('?')
      return [
        { n: sql.includes('partner_audit_logs') ? 7 : sql.includes('contract_audit_logs') ? 3 : 2 },
      ]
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
  const s = new RetencaoService(prisma as never, new RegistroLgpdService(prisma as never))
  return { s, registros, atualizados, trilhas, buscas }
}

const rotina = { id: null, nome: 'Rotina de retenção' }

describe('RetencaoService.executar', () => {
  it('sem prazo configurado: não altera nada e registra que não fez nada', async () => {
    const b = bancoFalso(null, [{ id: 'p1', categoria: 'PF_BR' }])
    const r = await b.s.executar('o1', rotina, AGORA)
    expect(r.configurado).toBe(false)
    expect(b.atualizados).toHaveLength(0)
    expect(b.buscas).toHaveLength(0)
    expect(b.registros).toHaveLength(1)
    expect(b.registros[0]).toMatchObject({
      tipo: 'RETENCAO_EXECUCAO',
      alvoTipo: 'SISTEMA',
      autorId: null,
    })
    expect(JSON.parse(String(b.registros[0].detalhe))).toMatchObject({ configurado: false })
  })

  it('com prazo: anonimiza parceiro inativo antigo, grava ANONIMIZADO na trilha e só conta as linhas para o DBA', async () => {
    const b = bancoFalso(
      { organizationId: 'o1', parceiroInativoDias: 30, trilhaDias: 3650, anexosDias: null },
      [
        { id: 'p1', categoria: 'PF_BR' },
        { id: 'p2', categoria: 'PJ_BR' },
      ],
      [{ id: 'c1', situacao: 'ATIVO', partes: '[{"ref_id":"p2"}]' }],
    )
    const r = await b.s.executar('o1', rotina, AGORA)
    expect(b.buscas[0]).toMatchObject({
      where: {
        organizationId: 'o1',
        anonimizadoEm: null,
        updatedAt: { lt: new Date(AGORA.getTime() - 30 * DIA) },
      },
    })
    expect(b.atualizados.map((a) => a.id)).toEqual(['p1']) // p2 tem contrato em andamento
    expect(b.trilhas[0]).toMatchObject({ partnerId: 'p1', event: 'ANONIMIZADO', userId: null })
    expect(r).toMatchObject({
      configurado: true,
      parceirosAnonimizados: 1,
      parceirosMantidosPorContrato: 1,
      trilhaParaODba: 12,
    })
    const detalhe = JSON.parse(String(b.registros.at(-1)?.detalhe))
    expect(JSON.stringify(detalhe)).not.toMatch(/p1|PF_BR/) // registro sem dado do titular
  })
})

describe('RetencaoService.salvar', () => {
  it('prazo inválido: recusa sem gravar', async () => {
    const b = bancoFalso(null)
    await expect(
      b.s.salvar('o1', { ...SEM_PRAZOS, parceiroInativoDias: 0 }, rotina),
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(b.registros).toHaveLength(0)
  })
  it('grava e registra o antes e o depois', async () => {
    const b = bancoFalso(null)
    await b.s.salvar('o1', { ...SEM_PRAZOS, trilhaDias: 3650 }, { id: 'adm', nome: 'Admin' })
    expect(b.registros[0]).toMatchObject({ tipo: 'RETENCAO_CONFIGURADA', autorId: 'adm' })
    expect(JSON.parse(String(b.registros[0].detalhe))).toEqual({
      antes: SEM_PRAZOS,
      depois: { ...SEM_PRAZOS, trilhaDias: 3650 },
    })
  })
})
