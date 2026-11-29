import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { coresDosTemas, razaoDeContraste } from './contraste'
import { TEMAS } from './temas'

describe('razaoDeContraste (WCAG 2.x)', () => {
  it('preto no branco é 21:1; mesma cor é 1:1', () => {
    expect(razaoDeContraste('#000000', '#FFFFFF')).toBeCloseTo(21, 1)
    expect(razaoDeContraste('0 0% 100%', '#FFFFFF')).toBeCloseTo(1, 2)
  })
  it('aceita trinca HSL, trinca RGB, hsl() e #hex, em qualquer ordem', () => {
    expect(razaoDeContraste('0 0% 0%', '255 255 255')).toBeCloseTo(21, 1)
    expect(razaoDeContraste('hsl(0 0% 100%)', '#000000')).toBeCloseTo(21, 1)
  })
})

/* Pares de texto sobre fundo que todo tema precisa passar no AA (4,5:1, texto normal). */
const PARES: Array<[texto: string, fundo: string]> = [
  ['foreground', 'background'],
  ['foreground', 'card'],
  ['muted-foreground', 'background'],
  ['muted-foreground', 'card'],
  ['primary-foreground', 'primary'],
  ['destructive-foreground', 'destructive'],
  ['acao-tinta', 'acao'],
]

/* Exceções conhecidas, com o mínimo que ainda se exige e o motivo. Cada uma está no
   registro de riscos residuais (SECURITY.md) até a decisão do PO. */
const EXCECOES: Record<string, { minimo: number; motivo: string }> = {
  'nxt-claro:primary-foreground/primary': {
    minimo: 3,
    motivo:
      'verde da marca (Emerald) com texto branco: 3,48:1 — passa só para texto grande e componentes (AA 1.4.11); trocar o tom é decisão de identidade visual',
  },
  'nxt-claro:acao-tinta/acao': { minimo: 3, motivo: 'mesmo verde da marca usado como cor de ação' },
}

describe('contraste dos 8 temas (F-09)', () => {
  const css = readFileSync(join(__dirname, '..', 'app', 'globals.css'), 'utf8')
  const temas = coresDosTemas(css, TEMAS)
  it('acha as cores de todos os temas', () => {
    expect(Object.keys(temas).sort()).toEqual(TEMAS.map((t) => t.id).sort())
    for (const t of TEMAS) expect(temas[t.id].background, t.id).toBeTruthy()
  })
  const casos = TEMAS.flatMap((t) => PARES.map(([texto, fundo]) => ({ tema: t.id, texto, fundo })))
  it.each(casos)('$tema: $texto sobre $fundo', ({ tema, texto, fundo }) => {
    const cores = temas[tema]
    const minimo = EXCECOES[`${tema}:${texto}/${fundo}`]?.minimo ?? 4.5
    expect(razaoDeContraste(cores[texto], cores[fundo])).toBeGreaterThanOrEqual(minimo)
  })
})
