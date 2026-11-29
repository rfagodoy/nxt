import { describe, it, expect } from 'vitest'
import {
  base32Codificar,
  base32Decodificar,
  codigoTotp,
  conferirCodigo,
  gerarSegredo,
  passoDoInstante,
  uriOtpauth,
} from './totp'

/* Vetores do apêndice B da RFC 6238 (SHA-1): semente ASCII "12345678901234567890",
   8 dígitos. Os 6 dígitos que o Nxt usa são o mesmo número módulo 10^6. */
const SEMENTE = Buffer.from('12345678901234567890', 'ascii')
const VETORES: Array<[number, string]> = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
]

describe('TOTP (RFC 6238)', () => {
  it.each(VETORES)('T=%i → %s (8 dígitos)', (segundos, esperado) => {
    expect(codigoTotp(SEMENTE, passoDoInstante(new Date(segundos * 1000)), 8)).toBe(esperado)
  })

  it.each(VETORES)('T=%i → últimos 6 dígitos (padrão do Nxt)', (segundos, esperado) => {
    expect(codigoTotp(SEMENTE, passoDoInstante(new Date(segundos * 1000)))).toBe(esperado.slice(2))
  })

  it('o passo é de 30 segundos', () => {
    expect(passoDoInstante(new Date(0))).toBe(0)
    expect(passoDoInstante(new Date(29_999))).toBe(0)
    expect(passoDoInstante(new Date(30_000))).toBe(1)
  })
})

describe('base32 (RFC 4648, sem preenchimento)', () => {
  it('codifica o exemplo da RFC', () => {
    expect(base32Codificar(Buffer.from('foobar'))).toBe('MZXW6YTBOI')
    expect(base32Decodificar('MZXW6YTBOI').toString()).toBe('foobar')
  })

  it('ida e volta com 20 bytes aleatórios; aceita minúsculas e espaços', () => {
    const segredo = gerarSegredo()
    expect(segredo).toMatch(/^[A-Z2-7]{32}$/)
    const bytes = base32Decodificar(segredo)
    expect(bytes.length).toBe(20)
    expect(base32Codificar(bytes)).toBe(segredo)
    expect(base32Decodificar(segredo.toLowerCase().replace(/(.{4})/g, '$1 '))).toEqual(bytes)
  })

  it('recusa caractere fora do alfabeto', () => {
    expect(() => base32Decodificar('ABC1')).toThrow()
  })
})

describe('conferirCodigo', () => {
  const segredo = base32Codificar(SEMENTE)
  const agora = new Date(1111111111 * 1000)
  const passo = passoDoInstante(agora)
  const codigo = (p: number) => codigoTotp(SEMENTE, p)

  it('aceita o código do passo atual e devolve o passo', () => {
    expect(conferirCodigo(segredo, codigo(passo), agora, null)).toBe(passo)
  })

  it('tolera um passo para trás e um para frente (relógio do celular)', () => {
    expect(conferirCodigo(segredo, codigo(passo - 1), agora, null)).toBe(passo - 1)
    expect(conferirCodigo(segredo, codigo(passo + 1), agora, null)).toBe(passo + 1)
  })

  it('recusa dois passos de distância', () => {
    expect(conferirCodigo(segredo, codigo(passo - 2), agora, null)).toBeNull()
    expect(conferirCodigo(segredo, codigo(passo + 2), agora, null)).toBeNull()
  })

  it('recusa o mesmo passo (ou anterior) já aceito: o código não vale duas vezes', () => {
    expect(conferirCodigo(segredo, codigo(passo), agora, passo)).toBeNull()
    expect(conferirCodigo(segredo, codigo(passo - 1), agora, passo)).toBeNull()
    expect(conferirCodigo(segredo, codigo(passo + 1), agora, passo)).toBe(passo + 1)
  })

  it('recusa formato que não seja 6 dígitos, com ou sem espaço no meio', () => {
    expect(conferirCodigo(segredo, '', agora, null)).toBeNull()
    expect(conferirCodigo(segredo, '12345', agora, null)).toBeNull()
    expect(conferirCodigo(segredo, 'abcdef', agora, null)).toBeNull()
    const c = codigo(passo)
    expect(conferirCodigo(segredo, `${c.slice(0, 3)} ${c.slice(3)}`, agora, null)).toBe(passo)
  })

  it('segredo ilegível recusa em vez de lançar', () => {
    expect(conferirCodigo('!!!', '123456', agora, null)).toBeNull()
  })
})

describe('uriOtpauth', () => {
  it('emissor Nxt, conta = e-mail, parâmetros explícitos', () => {
    const uri = uriOtpauth('ana@exemplo.com.br', 'JBSWY3DPEHPK3PXP')
    expect(uri).toBe(
      'otpauth://totp/Nxt:ana%40exemplo.com.br?secret=JBSWY3DPEHPK3PXP&issuer=Nxt&algorithm=SHA1&digits=6&period=30',
    )
  })
})
