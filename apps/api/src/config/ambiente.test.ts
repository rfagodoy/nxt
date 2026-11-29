import { describe, expect, it } from 'vitest'
import { conferirAmbiente, validarAmbiente } from './ambiente'

const SEGREDO = 'a'.repeat(48)
const CHAVE = 'b'.repeat(48)
const BASE = {
  DATABASE_URL: 'sqlserver://localhost:1433;database=nxt;user=nxt_app;password=x;encrypt=true',
  AUTH_JWT_SECRET: SEGREDO,
}

describe('validarAmbiente (A-05, D-04)', () => {
  it('desenvolvimento com o mínimo passa', () => {
    expect(validarAmbiente({ ...BASE })).toEqual([])
  })

  it('produção completa passa', () => {
    expect(
      validarAmbiente({ ...BASE, NODE_ENV: 'production', MAIL_ENCRYPTION_KEY: CHAVE }),
    ).toEqual([])
  })

  it('obrigatórias ausentes são listadas juntas', () => {
    const p = validarAmbiente({})
    expect(p.some((x) => x.startsWith('DATABASE_URL'))).toBe(true)
    expect(p.some((x) => x.startsWith('AUTH_JWT_SECRET'))).toBe(true)
  })

  it('DATABASE_URL que não é de SQL Server', () => {
    expect(validarAmbiente({ ...BASE, DATABASE_URL: 'postgres://x' })[0]).toMatch(/^DATABASE_URL/)
  })

  it.each([
    'PORT',
    'THROTTLE_TTL',
    'THROTTLE_LIMIT',
    'AUTH_MAX_FAILED',
    'AUTH_LOCK_MINUTES',
    'AUTH_IP_MAX',
    'AUTH_REFRESH_TTL_DAYS',
    'MAIL_PORT',
    'ERROS_RETENCAO_DIAS',
    'AUTH_SESSION_MAX_HOURS',
    'AUTH_SESSION_CACHE_MS',
  ])('%s precisa ser inteiro positivo', (chave) => {
    expect(validarAmbiente({ ...BASE, [chave]: 'abc' })[0]).toMatch(new RegExp(`^${chave}`))
    expect(validarAmbiente({ ...BASE, [chave]: '0' })[0]).toMatch(new RegExp(`^${chave}`))
    expect(validarAmbiente({ ...BASE, [chave]: '30' })).toEqual([])
  })

  it('valores de lista', () => {
    expect(validarAmbiente({ ...BASE, STORAGE_DRIVER: 'ftp' })[0]).toMatch(/^STORAGE_DRIVER/)
    expect(validarAmbiente({ ...BASE, LOG_FORMAT: 'xml' })[0]).toMatch(/^LOG_FORMAT/)
    expect(validarAmbiente({ ...BASE, MAIL_SECURE: 'sim' })[0]).toMatch(/^MAIL_SECURE/)
    expect(validarAmbiente({ ...BASE, AUTH_JWT_TTL: 'quinze' })[0]).toMatch(/^AUTH_JWT_TTL/)
    expect(validarAmbiente({ ...BASE, WEB_URL: 'nao é url' })[0]).toMatch(/^WEB_URL/)
  })

  it('armazenamento r2 exige conta, chave, segredo e bucket', () => {
    const p = validarAmbiente({ ...BASE, STORAGE_DRIVER: 'r2' })
    for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']) {
      expect(p.some((x) => x.startsWith(k))).toBe(true)
    }
  })

  it('AUTH_MFA_ADMIN_OBRIGATORIO=false só fora de produção (S-08)', () => {
    expect(validarAmbiente({ ...BASE, AUTH_MFA_ADMIN_OBRIGATORIO: 'false' })).toEqual([])
    expect(
      validarAmbiente({ ...BASE, NODE_ENV: 'test', AUTH_MFA_ADMIN_OBRIGATORIO: 'false' }),
    ).toEqual([])
    const producao = { ...BASE, NODE_ENV: 'production', MAIL_ENCRYPTION_KEY: CHAVE }
    expect(validarAmbiente({ ...producao, AUTH_MFA_ADMIN_OBRIGATORIO: 'true' })).toEqual([])
    expect(validarAmbiente({ ...producao, AUTH_MFA_ADMIN_OBRIGATORIO: 'false' })[0]).toMatch(
      /^AUTH_MFA_ADMIN_OBRIGATORIO: .*produção/,
    )
    expect(validarAmbiente({ ...BASE, AUTH_MFA_ADMIN_OBRIGATORIO: 'nao' })[0]).toMatch(
      /^AUTH_MFA_ADMIN_OBRIGATORIO: use um destes valores/,
    )
  })

  it('produção sem MAIL_ENCRYPTION_KEY não sobe (S-40c)', () => {
    expect(validarAmbiente({ ...BASE, NODE_ENV: 'production' })[0]).toMatch(/^MAIL_ENCRYPTION_KEY/)
  })

  it('produção com MAIL_ENCRYPTION_KEY curta ou igual ao segredo do JWT não sobe', () => {
    expect(
      validarAmbiente({ ...BASE, NODE_ENV: 'production', MAIL_ENCRYPTION_KEY: 'curta' })[0],
    ).toMatch(/^MAIL_ENCRYPTION_KEY/)
    expect(
      validarAmbiente({ ...BASE, NODE_ENV: 'production', MAIL_ENCRYPTION_KEY: SEGREDO })[0],
    ).toMatch(/diferente/)
  })

  it('a mensagem nunca mostra o valor', () => {
    const p = validarAmbiente({
      ...BASE,
      NODE_ENV: 'production',
      MAIL_ENCRYPTION_KEY: SEGREDO,
      PORT: 'segredo-porta',
    })
    expect(p.join(' ')).not.toContain(SEGREDO)
    expect(p.join(' ')).not.toContain('segredo-porta')
  })
})

describe('conferirAmbiente', () => {
  it('lança uma mensagem só com todos os problemas', () => {
    expect(() => conferirAmbiente({})).toThrow(/DATABASE_URL[\s\S]*AUTH_JWT_SECRET/)
  })
  it('não lança com ambiente válido', () => {
    expect(() => conferirAmbiente({ ...BASE })).not.toThrow()
  })
})
