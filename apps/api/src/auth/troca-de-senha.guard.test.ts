import 'reflect-metadata'
import { describe, it, expect } from 'vitest'
import { ForbiddenException, type ExecutionContext } from '@nestjs/common'
import { TrocaDeSenhaGuard, CODIGO_TROCA_DE_SENHA } from './troca-de-senha.guard'
import { Autenticado, PermiteSenhaProvisoria } from './acesso.decorators'
import { Public } from './public.decorator'

@Autenticado()
class Rotas {
  contratos() {}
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

describe('TrocaDeSenhaGuard', () => {
  const guard = new TrocaDeSenhaGuard()
  const provisoria = { sub: 'u1', trocar_senha: true }

  it('com senha provisória, rota comum → 403 com o código que a tela reconhece', () => {
    try {
      guard.canActivate(contexto('contratos', provisoria))
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ForbiddenException)
      expect((e as ForbiddenException).getResponse()).toMatchObject({
        statusCode: 403,
        codigo: CODIGO_TROCA_DE_SENHA,
      })
    }
  })

  it('com senha provisória, a troca de senha e as públicas passam', () => {
    expect(guard.canActivate(contexto('trocarSenha', provisoria))).toBe(true)
    expect(guard.canActivate(contexto('sair', provisoria))).toBe(true)
  })

  it('sem a marca, tudo segue para os outros guards', () => {
    expect(guard.canActivate(contexto('contratos', { sub: 'u1', trocar_senha: false }))).toBe(true)
    expect(guard.canActivate(contexto('sair'))).toBe(true)
  })
})
