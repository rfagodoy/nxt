import { describe, expect, it } from 'vitest'
import {
  emPacotes,
  ehSha256,
  fotografia,
  fraseDosBloqueados,
  mudancasDaImportacao,
  planoDoDesfazer,
  sha256DoConteudo,
  type RegistroDoLote,
} from './lote-de-importacao'

describe('lote de importação', () => {
  it('pacotes de tamanho fixo', () => {
    expect(emPacotes(Array.from({ length: 250 }, (_, i) => i)).map((p) => p.length)).toEqual([
      100, 100, 50,
    ])
    expect(emPacotes([], 10)).toEqual([])
    expect(emPacotes([1, 2, 3], 0)).toEqual([[1], [2], [3]])
  })
  it('SHA-256 das linhas é estável e não depende da ordem das chaves', () => {
    const a = sha256DoConteudo([{ x: 1, y: 'b' }])
    expect(a).toBe(sha256DoConteudo([{ y: 'b', x: 1 }]))
    expect(a).not.toBe(sha256DoConteudo([{ x: 2, y: 'b' }]))
    expect(ehSha256(a)).toBe(true)
    expect(ehSha256('abc')).toBe(false)
  })
  it('fotografia só dos campos do lote, dinheiro em texto', () => {
    expect(
      fotografia({ numero: 'C-1', valorTotal: 10.5, outro: 'x' }, [
        'numero',
        'valorTotal',
        'titulo',
      ]),
    ).toEqual({ numero: 'C-1', valorTotal: '10.50', titulo: null })
  })
  it('antes/depois só do que mudou', () => {
    expect(
      mudancasDaImportacao(
        { titulo: 'A', moeda: 'BRL' },
        { titulo: 'B', moeda: 'BRL' },
        { titulo: 'Título' },
      ),
    ).toEqual([{ field: 'titulo', label: 'Título', before: 'A', after: 'B' }])
    expect(mudancasDaImportacao(null, { titulo: 'B' })).toEqual([
      { field: 'titulo', label: 'titulo', before: '—', after: 'B' },
    ])
  })
  it('plano do desfazer bloqueia o que mudou depois e desfaz do fim para o começo', () => {
    const v = new Date('2026-11-29T10:00:00Z')
    const reg = (linha: number, id: string): RegistroDoLote => ({
      linha,
      entidadeTipo: 'CONTRATO',
      entidadeId: id,
      acao: 'CRIAR',
      antes: null,
      depois: {},
      versaoDepois: v,
    })
    const atuais = new Map([
      ['a', { updatedAt: v, arquivadoEm: null }],
      ['b', { updatedAt: new Date('2026-11-29T11:00:00Z'), arquivadoEm: null }],
      ['c', { updatedAt: v, arquivadoEm: null }],
    ])
    const p = planoDoDesfazer([reg(2, 'a'), reg(3, 'b'), reg(4, 'c'), reg(5, 'sumiu')], atuais)
    expect(p.desfazer.map((r) => r.linha)).toEqual([4, 2])
    expect(p.bloqueados.map((r) => r.linha)).toEqual([3, 5])
    expect(fraseDosBloqueados(p.bloqueados)).toMatch(
      /2 registro\(s\) foram alterados depois dela \(linha 3, linha 5\)/,
    )
  })
})
