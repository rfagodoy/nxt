import { describe, it, expect, vi } from 'vitest'
import { PartnersController } from './partners.controller'
import { PartnersService, buildWhere } from './partners.service'
import { OCULTO, SOMENTE_PJ } from '../lgpd/dados-pessoais'
import type { CurrentUserData } from '../auth/current-user.decorator'

/* P-03/P-09: a máscara vale no SERVIDOR, em todas as saídas de parceiros — leitura, lista
   (e a exportação, que é a lista com página grande), histórico, filtro, busca, ordenação
   e a resposta da gravação. Dados sintéticos. */

const PF = {
  id: 'p1',
  organizationId: 'o1',
  categoria: 'PF_BR',
  status: 'ATIVO',
  razaoSocial: 'Fulano de Teste',
  documento: '11122233344',
  nomeFantasia: null,
  ie: null,
  im: null,
  rg: '1234567',
  orgaoExpedidor: 'SSP',
  dataNascimento: '1990-01-31',
  dataAbertura: null,
  naturezaJuridica: null,
  cnaePrincipal: null,
  cnaesSecundarios: [],
  paisOrigem: 'Brasil',
  contatos: [{ id: 'c1', nome: 'Fulano', email: 'fulano@exemplo.invalid', telefone: '1100000000' }],
  enderecos: [{ id: 'e1', cidade: 'Cidade Teste', estado: 'SP' }],
  bancos: [{ id: 'b1', banco: '000', conta: '123' }],
  socios: [],
}
const TRILHA = [
  {
    id: 'l1',
    partnerId: 'p1',
    event: 'ALTERADO',
    user: 'Ana',
    userId: null,
    motivo: null,
    createdAt: new Date(),
    changes: [{ field: 'rg', label: 'RG', before: '—', after: '1234567' }],
  },
]

const comum: CurrentUserData = { sub: 'u1', name: 'Comum', roles: ['user'] }
const admin: CurrentUserData = { sub: 'u0', name: 'Admin', roles: ['admin'] }

function montar(pode: boolean) {
  const service = {
    findAll: vi.fn(async () => [PF]),
    findOne: vi.fn(async () => PF),
    getAuditLogs: vi.fn(async () => TRILHA),
    query: vi.fn(async () => ({ rows: [], total: 0, stats: {} })),
    create: vi.fn(async () => PF),
    update: vi.fn(async () => PF),
  }
  const conferencia = {
    conferir: vi.fn(async () => undefined),
    registro: vi.fn(async () => ({ categoria: 'PF_BR' })),
  }
  const screens = { putValues: vi.fn() }
  const permissao = { podeVer: vi.fn(async () => pode) }
  const ctrl = new PartnersController(service as never, screens as never, permissao as never)
  return { ctrl, service, conferencia, permissao }
}

describe('PartnersController — saídas com dados pessoais', () => {
  it('sem permissão: leitura e lista chegam com (oculto)', async () => {
    const { ctrl } = montar(false)
    const um = (await ctrl.findOne('p1', 'o1', comum)) as Record<string, unknown>
    expect(um.documento).toBe(OCULTO)
    expect(um.rg).toBe(OCULTO)
    expect(um.dadosPessoaisOcultos).toBe(true)
    const todos = (await ctrl.findAll('o1', comum)) as Array<Record<string, unknown>>
    expect(todos[0].dataNascimento).toBe(OCULTO)
    expect((todos[0].contatos as Array<Record<string, string>>)[0].email).toBe(OCULTO)
  })

  it('sem permissão: histórico com (oculto)', async () => {
    const { ctrl } = montar(false)
    const [l] = (await ctrl.audit('p1', 'o1', comum)) as unknown as Array<{
      changes: Array<{ after: string }>
    }>
    expect(l.changes[0].after).toBe(OCULTO)
  })

  it('com permissão: tudo em claro', async () => {
    const { ctrl } = montar(true)
    expect(((await ctrl.findOne('p1', 'o1', admin)) as Record<string, unknown>).documento).toBe(
      '11122233344',
    )
    const [l] = (await ctrl.audit('p1', 'o1', admin)) as unknown as Array<{
      changes: Array<{ after: string }>
    }>
    expect(l.changes[0].after).toBe('1234567')
  })

  it('a lista avisa o service para ocultar (e a exportação usa a mesma rota)', async () => {
    const { ctrl, service } = montar(false)
    await ctrl.query({ page: 1, pageSize: 10000 } as never, 'o1', comum)
    expect(service.query).toHaveBeenCalledWith(expect.anything(), 'o1', {
      ocultarDadosPessoais: true,
    })
    const b = montar(true)
    await b.ctrl.query({} as never, 'o1', admin)
    expect(b.service.query).toHaveBeenCalledWith(expect.anything(), 'o1', {
      ocultarDadosPessoais: false,
    })
  })

  it('sem permissão: a gravação não leva os dados pessoais e a resposta vem mascarada', async () => {
    const { ctrl, service } = montar(false)
    const dto = {
      razaoSocial: 'Novo',
      categoria: 'PF_BR',
      documento: OCULTO,
      rg: OCULTO,
      contatos: [{ email: OCULTO }],
    }
    const r = (await ctrl.update('p1', dto as never, 'o1', comum, {})) as Record<string, unknown>
    const enviado = (service.update.mock.calls[0] as unknown[])[1] as Record<string, unknown>
    expect(enviado).toEqual({ razaoSocial: 'Novo', categoria: 'PF_BR' })
    // a conferência da tela agora roda no service (S-22), sobre o mesmo pedido já sem dados pessoais
    expect(r.documento).toBe(OCULTO)
  })

  it('com permissão: a gravação vai inteira', async () => {
    const { ctrl, service } = montar(true)
    await ctrl.update('p1', { rg: '999' } as never, 'o1', admin, {})
    expect((service.update.mock.calls[0] as unknown[])[1]).toEqual({ rg: '999' })
  })
})

