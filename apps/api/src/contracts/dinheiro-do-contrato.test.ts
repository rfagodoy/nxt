import { describe, expect, it } from 'vitest'
import { validateSync } from 'class-validator'
import { dinheiroParaGravar, EhDinheiro } from './dinheiro-do-contrato'

describe('dinheiroParaGravar', () => {
  it('valor total e parcela viram texto decimal de 2 casas', () => {
    expect(dinheiroParaGravar({ valorTotal: 1234.5 })).toEqual({ valorTotal: '1234.50' })
    expect(dinheiroParaGravar({ valorTotal: '1234.567', valorParcela: 0.1 })).toEqual({
      valorTotal: '1234.57',
      valorParcela: '0.10',
    })
  })
  it('parcela vazia vira nula; total vazio vira zero', () => {
    expect(dinheiroParaGravar({ valorTotal: '', valorParcela: '' })).toEqual({
      valorTotal: '0.00',
      valorParcela: null,
    })
  })
  it('campo ausente continua ausente (PATCH parcial)', () => {
    expect(dinheiroParaGravar({ titulo: 'x' })).toEqual({ titulo: 'x' })
  })
  it('valores dos JSONs viram texto; a ausência de baixa continua nula', () => {
    const r = dinheiroParaGravar({
      pagamentos: [{ id: 'a', valorPrevisto: 10, valorPago: null }],
      aditivos: [{ id: 'b', novoValor: 5.5, novaParcela: null }],
      reajustesRealizados: [{ id: 'c', valorAnterior: 100, valorNovo: 104.62, percentual: 4.62 }],
      renovacoes: [{ id: 'd', valorPeriodo: 0.3 }],
    })
    expect(r.pagamentos).toEqual([{ id: 'a', valorPrevisto: '10.00', valorPago: null }])
    expect(r.aditivos).toEqual([{ id: 'b', novoValor: '5.50', novaParcela: null }])
    expect(r.reajustesRealizados).toEqual([
      { id: 'c', valorAnterior: '100.00', valorNovo: '104.62', percentual: 4.62 },
    ])
    expect(r.renovacoes).toEqual([{ id: 'd', valorPeriodo: '0.30' }])
  })
})

describe('EhDinheiro', () => {
  class Dto {
    @EhDinheiro() valor: unknown
  }
  const erros = (valor: unknown) => validateSync(Object.assign(new Dto(), { valor })).length
  it('aceita número e texto decimal com ponto', () => {
    expect(erros(10)).toBe(0)
    expect(erros('1234.56')).toBe(0)
  })
  it('recusa vírgula, texto e infinito', () => {
    expect(erros('1.234,56')).toBe(1)
    expect(erros('abc')).toBe(1)
    expect(erros(Infinity)).toBe(1)
  })
})
