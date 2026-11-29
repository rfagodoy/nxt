import { describe, expect, it } from 'vitest'
import { prontidao } from './prontidao'

describe('prontidao', () => {
  it('banco respondeu → 200 ok', async () => {
    expect(await prontidao(async () => [{ ok: 1 }])).toEqual({
      status: 200,
      corpo: { status: 'ok' },
    })
  })

  it('banco falhou → 503 sem detalhe', async () => {
    const r = await prontidao(async () => {
      throw new Error("Can't reach database server at sql01:1433")
    })
    expect(r).toEqual({ status: 503, corpo: { status: 'indisponivel' } })
  })

  it('banco travado → 503 no tempo limite', async () => {
    const r = await prontidao(() => new Promise(() => {}), 20)
    expect(r.status).toBe(503)
  })
})
