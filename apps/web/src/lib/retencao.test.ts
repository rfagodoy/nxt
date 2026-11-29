import { describe, it, expect } from 'vitest'
import { prazoDoCampo, rotuloDoRegistro } from './retencao'

describe('prazoDoCampo', () => {
  it('vazio = desligado', () => {
    expect(prazoDoCampo('')).toBeNull()
    expect(prazoDoCampo('   ')).toBeNull()
  })
  it('inteiro positivo até 36500', () => {
    expect(prazoDoCampo('30')).toBe(30)
    expect(prazoDoCampo(' 1825 ')).toBe(1825)
    expect(prazoDoCampo('36500')).toBe(36500)
  })
  it.each(['0', '-5', '1.5', '1,5', 'abc', '36501'])('%s é inválido', (t) =>
    expect(prazoDoCampo(t)).toBe('invalido'),
  )
})

describe('rotuloDoRegistro', () => {
  it('traduz os tipos do registro', () => {
    expect(rotuloDoRegistro('PERMISSAO_CONCEDIDA')).toBe('Permissão de dados pessoais concedida')
    expect(rotuloDoRegistro('RETENCAO_EXECUCAO')).toBe('Rodada da retenção')
    expect(rotuloDoRegistro('TITULAR_ELIMINACAO')).toBe('Titular: dados eliminados')
  })
  it('tipo desconhecido aparece como veio', () => expect(rotuloDoRegistro('NOVO')).toBe('NOVO'))
})
