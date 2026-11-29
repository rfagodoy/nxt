import { describe, it, expect, vi } from 'vitest'
import { buscarTodasAsPaginas } from './buscar-todas-as-paginas'

const fonte = (total: number) =>
  vi.fn(async (pagina: number, tamanho: number) => {
    const inicio = (pagina - 1) * tamanho
    const rows = Array.from(
      { length: Math.max(0, Math.min(tamanho, total - inicio)) },
      (_, i) => inicio + i,
    )
    return { rows, total }
  })

describe('buscarTodasAsPaginas (exportação com teto de página no servidor)', () => {
  it('junta as páginas até o total', async () => {
    const buscar = fonte(2500)
    const tudo = await buscarTodasAsPaginas(buscar, 1000)
    expect(tudo).toHaveLength(2500)
    expect(tudo?.[2499]).toBe(2499)
    expect(buscar).toHaveBeenCalledTimes(3)
    expect(buscar.mock.calls.map((c) => c[0])).toEqual([1, 2, 3])
  })
  it('recorte vazio: uma chamada e lista vazia', async () => {
    const buscar = fonte(0)
    expect(await buscarTodasAsPaginas(buscar, 1000)).toEqual([])
    expect(buscar).toHaveBeenCalledTimes(1)
  })
  it('respeita o máximo (a planilha não passa de 10.000 linhas, como antes)', async () => {
    const tudo = await buscarTodasAsPaginas(fonte(25000), 1000, 10000)
    expect(tudo).toHaveLength(10000)
  })
  it('falha em qualquer página devolve null (não exporta pela metade)', async () => {
    let n = 0
    const buscar = async () => (++n === 2 ? null : { rows: [1], total: 3 })
    expect(await buscarTodasAsPaginas(buscar, 1)).toBeNull()
  })
  it('página vazia antes do total encerra (o total mudou no meio)', async () => {
    const buscar = vi.fn(async (p: number) => ({ rows: p === 1 ? [1, 2] : [], total: 10 }))
    expect(await buscarTodasAsPaginas(buscar, 2)).toEqual([1, 2])
    expect(buscar).toHaveBeenCalledTimes(2)
  })
})
