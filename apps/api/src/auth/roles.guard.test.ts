import 'reflect-metadata'
import { describe, it, expect } from 'vitest'
import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common'
import { RolesGuard } from './roles.guard'
import { Autenticado } from './acesso.decorators'
import { Public } from './public.decorator'
import { Roles } from './roles.decorator'

class Rotas {
  semDeclaracao() {}
  @Autenticado() autenticada() {}
  @Roles('admin') deAdmin() {}
  @Public() publica() {}
}

function contexto(metodo: keyof Rotas, user?: unknown): ExecutionContext {
  return {
    getHandler: () => Rotas.prototype[metodo],
    getClass: () => Rotas,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext
}

const comum = { sub: 'u1', role: 'user', realm_access: { roles: ['user'] } }
const admin = { sub: 'u2', role: 'admin', realm_access: { roles: ['admin'] } }

describe('RolesGuard global', () => {
  const guard = new RolesGuard()

  it('nega a rota que não declara acesso, mesmo para admin', () => {
    expect(() => guard.canActivate(contexto('semDeclaracao', admin))).toThrow(ForbiddenException)
  })

  it('@Autenticado libera qualquer usuário com sessão', () => {
    expect(guard.canActivate(contexto('autenticada', comum))).toBe(true)
  })

  it('@Autenticado sem usuário → 401', () => {
    expect(() => guard.canActivate(contexto('autenticada'))).toThrow(UnauthorizedException)
  })

  it('@Roles(admin) recusa usuário comum e libera admin', () => {
    expect(() => guard.canActivate(contexto('deAdmin', comum))).toThrow(ForbiddenException)
    expect(guard.canActivate(contexto('deAdmin', admin))).toBe(true)
  })

  it('@Public libera sem usuário', () => {
    expect(guard.canActivate(contexto('publica'))).toBe(true)
  })
})
