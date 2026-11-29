import { describe, expect, it, vi } from 'vitest'
import jwt from 'jsonwebtoken'
import { tokenAntesDoCorpo, tokenValido } from './token-antes-do-corpo'

const SEGREDO = 'x'.repeat(48)
const valido = () =>
  jwt.sign({ sub: 'u1' }, SEGREDO, { algorithm: 'HS256', issuer: 'nxt', expiresIn: '5m' })

describe('tokenValido', () => {
  it('aceita o token assinado pela API', () => {
    expect(tokenValido(`Bearer ${valido()}`, SEGREDO, 'nxt')).toBe(true)
  })
  it.each([[undefined], [''], ['Basic abc'], ['Bearer '], ['Bearer nao.e.jwt']])(
    'recusa %s',
    (h) => {
      expect(tokenValido(h, SEGREDO, 'nxt')).toBe(false)
    },
  )
  it('recusa outro segredo, outro emissor e vencido', () => {
    expect(
      tokenValido(
        `Bearer ${jwt.sign({ sub: 'u1' }, 'y'.repeat(48), { issuer: 'nxt' })}`,
        SEGREDO,
        'nxt',
      ),
    ).toBe(false)
    expect(
      tokenValido(
        `Bearer ${jwt.sign({ sub: 'u1' }, SEGREDO, { issuer: 'outro' })}`,
        SEGREDO,
        'nxt',
      ),
    ).toBe(false)
    expect(
      tokenValido(
        `Bearer ${jwt.sign({ sub: 'u1', exp: 1 }, SEGREDO, { issuer: 'nxt' })}`,
        SEGREDO,
        'nxt',
      ),
    ).toBe(false)
  })
})

describe('tokenAntesDoCorpo (S-35)', () => {
  function chamar(authorization?: string) {
    process.env.AUTH_JWT_SECRET = SEGREDO
    const res = {
      statusCode: 0,
      corpo: undefined as unknown,
      status(s: number) {
        this.statusCode = s
        return this
      },
      json(c: unknown) {
        this.corpo = c
        return this
      },
      setHeader: vi.fn(),
    }
    const next = vi.fn()
    tokenAntesDoCorpo({ headers: { authorization } } as never, res as never, next)
    return { res, next }
  }
  it('sem token: 401 e não segue para o parser', () => {
    const { res, next } = chamar(undefined)
    expect(res.statusCode).toBe(401)
    expect(next).not.toHaveBeenCalled()
  })
  it('com token válido: segue', () => {
    const { next, res } = chamar(`Bearer ${valido()}`)
    expect(next).toHaveBeenCalled()
    expect(res.statusCode).toBe(0)
  })
})
