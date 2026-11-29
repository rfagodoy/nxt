import { describe, expect, it } from 'vitest'

/* O PrismaService é um só por processo (B-09): o limite de conexões vale para a API, não
   para cada um dos 18 módulos que o declaram. E em produção ele se recusa a nascer com
   uma conexão que não valida o certificado do banco (B-11). */
describe('PrismaService', () => {
  it('em produção, recusa trustServerCertificate=true', async () => {
    const antes = { url: process.env.DATABASE_URL, env: process.env.NODE_ENV }
    process.env.DATABASE_URL =
      'sqlserver://db:1433;database=nxt;encrypt=true;trustServerCertificate=true'
    process.env.NODE_ENV = 'production'
    try {
      const { PrismaService } = await import('../prisma.service')
      expect(() => new PrismaService()).toThrow(/certificado/)
    } finally {
      process.env.DATABASE_URL = antes.url
      process.env.NODE_ENV = antes.env
    }
  })

  it('devolve sempre a mesma instância', async () => {
    process.env.DATABASE_URL ??=
      'sqlserver://db:1433;database=nxt;encrypt=true;trustServerCertificate=true'
    const { PrismaService } = await import('../prisma.service')
    const a = new PrismaService()
    const b = new PrismaService()
    expect(a).toBe(b)
  })
})
