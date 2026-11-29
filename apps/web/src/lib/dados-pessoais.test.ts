import { describe, it, expect } from 'vitest'
import { OCULTO, estaOculto, situacaoDaPermissao, ROTULO_DA_PERMISSAO } from './dados-pessoais'

describe('estaOculto', () => {
  it('reconhece o marcador que a API devolve', () => {
    expect(estaOculto(OCULTO)).toBe(true)
    expect(estaOculto(' (oculto) ')).toBe(true)
    expect(estaOculto('111.222.333-44')).toBe(false)
    expect(estaOculto('')).toBe(false)
    expect(estaOculto(null)).toBe(false)
  })
})

describe('situacaoDaPermissao', () => {
  it('admin vê sempre', () =>
    expect(situacaoDaPermissao({ role: 'admin', podeVerDadosPessoais: false })).toBe('sempre'))
  it('usuário com a marca', () =>
    expect(situacaoDaPermissao({ role: 'user', podeVerDadosPessoais: true })).toBe('sim'))
  it('usuário sem a marca (ou API antiga sem o campo)', () => {
    expect(situacaoDaPermissao({ role: 'user', podeVerDadosPessoais: false })).toBe('nao')
    expect(situacaoDaPermissao({ role: 'user' })).toBe('nao')
  })
  it('rótulos em português', () => {
    expect(ROTULO_DA_PERMISSAO.sempre).toBe('Sempre (administrador)')
    expect(ROTULO_DA_PERMISSAO.sim).toBe('Pode ver')
    expect(ROTULO_DA_PERMISSAO.nao).toBe('Não vê')
  })
})
