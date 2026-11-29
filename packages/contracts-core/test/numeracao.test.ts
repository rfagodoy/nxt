import { describe, it, expect } from 'vitest'
import {
  DEFAULT_NUMBERING,
  formatNumero,
  previewNumero,
  proximaSeq,
  type NumberingCfg,
} from '../src/numeracao'

const base: NumberingCfg = {
  modo: 'AUTO',
  prefixo: 'CTR',
  separador: '-',
  incluirAno: true,
  digitos: 4,
  sufixo: '',
  inicio: 1,
}

describe('formatNumero', () => {
  it('prefixo, ano e sequência com zeros à esquerda', () => {
    expect(formatNumero(base, 7, 2026)).toBe('CTR-2026-0007')
  })
  it('sem ano e com sufixo', () => {
    expect(formatNumero({ ...base, incluirAno: false, sufixo: 'A' }, 7, 2026)).toBe('CTR-0007-A')
  })
  it('sem dígitos mínimos e sem prefixo', () => {
    expect(formatNumero({ ...base, prefixo: '', digitos: 0 }, 12, 2026)).toBe('2026-12')
  })
  it('sequência negativa vira zero', () => {
    expect(formatNumero(base, -3, 2026)).toBe('CTR-2026-0000')
  })
})

describe('proximaSeq e previewNumero', () => {
  it('com ano e contador de outro ano, reinicia no início', () => {
    expect(proximaSeq({ ...base, inicio: 5, proximo: 40, ano: 2025 }, 2026)).toBe(5)
  })
  it('no mesmo ano, segue o contador vivo', () => {
    expect(proximaSeq({ ...base, proximo: 40, ano: 2026 }, 2026)).toBe(40)
  })
  it('sem ano no número, o contador nunca reinicia', () => {
    expect(proximaSeq({ ...base, incluirAno: false, proximo: 40, ano: 2020 }, 2026)).toBe(40)
  })
  it('preview = número da próxima sequência', () => {
    expect(previewNumero({ ...base, proximo: 3, ano: 2026 }, 2026)).toBe('CTR-2026-0003')
  })
  it('o padrão é manual (comportamento de antes da numeração automática)', () => {
    expect(DEFAULT_NUMBERING.modo).toBe('MANUAL')
  })
})
