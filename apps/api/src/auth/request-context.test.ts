import { describe, expect, it } from 'vitest'
import type { Request } from 'express'
import { clientContext, ENDERECOS_LOCAIS } from './request-context'

function requisicao(conexao: string, cabecalhos: Record<string, string> = {}): Request {
  return {
    headers: cabecalhos,
    socket: { remoteAddress: conexao },
    ip: conexao,
  } as unknown as Request
}

describe('clientContext', () => {
  it('aceita o x-forwarded-for vindo do proxy local', () => {
    expect(clientContext(requisicao('127.0.0.1', { 'x-forwarded-for': '10.0.0.5' })).ip).toBe(
      '10.0.0.5',
    )
  })

  it('usa o último item do cabeçalho (o que o proxy local acrescentou)', () => {
    expect(
      clientContext(requisicao('::ffff:127.0.0.1', { 'x-forwarded-for': '1.1.1.1, 10.0.0.5' })).ip,
    ).toBe('10.0.0.5')
  })

  it('ignora o cabeçalho quando a conexão não vem de loopback', () => {
    expect(clientContext(requisicao('203.0.113.9', { 'x-forwarded-for': '1.2.3.4' })).ip).toBe(
      '203.0.113.9',
    )
  })

  it('sem cabeçalho, usa o endereço da conexão', () => {
    expect(clientContext(requisicao('127.0.0.1')).ip).toBe('127.0.0.1')
  })

  it('corta o user-agent em 300 caracteres', () => {
    const ua = 'x'.repeat(500)
    expect(clientContext(requisicao('127.0.0.1', { 'user-agent': ua })).userAgent).toHaveLength(300)
  })

  it('reconhece os três endereços de loopback', () => {
    expect([...ENDERECOS_LOCAIS].sort()).toEqual(['127.0.0.1', '::1', '::ffff:127.0.0.1'].sort())
  })
})
