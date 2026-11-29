import { describe, expect, it, vi } from 'vitest'
import { semCache } from './sem-cache'

describe('semCache', () => {
  it('toda resposta da API sai com no-store', () => {
    const headers: Record<string, string> = {}
    const res = {
      setHeader: (k: string, v: string) => {
        headers[k.toLowerCase()] = v
      },
    }
    const next = vi.fn()
    semCache({} as never, res as never, next)
    expect(headers['cache-control']).toBe('no-store')
    expect(headers['pragma']).toBe('no-cache')
    expect(next).toHaveBeenCalled()
  })
})
