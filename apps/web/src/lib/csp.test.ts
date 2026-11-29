import { describe, expect, it } from 'vitest'
import { cspComNonce, CSP_SEM_PAGINA, novoNonce } from './csp'

const diretiva = (csp: string, nome: string) =>
  csp
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith(nome + ' ')) ?? ''

describe('cspComNonce (S-26)', () => {
  it('script só com o nonce da requisição, sem unsafe-inline', () => {
    const csp = cspComNonce('abc123', false)
    const script = diretiva(csp, 'script-src')
    expect(script).toContain("'nonce-abc123'")
    expect(script).toContain("'strict-dynamic'")
    expect(script).not.toContain("'unsafe-inline'")
    expect(script).not.toContain("'unsafe-eval'")
  })

  it('em desenvolvimento libera eval (React de dev), nunca inline', () => {
    const script = diretiva(cspComNonce('n', true), 'script-src')
    expect(script).toContain("'unsafe-eval'")
    expect(script).not.toContain("'unsafe-inline'")
  })

  it('mantém as barreiras de antes', () => {
    const csp = cspComNonce('n', false)
    for (const d of [
      "default-src 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "connect-src 'self'",
    ]) {
      expect(csp).toContain(d)
    }
  })

  it('o Next acha o nonce no cabeçalho (mesma regra do getScriptNonceFromHeader)', () => {
    const script = diretiva(cspComNonce('Zm9vYmFy', false), 'script-src')
    const achado = script
      .split(/\s+/)
      .slice(1)
      .map((s) => /^'nonce-([^']+)'$/.exec(s)?.[1])
      .find(Boolean)
    expect(achado).toBe('Zm9vYmFy')
  })
})

describe('novoNonce', () => {
  it('muda a cada chamada e é base64 de 16 bytes', () => {
    const a = novoNonce(),
      b = novoNonce()
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/)
  })
})

describe('CSP_SEM_PAGINA', () => {
  it('resposta que não é página não roda nada', () => {
    expect(CSP_SEM_PAGINA).toContain("default-src 'none'")
    expect(CSP_SEM_PAGINA).toContain("frame-ancestors 'none'")
  })
})
