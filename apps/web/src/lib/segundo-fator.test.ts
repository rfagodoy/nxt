import { describe, it, expect } from 'vitest'
import { agruparSegredo, textoDosCodigos } from './segundo-fator'

describe('segundo fator na tela (S-08)', () => {
  it('agrupa a chave de 4 em 4, sem espaço sobrando no fim', () => {
    expect(agruparSegredo('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567')).toBe(
      'ABCD EFGH IJKL MNOP QRST UVWX YZ23 4567',
    )
    expect(agruparSegredo('ABCDEF')).toBe('ABCD EF')
  })

  it('o texto dos códigos tem um por linha e diz que cada um vale uma vez', () => {
    const t = textoDosCodigos(['aaaaa-bbbbb', 'ccccc-ddddd'], new Date(2026, 10, 29))
    expect(t).toContain('29/11/2026')
    expect(t).toContain('vale uma vez')
    expect(t.split('\n')).toContain('aaaaa-bbbbb')
    expect(t.split('\n')).toContain('ccccc-ddddd')
  })
})
