import { describe, expect, it } from 'vitest'
import { pode, regraDaChave } from './regras-das-chaves'

describe('regraDaChave', () => {
  it.each(['nxt:settings:smtp', 'nxt:settings:smtp:qualquer', 'nxt:secret-box:v1'])(
    '%s não passa por /settings (tem caminho próprio)',
    (chave) => {
      expect(regraDaChave(chave)).toEqual({ leitura: 'ninguem', gravacao: 'ninguem' })
    },
  )

  it.each([
    'nxt:settings:contratos:tipos',
    'nxt:settings:contratos:papeis:v2',
    'nxt:settings:parametros:contrato-numeracao',
    'nxt:settings:smtpx',
    // definição de campos e seções da organização (decisão do PO, 29/11/2026)
    'nxt:sections:parceiros:order',
    'nxt:fields:contratos',
    'nxt:fields:contratos:nativevis',
  ])('%s: todos leem, só admin grava', (chave) => {
    expect(regraDaChave(chave)).toEqual({ leitura: 'todos', gravacao: 'admin' })
  })

  it.each([
    'nxt:me:densidade',
    'nxt:me:lista:filtro-coluna:contratos',
    'nxt:columns:contratos',
    'nxt:views:contratos',
  ])('%s: todos leem e gravam', (chave) => {
    expect(regraDaChave(chave)).toEqual({ leitura: 'todos', gravacao: 'todos' })
  })

  it.each(['nxt:inventada:x', '', 'qualquer', 'workflow.businessCalendar', 'nxt:settings'])(
    '%s: chave desconhecida fica fechada',
    (chave) => {
      expect(regraDaChave(chave)).toEqual({ leitura: 'ninguem', gravacao: 'ninguem' })
    },
  )
})

describe('pode', () => {
  it('admin exige o papel admin', () => {
    expect(pode('admin', ['user'])).toBe(false)
    expect(pode('admin', ['admin'])).toBe(true)
  })

  it('todos vale para qualquer papel', () => {
    expect(pode('todos', [])).toBe(true)
  })

  it('ninguém vale nem para admin', () => {
    expect(pode('ninguem', ['admin'])).toBe(false)
  })
})
