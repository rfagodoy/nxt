import { describe, it, expect } from 'vitest'
import { BadRequestException } from '@nestjs/common'
import { assertStrongPassword } from './password-policy'
import { senhaFraca } from './senhas-fracas'

describe('senhas fracas (S-09)', () => {
  it.each([
    'password123',
    'Password1234',
    'Senha@12345',
    'senha123456',
    'qwerty123456',
    '1234567890',
    '0987654321',
    'qwertyuiop',
    '1q2w3e4r5t',
    'Contratos2026!',
    'Admin@2026!!',
    'iloveyou12',
    'aaaaaaaaaa',
    'abcdefghij',
    'P@ssw0rd2026',
    'Mudar@123456',
    'Brasil2026!!',
    'Nxt@2026!!!',
    'bem-vindo123',
    'trocar12345',
  ])('recusa %s', (senha) => {
    expect(senhaFraca(senha)).toBe(true)
    expect(() => assertStrongPassword(senha)).toThrow(BadRequestException)
  })

  it.each([
    'cavalo-bateria-grampo',
    'Minha-nova-frase-longa',
    'Provisoria-forte-1',
    'SenhaNova@2026xyz',
    'x7#Lq9!vT2pR',
  ])('aceita %s', (senha) => {
    expect(senhaFraca(senha)).toBe(false)
    expect(() => assertStrongPassword(senha)).not.toThrow()
  })

  it('continua exigindo o tamanho mínimo e recusando o próprio e-mail', () => {
    expect(() => assertStrongPassword('curta')).toThrow(/ao menos 10/)
    expect(() => assertStrongPassword('fulano.silva-2026', 'fulano.silva@empresa.com.br')).toThrow(
      /e-mail/,
    )
  })
})
