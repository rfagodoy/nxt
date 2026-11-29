import { describe, it, expect } from 'vitest'
import { compararValoresDaLista, ordemDaLista } from './ordem-da-lista'

const CAMPOS = { nome: 'razaoSocial', status: 'status' }

describe('ordemDaLista (E-01: ordenação estável no banco)', () => {
  it('sem ordenação: mais novos primeiro, desempate por id', () => {
    expect(ordemDaLista(undefined, CAMPOS)).toEqual([{ createdAt: 'desc' }, { id: 'asc' }])
  })
  it('coluna conhecida na direção pedida, desempate por id', () => {
    expect(ordemDaLista({ col: 'nome', dir: 'desc' }, CAMPOS)).toEqual([
      { razaoSocial: 'desc' },
      { id: 'asc' },
    ])
  })
  it('coluna desconhecida cai no padrão', () => {
    expect(ordemDaLista({ col: 'inventada', dir: 'asc' }, CAMPOS)).toEqual([
      { createdAt: 'desc' },
      { id: 'asc' },
    ])
  })
})

describe('compararValoresDaLista (ordenação por campo personalizado, em memória)', () => {
  const ordenar = (itens: Array<[string, string]>, dir: 'asc' | 'desc') =>
    [...itens].sort((a, b) => compararValoresDaLista(a[1], b[1], a[0], b[0], dir)).map((x) => x[0])
  it('empate desempata por id nas duas direções', () => {
    expect(
      ordenar(
        [
          ['b', 'X'],
          ['a', 'X'],
          ['c', 'W'],
        ],
        'asc',
      ),
    ).toEqual(['c', 'a', 'b'])
    expect(
      ordenar(
        [
          ['b', 'X'],
          ['a', 'X'],
          ['c', 'W'],
        ],
        'desc',
      ),
    ).toEqual(['a', 'b', 'c'])
  })
  it('vazios sempre por último, desempatados por id', () => {
    expect(
      ordenar(
        [
          ['z', ''],
          ['y', ''],
          ['x', 'A'],
        ],
        'desc',
      ),
    ).toEqual(['x', 'y', 'z'])
  })
  it('compara número dentro do texto (2 antes de 10)', () => {
    expect(
      ordenar(
        [
          ['a', 'Item 10'],
          ['b', 'Item 2'],
        ],
        'asc',
      ),
    ).toEqual(['b', 'a'])
  })
})
