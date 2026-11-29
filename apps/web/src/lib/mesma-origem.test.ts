import { describe, expect, it } from 'vitest'
import { mesmaOrigem, recusaOutraOrigem } from './mesma-origem'

function pedido(cabecalhos: Record<string, string>): Request {
  return new Request('http://nxt.local/api/auth/login', { method: 'POST', headers: cabecalhos })
}

describe('mesmaOrigem', () => {
  it('aceita Origin igual ao Host', () => {
    expect(mesmaOrigem(pedido({ host: 'nxt.local', origin: 'https://nxt.local' }))).toBe(true)
  })

  it('aceita quando o navegador diz same-origin', () => {
    expect(
      mesmaOrigem(
        pedido({ host: 'nxt.local', origin: 'https://nxt.local', 'sec-fetch-site': 'same-origin' }),
      ),
    ).toBe(true)
  })

  it('recusa outro site, mesmo com Origin igual (Sec-Fetch-Site manda)', () => {
    expect(
      mesmaOrigem(
        pedido({ host: 'nxt.local', origin: 'https://nxt.local', 'sec-fetch-site': 'cross-site' }),
      ),
    ).toBe(false)
    expect(
      mesmaOrigem(
        pedido({ host: 'nxt.local', origin: 'https://nxt.local', 'sec-fetch-site': 'same-site' }),
      ),
    ).toBe(false)
  })

  it('recusa Origin de outro host', () => {
    expect(mesmaOrigem(pedido({ host: 'nxt.local', origin: 'https://evil.com' }))).toBe(false)
  })

  it('recusa sem Origin ou com Origin inválido', () => {
    expect(mesmaOrigem(pedido({ host: 'nxt.local' }))).toBe(false)
    expect(mesmaOrigem(pedido({ host: 'nxt.local', origin: 'null' }))).toBe(false)
  })
})

describe('recusaOutraOrigem', () => {
  it('devolve 403 para outra origem', async () => {
    const res = recusaOutraOrigem(pedido({ host: 'nxt.local', origin: 'https://evil.com' }))
    expect(res?.status).toBe(403)
    expect(await res?.json()).toEqual({ error: 'Origem não permitida.' })
  })

  it('não interfere na própria origem', () => {
    expect(recusaOutraOrigem(pedido({ host: 'nxt.local', origin: 'https://nxt.local' }))).toBeNull()
  })
})
