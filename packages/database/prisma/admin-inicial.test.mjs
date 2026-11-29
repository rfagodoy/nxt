import { describe, it, expect } from 'vitest'
import { gerarSenha, planoDoAdmin } from './admin-inicial.mjs'

describe('senha inicial do admin (S-06, S-10)', () => {
  it('gera senha longa, com as quatro classes, diferente a cada vez', () => {
    const vistas = new Set()
    for (let i = 0; i < 50; i++) {
      const s = gerarSenha()
      expect(s.length).toBeGreaterThanOrEqual(20)
      expect(s).toMatch(/[a-z]/)
      expect(s).toMatch(/[A-Z]/)
      expect(s).toMatch(/[0-9]/)
      expect(s).toMatch(/[^A-Za-z0-9]/)
      vistas.add(s)
    }
    expect(vistas.size).toBe(50)
  })

  it('sem ADMIN_PASSWORD: cria com senha gerada', () => {
    const p = planoDoAdmin(null, undefined)
    expect(p.acao).toBe('criar')
    expect(p.gerada).toBe(true)
    expect(p.senha.length).toBeGreaterThanOrEqual(20)
  })

  it('com ADMIN_PASSWORD: cria com a senha do ambiente', () => {
    expect(planoDoAdmin(null, 'Definida-pelo-instalador-1')).toEqual({
      acao: 'criar',
      senha: 'Definida-pelo-instalador-1',
      gerada: false,
    })
  })

  it('admin já existe: não mexe em nada, nem em quem foi inativado ou rebaixado', () => {
    expect(
      planoDoAdmin({ id: 'u1', role: 'user', status: 'INATIVO' }, 'outra-senha-qualquer'),
    ).toEqual({ acao: 'manter' })
    expect(planoDoAdmin({ id: 'u1', role: 'admin', status: 'ATIVO' }, undefined)).toEqual({
      acao: 'manter',
    })
  })
})
