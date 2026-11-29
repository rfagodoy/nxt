import { describe, it, expect } from 'vitest'
import {
  applyQuery,
  colunaContem,
  computeStats,
  formasVisiveis,
  opMatch,
  rowText,
  type ListRow,
} from './list-query'
import type { CustomFieldMeta } from '../partners/custom-field-query'

const base: Omit<ListRow, 'id' | 'numero' | 'titulo' | 'situacao' | 'termino' | 'valor_total'> = {
  tipo: 'Serviços',
  parte_principal: 'ACME',
  inicio: '2026-01-01',
  documento: '',
  papel: '',
  data_assinatura: '',
  moeda: 'BRL',
  valor_parcela: 0,
  condicao_pagamento: '',
  objeto: [],
  contratante_nome: 'ACME LTDA',
  contratante_doc: '00.000.000/0001-00',
  contratada_nome: '',
  contratada_doc: '',
}
const row = (over: Partial<ListRow>): ListRow =>
  ({
    id: 'c1',
    numero: 'CCT_2026_0001',
    titulo: 'Contrato A',
    situacao: 'VIGENTE',
    termino: '2099-12-31',
    valor_total: 1000,
    ...base,
    ...over,
  }) as ListRow

const semCustom = {
  customMeta: new Map<string, CustomFieldMeta>(),
  customValues: new Map<string, Map<string, string>>(),
}

describe('rowText — situação compara pela EFETIVA', () => {
  it('VIGENTE com término no passado vira Vencido (código + rótulo)', () => {
    const r = row({ situacao: 'VIGENTE', termino: '2020-01-01' })
    expect(rowText(r, 'situacao')).toContain('VENCIDO')
    expect(rowText(r, 'situacao')).toContain('Vencido')
  })
  it('a coluna Partes abrange contratante e documento', () => {
    expect(rowText(row({}), 'parte_principal')).toContain('ACME LTDA')
    expect(rowText(row({}), 'parte_principal')).toContain('00.000.000/0001-00')
  })
})

describe('opMatch — números comparam como números', () => {
  it('gt numérico: 9 NÃO é maior que 10 (o client-side lexical errava isso)', () => {
    expect(opMatch('9', 'gt', '10')).toBe(false)
    expect(opMatch('1500', 'gt', '200')).toBe(true)
  })
  it('aceita vírgula decimal e milhar pt-BR', () => {
    expect(opMatch('1234.56', 'gte', '1.234,56')).toBe(true)
  })
  it('texto continua lexical/normalizado (sem acento, sem caixa)', () => {
    expect(opMatch('Serviços', 'eq', 'servicos')).toBe(true)
    expect(opMatch('ACME', 'notContains', 'zeta')).toBe(true)
  })
})

describe('applyQuery', () => {
  const rows = [
    row({
      id: 'a',
      numero: 'CCT_0001',
      titulo: 'Aluguel',
      valor_total: 500,
      situacao: 'VIGENTE',
      termino: '2099-01-01',
    }),
    row({
      id: 'b',
      numero: 'CCT_0002',
      titulo: 'Energia',
      valor_total: 1500,
      situacao: 'VIGENTE',
      termino: '2020-01-01',
    }), // efetivo: VENCIDO
    row({
      id: 'c',
      numero: 'CCT_0003',
      titulo: 'Suporte',
      valor_total: 900,
      situacao: 'CANCELADO',
    }),
  ]

  it('busca global encontra pelo rótulo da situação derivada ("vencido")', () => {
    const out = applyQuery(rows, { search: 'vencido', ...semCustom })
    expect(out.map((r) => r.id)).toEqual(['b'])
  })

  it('filtros E/OU sobre colunas nativas', () => {
    const e = applyQuery(rows, {
      filters: [
        { col: 'valor_total', op: 'gt', value: '600' },
        { col: 'titulo', op: 'contains', value: 'ener' },
      ],
      logic: 'AND',
      ...semCustom,
    })
    expect(e.map((r) => r.id)).toEqual(['b'])
    const ou = applyQuery(rows, {
      filters: [
        { col: 'valor_total', op: 'lt', value: '600' },
        { col: 'titulo', op: 'contains', value: 'suporte' },
      ],
      logic: 'OR',
      ...semCustom,
    })
    expect(ou.map((r) => r.id).sort()).toEqual(['a', 'c'])
  })

  it('ordena valor_total numericamente (900 < 1500)', () => {
    const out = applyQuery(rows, { sort: { col: 'valor_total', dir: 'desc' }, ...semCustom })
    expect(out.map((r) => r.valor_total)).toEqual([1500, 900, 500])
  })

  it('campo custom filtra e busca pelo RÓTULO exibido, não pelo código', () => {
    const meta = new Map<string, CustomFieldMeta>([
      [
        'f1',
        { type: 'select', options: [{ value: 'opt_a', label: 'Prioritário' }] } as CustomFieldMeta,
      ],
    ])
    const values = new Map([['a', new Map([['f1', 'opt_a']])]])
    const filtro = applyQuery(rows, {
      filters: [{ col: 'f1', op: 'eq', value: 'Prioritário' }],
      ...semCustom,
      customMeta: meta,
      customValues: values,
    })
    expect(filtro.map((r) => r.id)).toEqual(['a'])
    const busca = applyQuery(rows, {
      search: 'prioritario',
      ...semCustom,
      customMeta: meta,
      customValues: values,
    })
    expect(busca.map((r) => r.id)).toEqual(['a'])
  })
})

