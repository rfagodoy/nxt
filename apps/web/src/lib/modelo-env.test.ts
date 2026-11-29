import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/* D-03: o `.env.example` do web é o contrato de quem instala. Toda variável lida pelo
   código (src e next.config.ts) precisa estar lá, comentada se for opcional. */

const RAIZ_WEB = join(__dirname, '..', '..')

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return arquivos(p)
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : []
  })
}

const fontes = [...arquivos(join(RAIZ_WEB, 'src')), join(RAIZ_WEB, 'next.config.ts')]
const lidas = new Set(
  fontes.flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]),
  ),
)
const modelo = readFileSync(join(RAIZ_WEB, '.env.example'), 'utf8')
const noModelo = new Set([...modelo.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]))

describe('apps/web/.env.example (D-03)', () => {
  it('tem toda variável lida pelo código', () => {
    expect([...lidas].filter((v) => !noModelo.has(v)).sort()).toEqual([])
  })
  it('traz o endereço interno da API', () => {
    expect(modelo).toMatch(/^NXT_API_URL=http:\/\/127\.0\.0\.1:3001$/m)
  })
})
