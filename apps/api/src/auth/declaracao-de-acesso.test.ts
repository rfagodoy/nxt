import 'reflect-metadata'
import { describe, it, expect } from 'vitest'
import { declaracaoDeAcesso, permiteSenhaProvisoria } from './declaracao-de-acesso'
import { Autenticado, PermiteSenhaProvisoria } from './acesso.decorators'
import { Public } from './public.decorator'
import { Roles } from './roles.decorator'

class SemNada {
  rota() {}
}

@Autenticado()
class ClasseAutenticada {
  livre() {}
  @Roles('admin') soAdmin() {}
  @Public() aberta() {}
}

@Roles('admin')
class ClasseDeAdmin {
  restrita() {}
  @Autenticado() paraTodos() {}
  @Autenticado() @PermiteSenhaProvisoria() eu() {}
}

const d = (classe: { prototype: object }, metodo: string) =>
  declaracaoDeAcesso((classe.prototype as Record<string, () => void>)[metodo], classe as never)

describe('declaracaoDeAcesso', () => {
  it('sem declaração na classe nem no método → null (o guard nega)', () => {
    expect(d(SemNada, 'rota')).toBeNull()
  })

  it('herda a da classe quando o método não declara', () => {
    expect(d(ClasseAutenticada, 'livre')).toEqual({ tipo: 'autenticado' })
    expect(d(ClasseDeAdmin, 'restrita')).toEqual({ tipo: 'papeis', papeis: ['admin'] })
  })

  it('a do método vence a da classe, nos dois sentidos', () => {
    expect(d(ClasseAutenticada, 'soAdmin')).toEqual({ tipo: 'papeis', papeis: ['admin'] })
    expect(d(ClasseDeAdmin, 'paraTodos')).toEqual({ tipo: 'autenticado' })
    expect(d(ClasseAutenticada, 'aberta')).toEqual({ tipo: 'publica' })
  })

  it('senha provisória só onde foi marcada', () => {
    const p = (c: { prototype: object }, m: string) =>
      permiteSenhaProvisoria((c.prototype as Record<string, () => void>)[m], c as never)
    expect(p(ClasseDeAdmin, 'eu')).toBe(true)
    expect(p(ClasseDeAdmin, 'paraTodos')).toBe(false)
  })
})