describe('computeStats', () => {
  it('conta pela situação efetiva (Vencido derivado entra em VENCIDO, não em VIGENTE)', () => {
    const s = computeStats([
      row({ id: 'a', situacao: 'VIGENTE', termino: '2099-01-01' }),
      row({ id: 'b', situacao: 'VIGENTE', termino: '2020-01-01' }),
      row({ id: 'c', situacao: 'CANCELADO' }),
    ])
    expect(s.total).toBe(3)
    expect(s.byEffective.VIGENTE).toBe(1)
    expect(s.byEffective.VENCIDO).toBe(1)
    expect(s.byEffective.CANCELADO).toBe(1)
  })
})

describe('filtro por situação (indicador clicado) e filtro na coluna', () => {
  const rows = [
    row({
      id: 'a',
      numero: 'CCT_0001',
      titulo: 'Aluguel',
      valor_total: 120000,
      situacao: 'VIGENTE',
      termino: '2099-01-01',
      inicio: '2026-03-15',
    }),
    row({
      id: 'b',
      numero: 'CCT_0002',
      titulo: 'Energia',
      valor_total: 1500,
      situacao: 'VIGENTE',
      termino: '2020-01-01',
    }), // efetivo: VENCIDO
    row({
      id: 'c',
      numero: 'CCT_0003',
      titulo: 'Suporte',
      valor_total: 900,
      situacao: 'CANCELADO',
    }),
  ]

  it('situação filtra pela EFETIVA — VENCIDO acha o vigente com término passado', () => {
    expect(applyQuery(rows, { ...semCustom, situacao: 'VENCIDO' }).map((r) => r.id)).toEqual(['b'])
    expect(applyQuery(rows, { ...semCustom, situacao: 'VIGENTE' }).map((r) => r.id)).toEqual(['a'])
  })

  it('a coluna casa com o que a pessoa VÊ: data dd/mm/aaaa e valor com milhar', () => {
    expect(
      applyQuery(rows, { ...semCustom, columnFilters: [{ col: 'inicio', value: '15/03' }] }).map(
        (r) => r.id,
      ),
    ).toEqual(['a'])
    expect(
      applyQuery(rows, {
        ...semCustom,
        columnFilters: [{ col: 'valor_total', value: '120.000' }],
      }).map((r) => r.id),
    ).toEqual(['a'])
    expect(
      applyQuery(rows, { ...semCustom, columnFilters: [{ col: 'situacao', value: 'vencid' }] }).map(
        (r) => r.id,
      ),
    ).toEqual(['b'])
  })

  it('filtro na coluna soma em E mesmo com condições avançadas em OU', () => {
    const out = applyQuery(rows, {
      ...semCustom,
      logic: 'OR',
      filters: [
        { col: 'titulo', op: 'eq', value: 'Aluguel' },
        { col: 'titulo', op: 'eq', value: 'Energia' },
      ],
      columnFilters: [{ col: 'numero', value: '0002' }],
    })
    expect(out.map((r) => r.id)).toEqual(['b'])
  })

  it('campo vazio não filtra; formas visíveis incluem a original', () => {
    expect(colunaContem('qualquer', '  ')).toBe(true)
    expect(formasVisiveis('2026-03-15')).toEqual(['2026-03-15', '15/03/2026'])
  })
})

/* ── E-01: ordenação estável, teto de página e leitura leve ─────────────────────── */
import { cabeNaLeituraLeve, linhaLeve, tamanhoDaPagina, TETO_DA_PAGINA } from './list-query'

describe('ordenação estável (desempate por id)', () => {
  const empatadas = [
    row({ id: 'b', numero: 'X' }),
    row({ id: 'a', numero: 'X' }),
    row({ id: 'c', numero: 'W' }),
  ]
  it('empate na coluna ordenada sai por id crescente, nas duas direções', () => {
    const asc = applyQuery(empatadas, { ...semCustom, sort: { col: 'numero', dir: 'asc' } })
    expect(asc.map((r) => r.id)).toEqual(['c', 'a', 'b'])
    const desc = applyQuery(empatadas, { ...semCustom, sort: { col: 'numero', dir: 'desc' } })
    expect(desc.map((r) => r.id)).toEqual(['a', 'b', 'c'])
  })
  it('empate em coluna numérica também desempata por id', () => {
    const rs = [row({ id: 'z', valor_total: 5 }), row({ id: 'y', valor_total: 5 })]
    expect(
      applyQuery(rs, { ...semCustom, sort: { col: 'valor_total', dir: 'desc' } }).map((r) => r.id),
    ).toEqual(['y', 'z'])
  })
})

