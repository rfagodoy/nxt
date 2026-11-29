import { describe, expect, it } from 'vitest'
import {
  excedeTeto,
  lerCorpoComTeto,
  semSessao,
  tetoDoCorpo,
  TETO_COMUM,
  TETO_IMPORTACAO,
  TETO_UPLOAD,
} from './bff-corpo'

describe('tetoDoCorpo (S-35)', () => {
  it.each([
    ['POST', ['api', 'files'], TETO_UPLOAD],
    ['POST', ['api', 'import', 'contratos', 'aplicar'], TETO_IMPORTACAO],
    ['POST', ['api', 'contracts'], TETO_COMUM],
    ['PUT', ['api', 'files'], TETO_COMUM],
    ['PATCH', ['api', 'partners', 'x'], TETO_COMUM],
  ])('%s %j', (metodo, caminho, teto) => {
    expect(tetoDoCorpo(metodo, caminho)).toBe(teto)
  })
  it('1 MB no comum e 25 MB (mais o envelope do multipart) no upload', () => {
    expect(TETO_COMUM).toBe(1024 * 1024)
    expect(TETO_UPLOAD).toBeGreaterThan(25 * 1024 * 1024)
    expect(TETO_UPLOAD).toBeLessThan(26 * 1024 * 1024 + 1)
  })
})

describe('excedeTeto', () => {
  it.each([
    [null, false],
    ['', false],
    ['100', false],
    [String(TETO_COMUM), false],
    [String(TETO_COMUM + 1), true],
    ['abc', false],
    ['-1', false],
  ])('content-length %s → %s', (cl, excede) => {
    expect(excedeTeto(cl as string | null, TETO_COMUM)).toBe(excede)
  })
})

describe('semSessao', () => {
  it('sem nenhum dos dois cookies → true', () => {
    expect(semSessao(undefined, undefined)).toBe(true)
    expect(semSessao('', '')).toBe(true)
  })
  it('com qualquer um dos dois → false (o refresh renova)', () => {
    expect(semSessao('jwt', undefined)).toBe(false)
    expect(semSessao(undefined, 'opaco')).toBe(false)
  })
})

describe('lerCorpoComTeto', () => {
  const req = (corpo: Uint8Array | string) =>
    new Request('http://x/bff/api', { method: 'POST', body: corpo as BodyInit })
  it('lê o corpo dentro do teto', async () => {
    const r = await lerCorpoComTeto(req('{"a":1}'), 100)
    expect(r).not.toBe('grande')
    expect(new TextDecoder().decode(r as ArrayBuffer)).toBe('{"a":1}')
  })
  it('para de ler quando passa do teto (corpo sem content-length confiável)', async () => {
    expect(await lerCorpoComTeto(req(new Uint8Array(150)), 100)).toBe('grande')
  })
  it('requisição sem corpo → ArrayBuffer vazio', async () => {
    const r = await lerCorpoComTeto(new Request('http://x', { method: 'POST' }), 100)
    expect((r as ArrayBuffer).byteLength).toBe(0)
  })
})
