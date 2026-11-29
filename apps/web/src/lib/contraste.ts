/* Contraste de cor pela fórmula da WCAG 2.x (aderência F-09, 29/11/2026).
 * Usado no teste que confere os 8 temas de globals.css; sem React e sem navegador. */
import { paraCor, paraHex } from './cor-do-tema'

/** Luminância relativa de uma cor em qualquer forma que `paraCor` entende. */
export function luminancia(cor: string): number {
  const hex = paraHex(paraCor(cor), '')
  if (!hex) throw new Error(`cor não reconhecida: "${cor}"`)
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Razão de contraste entre duas cores (1 a 21), sem importar qual é o fundo. */
export function razaoDeContraste(a: string, b: string): number {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x)
  return (claro + 0.05) / (escuro + 0.05)
}

/** Variáveis de cor de cada tema, como o navegador as resolve: tudo herda o `:root`; os
 *  temas de base escura herdam também o `.dark`; por cima, o bloco `html[data-tema]`. */
export function coresDosTemas<T extends string>(
  css: string,
  temas: ReadonlyArray<{ id: T; base: 'light' | 'dark' }>,
): Record<T, Record<string, string>> {
  const blocos: Record<string, Record<string, string>> = {}
  const bloco = /(:root|\.dark|html\[data-tema="([a-z-]+)"\])\s*\{([^{}]*)\}/g
  for (let m = bloco.exec(css); m; m = bloco.exec(css)) {
    const chave = m[2] ?? m[1]
    const vars = (blocos[chave] ??= {})
    for (const d of m[3].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) vars[d[1]] = d[2].trim()
  }
  const saida = {} as Record<T, Record<string, string>>
  for (const t of temas) {
    saida[t.id] = {
      ...blocos[':root'],
      ...(t.base === 'dark' ? blocos['.dark'] : {}),
      ...blocos[t.id],
    }
  }
  return saida
}