describe('tamanhoDaPagina', () => {
  it('sem pedido usa o padrão; fora da faixa é cortado', () => {
    expect(tamanhoDaPagina(undefined, 25)).toBe(25)
    expect(tamanhoDaPagina(0, 25)).toBe(1)
    expect(tamanhoDaPagina(-5, 25)).toBe(1)
    expect(tamanhoDaPagina(10000, 25)).toBe(TETO_DA_PAGINA)
    expect(tamanhoDaPagina(40.7, 25)).toBe(40)
  })
  it('o teto é 1000', () => {
    expect(TETO_DA_PAGINA).toBe(1000)
  })
})

describe('cabeNaLeituraLeve', () => {
  it('sem nada, com situação ou com ordenação por coluna gravada: cabe', () => {
    expect(cabeNaLeituraLeve({})).toBe(true)
    expect(cabeNaLeituraLeve({ situacao: 'VIGENTE' })).toBe(true)
    expect(cabeNaLeituraLeve({ sort: { col: 'titulo', dir: 'asc' } })).toBe(true)
    expect(cabeNaLeituraLeve({ sort: { col: 'termino', dir: 'desc' } })).toBe(true)
    expect(cabeNaLeituraLeve({ filters: [{ col: 'titulo', op: 'contains', value: '  ' }] })).toBe(
      true,
    )
  })
  it('busca, filtro, filtro na coluna ou ordenação derivada/personalizada: não cabe', () => {
    expect(cabeNaLeituraLeve({ search: 'acme' })).toBe(false)
    expect(cabeNaLeituraLeve({ filters: [{ col: 'titulo', op: 'contains', value: 'x' }] })).toBe(
      false,
    )
    expect(cabeNaLeituraLeve({ columnFilters: [{ col: 'titulo', value: 'x' }] })).toBe(false)
    expect(cabeNaLeituraLeve({ sort: { col: 'valor_total', dir: 'asc' } })).toBe(false)
    expect(cabeNaLeituraLeve({ sort: { col: 'parte_principal', dir: 'asc' } })).toBe(false)
    expect(cabeNaLeituraLeve({ sort: { col: 'campo-personalizado', dir: 'asc' } })).toBe(false)
  })
})

describe('linhaLeve — mesmas colunas de ordenação e situação que a linha completa', () => {
  const aditivoTermino = {
    id: 'ad1',
    situacao: 'ATIVO',
    alteraTermino: true,
    novoTermino: '2030-06-30',
  }
  const registro = (over: Record<string, unknown>) => ({
    id: 'c1',
    numero: 'CTR-1',
    titulo: 'T',
    situacao: 'VIGENTE',
    inicioVigencia: '2026-01-01',
    terminoVigencia: '2026-12-31',
    dataAssinatura: null,
    moeda: 'BRL',
    condicaoPagamento: null,
    aditivos: [],
    renovacoes: [],
    ...over,
  })
  it('término vem do aditivo ativo', () => {
    expect(linhaLeve(registro({ aditivos: [aditivoTermino] })).termino).toBe('2030-06-30')
  })
  it('término e campos gravados ficam como no registro', () => {
    const l = linhaLeve(registro({}))
    expect(l).toMatchObject({
      id: 'c1',
      numero: 'CTR-1',
      titulo: 'T',
      inicio: '2026-01-01',
      termino: '2026-12-31',
      data_assinatura: '',
      moeda: 'BRL',
      condicao_pagamento: '',
    })
  })
  it('a ordem e os indicadores batem com os da linha completa', () => {
    const regs = [
      registro({ id: 'a', numero: 'N2', terminoVigencia: '2020-01-01' }),
      registro({ id: 'b', numero: 'N1', aditivos: [aditivoTermino] }),
      registro({ id: 'c', numero: 'N2', situacao: 'EM_CADASTRO' }),
      registro({ id: 'd', numero: 'N3', terminoVigencia: '2099-01-01' }),
    ]
    const leves = regs.map(linhaLeve)
    const completas = regs.map((r) =>
      row({ id: r.id, numero: r.numero, situacao: r.situacao, termino: linhaLeve(r).termino }),
    )
    for (const sort of [
      { col: 'numero', dir: 'asc' as const },
      { col: 'termino', dir: 'desc' as const },
      { col: 'situacao', dir: 'asc' as const },
    ]) {
      expect(applyQuery(leves, { ...semCustom, sort }).map((r) => r.id)).toEqual(
        applyQuery(completas, { ...semCustom, sort }).map((r) => r.id),
      )
    }
    expect(computeStats(leves)).toEqual(computeStats(completas))
    expect(applyQuery(leves, { ...semCustom, situacao: 'VENCIDO' }).map((r) => r.id)).toEqual(['a'])
  })
})
