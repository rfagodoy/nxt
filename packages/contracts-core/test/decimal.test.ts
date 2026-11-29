import { describe, it, expect } from 'vitest'
import {
  decimal,
  somar,
  subtrair,
  multiplicar,
  aplicarPercentual,
  arredondar,
  textoDecimal,
  textoDinheiro,
  numeroDecimal,
  centavos,
  ehTextoDecimal,
} from '../src/decimal'
import {
  somaLancamentos,
  somaLancamentosPagos,
  valorVigente,
  lancDesvio,
  consumo,
} from '../src/derive'
import { aplicarReajuste, pagasAlcancadas } from '../src/reajuste'
import { contractToPayload, emptyContractForm } from '../src/form'

describe('decimal exato', () => {
  it('0.1 + 0.2 = 0.30, em texto ou em número', () => {
    expect(textoDinheiro(somar('0.1', '0.2'))).toBe('0.30')
    expect(textoDinheiro(somar(0.1, 0.2))).toBe('0.30')
    expect(numeroDecimal(somar(0.1, 0.2))).toBe(0.3)
  })
  it('reajuste de 4,62% sobre 1.234,56', () => {
    expect(textoDinheiro(aplicarPercentual('1234.56', '4.62'))).toBe('1291.60')
  })
  it('arredonda meio para longe do zero', () => {
    expect(textoDinheiro(arredondar('2.345'))).toBe('2.35')
    expect(textoDinheiro(arredondar('-2.345'))).toBe('-2.35')
    expect(textoDinheiro('2.344')).toBe('2.34')
  })
  it('lê o objeto Decimal do Prisma, número antigo e texto novo', () => {
    expect(numeroDecimal({ toString: () => '10.5' })).toBe(10.5)
    expect(numeroDecimal(100.5)).toBe(100.5)
    expect(numeroDecimal('100.50')).toBe(100.5)
  })
  it('inválido ou ausente vale zero', () => {
    for (const x of ['abc', null, undefined, NaN, Infinity, {}, '']) expect(decimal(x)).toBe(0n)
    expect(numeroDecimal('1,5')).toBe(1) // como o parseFloat de antes
    expect(numeroDecimal('12abc')).toBe(12)
  })
  it('notação científica', () => {
    expect(textoDecimal('1e3')).toBe('1000.00')
    expect(textoDecimal('1.5e-2', 4)).toBe('0.0150')
  })
  it('valor grande sem perder centavo', () => {
    expect(numeroDecimal('99999999999999.99')).toBe(99999999999999.99)
    expect(textoDinheiro(somar('99999999999999.98', '0.01'))).toBe('99999999999999.99')
  })
  it('subtrair, multiplicar e centavos', () => {
    expect(textoDinheiro(subtrair('10', '0.01'))).toBe('9.99')
    expect(textoDecimal(multiplicar('3.333', '3'), 3)).toBe('9.999')
    expect(centavos('1.005')).toBe(1.01)
  })
  it('ehTextoDecimal', () => {
    expect(ehTextoDecimal('12.30')).toBe(true)
    expect(ehTextoDecimal('12,30')).toBe(false)
    expect(ehTextoDecimal(12)).toBe(false)
  })
})

describe('regras do contrato somam em decimal', () => {
  it('três parcelas de 0,10 somam 0,30 exato', () => {
    const l = (id: string) => ({ id, valorPrevisto: 0.1, valorPago: 0.1 })
    expect(somaLancamentos([l('a'), l('b'), l('c')])).toBe(0.3)
    expect(somaLancamentosPagos([l('a'), l('b'), l('c')])).toBe(0.3)
  })
  it('JSON antigo (número) e novo (texto) somam igual', () => {
    expect(
      somaLancamentosPagos([
        { id: 'a', valorPrevisto: 100.5, valorPago: 100.5 },
        { id: 'b', valorPrevisto: '100.50', valorPago: '100.50' },
      ]),
    ).toBe(201)
  })
  it('valor vigente com aditivos em centavos quebrados', () => {
    expect(
      valorVigente({ valorTotal: '0.1', aditivos: [{ alteraValor: true, novoValor: '0.2' }] }),
    ).toBe(0.3)
  })
  it('valorTotal vindo como Decimal do Prisma', () => {
    expect(valorVigente({ valorTotal: { toString: () => '1500.25' } as never })).toBe(1500.25)
  })
  it('desvio e consumo', () => {
    expect(lancDesvio({ id: 'a', valorPrevisto: '0.3', valorPago: '0.1' })).toBe(-0.2)
    expect(
      consumo({
        pagamentos: [
          { id: 'a', valorPago: 0.1 },
          { id: 'b', valorPago: 0.2 },
        ],
      }),
    ).toBe(0.3)
  })
  it('reajuste calcula o fato em decimal (a gravação vira texto na borda)', () => {
    const r = aplicarReajuste(
      { valorTotal: '1234.56' },
      { id: 'r', reajusteId: 'x', competencia: '2026-01', percentual: 4.62, base: 'total' },
    )
    expect(r.reajuste.valorAnterior).toBe(1234.56)
    expect(r.reajuste.valorNovo).toBe(1291.6)
  })
  it('reajuste de parcela com cronograma: total fecha com a soma das parcelas', () => {
    const c = {
      valorTotal: '0.30',
      valorParcela: '0.10',
      natureza: 'DESPESA',
      pagamentos: ['a', 'b', 'c'].map((id, i) => ({
        id,
        vencimento: `2026-0${i + 2}-01`,
        valorPrevisto: '0.10',
      })),
    }
    const r = aplicarReajuste(c, {
      id: 'r',
      reajusteId: 'x',
      competencia: '2026-01',
      percentual: 50,
      base: 'parcela',
    })
    expect(r.reajuste.valorNovo).toBe(0.45)
  })
  it('diferença das parcelas pagas alcançadas', () => {
    const c = {
      pagamentos: [{ id: 'a', vencimento: '2026-02-01', valorPrevisto: '0.10', valorPago: '0.10' }],
    }
    expect(pagasAlcancadas(c, '2026-01', 10)).toEqual({ quantidade: 1, diferenca: 0.01 })
  })
})

describe('contractToPayload grava dinheiro como texto decimal', () => {
  it('valor total, parcela e lançamentos', () => {
    const v = {
      ...emptyContractForm(),
      natureza: 'DESPESA',
      valorTotal: '1234.5',
      valorParcela: '',
      pagamentos: [
        {
          id: 'p',
          vencimento: '2026-01-01',
          data: '',
          valorPrevisto: '10',
          valorPago: '',
          forma: '',
          documento: '',
          observacao: '',
          reajustavel: true,
          comprovante_nome: '',
          comprovante_key: '',
        },
      ],
    }
    const p = contractToPayload(v as never) as Record<string, unknown>
    expect(p.valorTotal).toBe('1234.50')
    expect(p.valorParcela).toBe('0.00')
    const pg = (p.pagamentos as Array<Record<string, unknown>>)[0]
    expect(pg.valorPrevisto).toBe('10.00')
    expect(pg.valorPago).toBeNull()
  })
})
