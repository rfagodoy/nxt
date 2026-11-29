import { describe, it, expect } from 'vitest'
import { derrubaSessoes, eventoDaMudanca, mudancasDoUsuario } from './trilha-de-usuario'

const antes = { name: 'Ana', role: 'user', status: 'ATIVO' }

describe('trilha de usuário', () => {
  it('registra só o que mudou de fato', () => {
    expect(mudancasDoUsuario(antes, { name: ' Ana ', role: 'user' })).toEqual([])
    expect(mudancasDoUsuario(antes, { role: 'admin' })).toEqual([
      { campo: 'role', antes: 'user', depois: 'admin' },
    ])
    expect(mudancasDoUsuario(antes, { name: 'Ana Lima', status: 'INATIVO' })).toEqual([
      { campo: 'name', antes: 'Ana', depois: 'Ana Lima' },
      { campo: 'status', antes: 'ATIVO', depois: 'INATIVO' },
    ])
  })

  it('o evento destaca papel, depois status', () => {
    expect(
      eventoDaMudanca([
        { campo: 'status', antes: 'ATIVO', depois: 'INATIVO' },
        { campo: 'role', antes: 'user', depois: 'admin' },
      ]),
    ).toBe('PAPEL_ALTERADO')
    expect(eventoDaMudanca([{ campo: 'status', antes: 'ATIVO', depois: 'INATIVO' }])).toBe(
      'STATUS_ALTERADO',
    )
    expect(eventoDaMudanca([{ campo: 'name', antes: 'a', depois: 'b' }])).toBe('ALTERADO')
  })

  it('papel ou status derrubam as sessões; nome não', () => {
    expect(derrubaSessoes([{ campo: 'name', antes: 'a', depois: 'b' }])).toBe(false)
    expect(derrubaSessoes([{ campo: 'role', antes: 'user', depois: 'admin' }])).toBe(true)
    expect(derrubaSessoes([{ campo: 'status', antes: 'INATIVO', depois: 'ATIVO' }])).toBe(true)
  })
})
