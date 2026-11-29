import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { UnauthorizedException } from '@nestjs/common'
import { cacheDeSessao } from './cache-de-sessao'

let JwtStrategy: typeof import('./jwt.strategy').JwtStrategy

beforeAll(async () => {
  process.env.AUTH_JWT_SECRET =
    process.env.AUTH_JWT_SECRET || 'segredo-de-teste-com-tamanho-suficiente-0123456789'
  ;({ JwtStrategy } = await import('./jwt.strategy'))
})

function prismaCom(user: Record<string, unknown> | null) {
  return { user: { findFirst: vi.fn(async () => user) } }
}

const doBanco = {
  sessionVersion: 2,
  status: 'ATIVO',
  role: 'user',
  organizationId: 'org_a',
  mustChangePassword: false,
}
const payload = {
  sub: 'u1',
  sv: 2,
  role: 'user',
  org_id: 'org_a',
  realm_access: { roles: ['user'] },
}

describe('JwtStrategy.validate — sessão conferida no banco', () => {
  beforeEach(() => cacheDeSessao.esquecer('u1'))

  it('versão igual e usuário ativo → aceita e leva a marca de senha provisória do banco', async () => {
    const s = new JwtStrategy(prismaCom({ ...doBanco, mustChangePassword: true }) as never)
    const r = await s.validate({ ...payload, trocar_senha: false })
    expect(r.sub).toBe('u1')
    expect(r.trocar_senha).toBe(true)
  })

  it('versão diferente (inativou, trocou senha ou papel) → 401', async () => {
    const s = new JwtStrategy(prismaCom({ ...doBanco, sessionVersion: 3 }) as never)
    await expect(s.validate(payload)).rejects.toBeInstanceOf(UnauthorizedException)
  })

  it('usuário inativo → 401 mesmo com a versão igual', async () => {
    const s = new JwtStrategy(prismaCom({ ...doBanco, status: 'INATIVO' }) as never)
    await expect(s.validate(payload)).rejects.toBeInstanceOf(UnauthorizedException)
  })

  it('usuário apagado → 401', async () => {
    const s = new JwtStrategy(prismaCom(null) as never)
    await expect(s.validate(payload)).rejects.toBeInstanceOf(UnauthorizedException)
  })
})
