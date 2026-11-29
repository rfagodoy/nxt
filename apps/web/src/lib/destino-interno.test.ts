import { describe, expect, it } from 'vitest'
import { destinoInterno } from './destino-interno'

describe('destinoInterno', () => {
  it.each([
    '/contratos',
    '/contratos?aba=2#x',
    '/modules/parceiros/abc',
    '/%2F%2Fevil.com',
  ])('mantém o caminho interno %s', (destino) => {
    expect(destinoInterno(destino)).toBe(destino)
  })

  it.each([
    null,
    undefined,
    42,
    '',
    'contratos',
    '//evil.com',
    '/\\evil.com',
    '\\\\evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    '/' + 'a'.repeat(2001),
  ])('cai no padrão com %s', (destino) => {
    expect(destinoInterno(destino)).toBe('/dashboard')
  })

  it('usa o padrão informado', () => {
    expect(destinoInterno('https://evil.com', '/x')).toBe('/x')
  })
})
