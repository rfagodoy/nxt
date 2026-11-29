import { describe, expect, it } from 'vitest'
import { conferirConexaoSegura, opcoesDeTransacao, urlComLimites } from './conexao-segura'

const BASE = 'sqlserver://db:1433;database=nxt;user=app;password=x;encrypt=true'

describe('urlComLimites', () => {
  it('acrescenta limite, espera e tempo máximo quando faltam', () => {
    expect(urlComLimites(BASE, {})).toBe(
      `${BASE};connectionLimit=10;poolTimeout=10;socketTimeout=120`,
    )
  })
  it('respeita o que a URL já define (qualquer grafia)', () => {
    const url = `${BASE};ConnectionLimit=3;pool_timeout=4;socketTimeout=30`
    expect(urlComLimites(url, {})).toBe(url)
  })
  it('variáveis de ambiente mudam o padrão; valor inválido é ignorado', () => {
    expect(
      urlComLimites(`${BASE};`, {
        DB_POOL_MAX: '20',
        DB_POOL_TIMEOUT_S: 'x',
        DB_QUERY_TIMEOUT_S: '60',
      }),
    ).toBe(`${BASE};connectionLimit=20;poolTimeout=10;socketTimeout=60`)
  })
})

describe('conferirConexaoSegura', () => {
  it('produção com trustServerCertificate=true não sobe', () => {
    expect(() =>
      conferirConexaoSegura(`${BASE};trustServerCertificate=true`, 'production'),
    ).toThrow(/certificado/)
  })
  it('produção com encrypt=false não sobe', () => {
    expect(() =>
      conferirConexaoSegura(BASE.replace('encrypt=true', 'encrypt=false'), 'production'),
    ).toThrow(/cifrada/)
  })
  it('desenvolvimento aceita, e produção com certificado validado também', () => {
    expect(() =>
      conferirConexaoSegura(`${BASE};trustServerCertificate=true`, 'development'),
    ).not.toThrow()
    expect(() =>
      conferirConexaoSegura(`${BASE};trustServerCertificate=false`, 'production'),
    ).not.toThrow()
  })
})

describe('opcoesDeTransacao', () => {
  it('padrão de 5 s para abrir e 20 s de duração', () => {
    expect(opcoesDeTransacao({})).toEqual({ maxWait: 5000, timeout: 20000 })
    expect(opcoesDeTransacao({ DB_TX_TIMEOUT_MS: '60000' })).toEqual({
      maxWait: 5000,
      timeout: 60000,
    })
  })
})
