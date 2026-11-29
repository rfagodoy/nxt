import { describe, it, expect } from 'vitest'
import {
  QUANTIDADE_DE_CODIGOS,
  gerarCodigosDeRecuperacao,
  hashDoCodigo,
  normalizarCodigoDeRecuperacao,
  pareceCodigoDeRecuperacao,
  qualCodigoConfere,
} from './codigos-de-recuperacao'

describe('códigos de recuperação', () => {
  it('gera 10 códigos distintos no formato xxxxx-xxxxx', () => {
    const codigos = gerarCodigosDeRecuperacao()
    expect(codigos).toHaveLength(QUANTIDADE_DE_CODIGOS)
    expect(QUANTIDADE_DE_CODIGOS).toBe(10)
    expect(new Set(codigos).size).toBe(10)
    for (const c of codigos) expect(c).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/)
  })

  it('a normalização aceita maiúsculas, espaços e sem hífen', () => {
    expect(normalizarCodigoDeRecuperacao(' ABCDE-fgh23 ')).toBe('abcdefgh23')
    expect(normalizarCodigoDeRecuperacao('abcde fgh23')).toBe('abcdefgh23')
    expect(pareceCodigoDeRecuperacao('ABCDE-FGH23')).toBe(true)
    expect(pareceCodigoDeRecuperacao('123456')).toBe(false)
  })

  it('guarda só o hash (scrypt), sem o código em claro', async () => {
    const [c] = gerarCodigosDeRecuperacao()
    const h = await hashDoCodigo(c)
    expect(h.startsWith('scrypt$')).toBe(true)
    expect(h).not.toContain(normalizarCodigoDeRecuperacao(c))
  })

  it('acha qual código conferiu, aceitando o digitado sem hífen e em maiúsculas', async () => {
    const codigos = gerarCodigosDeRecuperacao().slice(0, 3)
    const guardados = await Promise.all(
      codigos.map(async (c, i) => ({ id: `c${i}`, codigoHash: await hashDoCodigo(c) })),
    )
    const digitado = codigos[2].replace('-', '').toUpperCase()
    expect(await qualCodigoConfere(digitado, guardados)).toBe('c2')
    expect(await qualCodigoConfere('aaaaa-aaaaa', guardados)).toBeNull()
    expect(await qualCodigoConfere('123456', guardados)).toBeNull()
  })
})
