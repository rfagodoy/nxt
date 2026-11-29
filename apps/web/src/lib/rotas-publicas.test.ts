import { describe, it, expect } from 'vitest'
import { ehAvisoDePrivacidade, ROTA_DO_AVISO } from './rotas-publicas'

describe('ehAvisoDePrivacidade', () => {
  it('o aviso abre sem login', () => {
    expect(ROTA_DO_AVISO).toBe('/privacidade')
    expect(ehAvisoDePrivacidade('/privacidade')).toBe(true)
    expect(ehAvisoDePrivacidade('/privacidade/')).toBe(true)
  })
  it('não abre outras rotas por engano', () => {
    expect(ehAvisoDePrivacidade('/privacidade-admin')).toBe(false)
    expect(ehAvisoDePrivacidade('/settings/privacidade')).toBe(false)
    expect(ehAvisoDePrivacidade('/privacidade/../dashboard')).toBe(false)
    expect(ehAvisoDePrivacidade('/')).toBe(false)
  })
})
