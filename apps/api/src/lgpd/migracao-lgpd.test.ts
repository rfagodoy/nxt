import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/* A migração da Etapa 6 decide duas coisas que não podem voltar atrás em silêncio:
   usuários que já existiam começam SEM a permissão de ver dados pessoais (decisão do PO)
   e o registro de LGPD não aceita UPDATE nem DELETE. */

const PRISMA = join(__dirname, '..', '..', '..', '..', 'packages', 'database', 'prisma')
const sql = readFileSync(join(PRISMA, 'migrations', '20261130060000_lgpd', 'migration.sql'), 'utf8')
const schema = readFileSync(join(PRISMA, 'schema.prisma'), 'utf8')

describe('migração 20261130060000_lgpd', () => {
  it('a permissão nasce falsa para todos os usuários existentes', () => {
    expect(sql).toMatch(
      /ALTER TABLE \[dbo\]\.\[users\] ADD \[podeVerDadosPessoais\] BIT NOT NULL CONSTRAINT \[[^\]]+\] DEFAULT 0/,
    )
    expect(schema).toMatch(/podeVerDadosPessoais\s+Boolean\s+@default\(false\)/)
  })

  it('roda em transação', () => {
    expect(sql).toMatch(/BEGIN TRAN;/)
    expect(sql).toMatch(/COMMIT TRAN;/)
    expect(sql).toMatch(/ROLLBACK TRAN;/)
  })

  it('cria o registro e os prazos de retenção (prazos sem valor padrão)', () => {
    expect(sql).toMatch(/CREATE TABLE \[dbo\]\.\[lgpd_registros\]/)
    expect(sql).toMatch(/CREATE TABLE \[dbo\]\.\[lgpd_retencao\]/)
    expect(sql).toMatch(/\[parceiroInativoDias\] INT,/)
    expect(sql).toMatch(/\[trilhaDias\] INT,/)
    expect(sql).toMatch(/\[anexosDias\] INT,/)
    expect(sql).toMatch(/ALTER TABLE \[dbo\]\.\[partners\] ADD \[anonimizadoEm\] DATETIME2/)
  })

  it('o registro de LGPD recusa UPDATE e DELETE por trigger', () => {
    expect(sql).toMatch(
      /CREATE TRIGGER \[dbo\]\.\[lgpd_registros_imutavel\] ON \[dbo\]\.\[lgpd_registros\]\s+(INSTEAD OF|AFTER) UPDATE, DELETE/,
    )
    expect(sql).toMatch(/THROW 51060/)
  })
})
