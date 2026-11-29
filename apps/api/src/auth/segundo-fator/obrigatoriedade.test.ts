import { describe, it, expect } from 'vitest'
import { segundoFatorObrigatorioParaAdmin, segundoFatorPendente } from './obrigatoriedade'

describe('obrigatoriedade do segundo fator (S-08)', () => {
  it('ligada por padrão; só "false" desliga', () => {
    expect(segundoFatorObrigatorioParaAdmin({})).toBe(true)
    expect(segundoFatorObrigatorioParaAdmin({ AUTH_MFA_ADMIN_OBRIGATORIO: 'true' })).toBe(true)
    expect(segundoFatorObrigatorioParaAdmin({ AUTH_MFA_ADMIN_OBRIGATORIO: '' })).toBe(true)
    expect(segundoFatorObrigatorioParaAdmin({ AUTH_MFA_ADMIN_OBRIGATORIO: ' FALSE ' })).toBe(false)
  })

  it('pendente só para admin sem segundo fator ativo, com a obrigação ligada', () => {
    expect(segundoFatorPendente('admin', false, true)).toBe(true)
    expect(segundoFatorPendente('admin', true, true)).toBe(false)
    expect(segundoFatorPendente('user', false, true)).toBe(false)
    expect(segundoFatorPendente('admin', false, false)).toBe(false)
  })
})
