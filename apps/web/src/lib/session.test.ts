import { describe, it, expect } from 'vitest'
import { decodeToken } from './session'

function token(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${b64({ alg: 'HS256' })}.${b64(claims)}.assinatura`
}

describe('decodeToken — senha provisória (S-05)', () => {
  const base = {
    sub: 'u1',
    org_id: 'org_a',
    email: 'ana@empresa.com.br',
    name: 'Ana',
    role: 'user',
    exp: 9999999999,
  }

  it('com trocar_senha → a sessão pede a troca', () => {
    expect(decodeToken(token({ ...base, trocar_senha: true }))?.user.trocarSenha).toBe(true)
  })

  it('sem o claim (ou falso) → não pede', () => {
    expect(decodeToken(token(base))?.user.trocarSenha).toBe(false)
    expect(decodeToken(token({ ...base, trocar_senha: false }))?.user.trocarSenha).toBe(false)
  })
})

describe('decodeToken — segundo fator pendente (S-08)', () => {
  const base = { sub: 'a1', org_id: 'org_a', role: 'admin', exp: 9999999999 }

  it('com segundo_fator_pendente → a sessão abre o cadastro', () => {
    expect(
      decodeToken(token({ ...base, segundo_fator_pendente: true }))?.user.segundoFatorPendente,
    ).toBe(true)
  })

  it('sem o claim (token antigo) ou falso → não abre', () => {
    expect(decodeToken(token(base))?.user.segundoFatorPendente).toBe(false)
    expect(
      decodeToken(token({ ...base, segundo_fator_pendente: false }))?.user.segundoFatorPendente,
    ).toBe(false)
  })
})
