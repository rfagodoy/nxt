import { describe, expect, it } from 'vitest'
import { avisoDeTamanho, TETO_PLANILHA } from './teto-planilha'

describe('avisoDeTamanho (S-39c)', () => {
  it('dentro do teto: sem aviso', () => {
    expect(avisoDeTamanho(1024)).toBeNull()
    expect(avisoDeTamanho(TETO_PLANILHA)).toBeNull()
  })
  it('acima do teto: frase com o limite, antes de abrir o arquivo', () => {
    expect(avisoDeTamanho(TETO_PLANILHA + 1)).toBe(
      'A planilha passa de 10 MB. Divida o arquivo em partes menores e importe uma de cada vez.',
    )
  })
})
