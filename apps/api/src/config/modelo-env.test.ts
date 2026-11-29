import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/* D-03: o `.env.example` é o contrato de quem instala. Toda variável que o código lê
   precisa estar lá (comentada, se for opcional), e o modelo não pode trazer valor real. */

const RAIZ_API = join(__dirname, '..', '..')

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return arquivos(p)
    return /\.ts$/.test(n) && !/\.test\.ts$/.test(n) ? [p] : []
  })
}

const lidas = new Set(
  arquivos(join(RAIZ_API, 'src')).flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]),
  ),
)
const modelo = readFileSync(join(RAIZ_API, '.env.example'), 'utf8')
const noModelo = new Set([...modelo.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]))

describe('apps/api/.env.example (D-03)', () => {
  it('tem toda variável lida pelo código', () => {
    expect([...lidas].filter((v) => !noModelo.has(v)).sort()).toEqual([])
  })
  it('não traz usuário sa nem segredo de verdade', () => {
    expect(modelo).not.toMatch(/user=sa\b/i)
    // segredo no modelo: vazio ou um marcador óbvio ("troque…"), nunca um valor que funcione
    for (const m of modelo.matchAll(
      /^(AUTH_JWT_SECRET|MAIL_ENCRYPTION_KEY|MAIL_PASS|R2_SECRET_ACCESS_KEY|RECEITAWS_TOKEN)=(.*)$/gm,
    )) {
      expect(m[2].trim() === '' || /troque/i.test(m[2]), m[1]).toBe(true)
    }
    expect(modelo).toMatch(/password=SUA_SENHA/)
  })
})