describe('buildWhere — busca e filtro de documento sem permissão', () => {
  const ramoDocumento = (w: unknown) => JSON.stringify(w)

  it('a busca só casa documento de PJ; o nome continua livre', () => {
    const w = buildWhere('o1', '123', undefined, 'AND', [], [], true) as {
      AND: Array<{ OR: unknown[] }>
    }
    const or = w.AND[0].OR
    expect(or).toContainEqual({ razaoSocial: { contains: '123' } })
    expect(or).toContainEqual({ AND: [{ documento: { contains: '123' } }, SOMENTE_PJ] })
    expect(or).not.toContainEqual({ documento: { contains: '123' } })
  })

  it('o filtro de identificador só alcança PJ', () => {
    const w = buildWhere(
      'o1',
      undefined,
      [{ col: 'identificador', op: 'startsWith', value: '111' }],
      'AND',
      [],
      [],
      true,
    )
    expect(ramoDocumento(w)).toContain(
      JSON.stringify({ AND: [{ documento: { startsWith: '111' } }, SOMENTE_PJ] }),
    )
  })

  it('com permissão, nada muda', () => {
    const w = buildWhere('o1', '123', [{ col: 'identificador', op: 'eq', value: '1' }], 'AND') as {
      AND: Array<{ OR?: unknown[] }>
    }
    expect(w.AND[0].OR).toContainEqual({ documento: { contains: '123' } })
    expect(ramoDocumento(w)).not.toContain('startsWith":"PJ')
  })
})

describe('PartnersService.query — linhas da lista', () => {
  function prismaFalso() {
    const chamadas: unknown[] = []
    return {
      chamadas,
      $transaction: (ops: Array<Promise<unknown>>) => Promise.all(ops),
      partner: {
        count: async () => 1,
        findMany: async (args: unknown) => {
          chamadas.push(args)
          return [PF]
        },
      },
      naturezaJuridica: { findMany: async () => [] },
      cnae: { findMany: async () => [] },
      screenField: { findMany: async () => [] },
      screenFieldValue: { findMany: async () => [] },
      $queryRawUnsafe: async () => {
        throw new Error('filtro de dado pessoal não deveria chegar ao banco')
      },
    }
  }

  it('sem permissão: identificador, cidade, contato, e-mail e RG vêm (oculto)', async () => {
    const p = prismaFalso()
    const s = new PartnersService(p as never)
    const { rows } = await s.query(
      { filters: [{ col: 'cidade', op: 'eq', value: 'X' }] } as never,
      'o1',
      { ocultarDadosPessoais: true },
    )
    expect(rows[0]).toMatchObject({
      nome: 'Fulano de Teste',
      identificador: OCULTO,
      cidade: OCULTO,
      contato: OCULTO,
      email: OCULTO,
      rg: OCULTO,
    })
  })

  it('sem permissão: ordenar por identificador cai na ordenação padrão', async () => {
    const p = prismaFalso()
    await new PartnersService(p as never).query(
      { sort: { col: 'identificador', dir: 'asc' } } as never,
      'o1',
      { ocultarDadosPessoais: true },
    )
    // ordenação padrão + desempate por id (E-01)
    expect(p.chamadas[0]).toMatchObject({ orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] })
  })

  it('com permissão: linhas em claro', async () => {
    const p = prismaFalso()
    const { rows } = await new PartnersService(p as never).query({} as never, 'o1')
    expect(rows[0]).toMatchObject({
      identificador: '11122233344',
      cidade: 'Cidade Teste',
      email: 'fulano@exemplo.invalid',
    })
  })
})
