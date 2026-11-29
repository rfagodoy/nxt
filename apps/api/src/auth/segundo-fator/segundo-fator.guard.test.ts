import 'reflect-metadata'
import { describe, it, expect } from 'vitest'
import { ForbiddenException, type ExecutionContext } from '@nestjs/common'
import { SegundoFatorGuard, CODIGO_SEGUNDO_FATOR_OBRIGATORIO } from './segundo-fator.guard'
import { Autenticado, PermiteSemSegundoFator, PermiteSenhaProvisoria } from '../acesso.decorators'
import { Public } from '../public.decorator'
import { Roles } from '../roles.decorator'

@Autenticado()
class Rotas {
  contratos() {}
  @Roles('admin') usuarios() {}
  @PermiteSemSegundoFator() cadastrar() {}
  @PermiteSenhaProvisoria() trocarSenha() {}
  @Public() sair() {}
}

function contexto(metodo: keyof Rotas, user?: unknown): ExecutionContext {
  return {
    getHandler: () => Rotas.prototype[metodo],
    getClass: () => Rotas,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext
}

describe('SegundoFatorGuard (S-08)', () => {
  const guard = new SegundoFatorGuard()
  const pendente = { sub: 'a1', role: 'admin', segundo_fator_pendente: true }

  it.each(['contratos', 'usuarios', 'trocarSenha'] as const)(
    'admin sem segundo fator, rota %s → 403 com o código que a tela reconhece',
    (rota) => {
      try {
        guard.canActivate(contexto(rota, pendente))
        expect.unreachable()
      } catch (e) {
        expect(e).toBeInstanceOf(ForbiddenException)
        expect((e as ForbiddenException).getResponse()).toMatchObject({
          statusCode: 403,
          codigo: CODIGO_SEGUNDO_FATOR_OBRIGATORIO,
        })
      }
    },
  )

  it('admin sem segundo fator: o cadastro e as públicas passam', () => {
    expect(guard.canActivate(contexto('cadastrar', pendente))).toBe(true)
    expect(guard.canActivate(contexto('sair', pendente))).toBe(true)
  })

  it('sem a marca (admin com segundo fator, usuário comum, sem sessão), tudo segue', () => {
    expect(
      guard.canActivate(contexto('usuarios', { ...pendente, segundo_fator_pendente: false })),
    ).toBe(true)
    expect(guard.canActivate(contexto('contratos', { sub: 'u1', role: 'user' }))).toBe(true)
    expect(guard.canActivate(contexto('sair'))).toBe(true)
  })
})
