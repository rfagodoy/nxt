import { describe, expect, it, vi } from 'vitest'
import { BadRequestException, type ArgumentsHost } from '@nestjs/common'
import { FiltroGlobalDeErros, type ErroInesperado } from './filtro-global'
import { contextoRequisicao } from '../observability/structured-logger'
import { FRASE_ERRO_INESPERADO } from './classificar-erro'

function cenario(user?: Record<string, unknown>) {
  const res = {
    headersSent: false,
    statusCode: 0,
    body: undefined as unknown,
    getHeader: () => undefined,
    status(s: number) {
      this.statusCode = s
      return this
    },
    json(b: unknown) {
      this.body = b
      return this
    },
    end: vi.fn(),
  }
  const req = {
    method: 'POST',
    originalUrl: '/api/contracts/ckz9abcdefghijklmnopqrstu/aditivos',
    user,
  }
  const host = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ArgumentsHost
  return { res, host }
}

describe('FiltroGlobalDeErros', () => {
  it('inesperado: 500, frase genérica, referência, e entrega à guarda', async () => {
    const registrados: ErroInesperado[] = []
    const filtro = new FiltroGlobalDeErros({
      registrar: async (e) => {
        registrados.push(e)
      },
    })
    vi.spyOn(
      (filtro as unknown as { logger: { error: () => void } }).logger,
      'error',
    ).mockImplementation(() => {})
    const { res, host } = cenario({ sub: 'u1', org_id: 'o1' })

    contextoRequisicao.run({ requestId: 'ab12cd34' }, () =>
      filtro.catch(new Error('SELECT * FROM dbo.x falhou'), host),
    )

    expect(res.statusCode).toBe(500)
    expect(res.body).toEqual({
      statusCode: 500,
      message: FRASE_ERRO_INESPERADO,
      referencia: 'ab12cd34',
    })
    expect(JSON.stringify(res.body)).not.toContain('dbo')
    expect(registrados).toHaveLength(1)
    expect(registrados[0]).toMatchObject({
      referencia: 'ab12cd34',
      metodo: 'POST',
      rota: '/api/contracts/:id/aditivos',
      usuarioId: 'u1',
      organizationId: 'o1',
    })
  })

  it('esperado: mantém 4xx e não registra', () => {
    const registrar = vi.fn(async () => {})
    const filtro = new FiltroGlobalDeErros({ registrar })
    const { res, host } = cenario()
    contextoRequisicao.run({ requestId: 'r1' }, () =>
      filtro.catch(new BadRequestException('Informe o nome.'), host),
    )
    expect(res.statusCode).toBe(400)
    expect(res.body).toMatchObject({ message: 'Informe o nome.', referencia: 'r1' })
    expect(registrar).not.toHaveBeenCalled()
  })

  it('falha da guarda não muda a resposta', () => {
    const filtro = new FiltroGlobalDeErros({
      registrar: async () => {
        throw new Error('banco fora')
      },
    })
    vi.spyOn(
      (filtro as unknown as { logger: { error: () => void } }).logger,
      'error',
    ).mockImplementation(() => {})
    const { res, host } = cenario()
    filtro.catch(new Error('x'), host)
    expect(res.statusCode).toBe(500)
  })

  it('resposta já iniciada só é encerrada', () => {
    const filtro = new FiltroGlobalDeErros()
    vi.spyOn(
      (filtro as unknown as { logger: { error: () => void } }).logger,
      'error',
    ).mockImplementation(() => {})
    const { res, host } = cenario()
    res.headersSent = true
    filtro.catch(new Error('x'), host)
    expect(res.end).toHaveBeenCalled()
    expect(res.statusCode).toBe(0)
  })
})
