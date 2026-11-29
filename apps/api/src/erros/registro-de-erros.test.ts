import { describe, expect, it, vi } from 'vitest'
import {
  diasDeRetencao,
  montarRegistro,
  MAX_MENSAGEM,
  MAX_PILHA,
  RegistroDeErrosService,
} from './registro-de-erros.service'
import type { ErroInesperado } from './filtro-global'

const entrada = (erro: unknown): ErroInesperado => ({
  referencia: 'ab12cd34',
  metodo: 'POST',
  rota: '/api/contracts/:id',
  status: 500,
  usuarioId: 'u1',
  organizationId: 'o1',
  erro,
})

function bancoFalso() {
  return {
    erroRegistrado: {
      create: vi.fn(async () => ({})),
      deleteMany: vi.fn(async () => ({ count: 0 })),
      count: vi.fn(async () => 1),
      findMany: vi.fn(async () => [
        {
          id: 7n,
          criadoEm: new Date('2026-11-29T10:00:00Z'),
          referencia: 'ab12cd34',
          usuarioId: 'u1',
          metodo: 'GET',
          rota: '/api/x',
          status: 500,
          tipo: 'TypeError',
          mensagem: 'm',
          pilha: null,
          organizationId: 'o1',
        },
      ]),
    },
  }
}

describe('montarRegistro', () => {
  it('saneia mensagem e pilha', () => {
    const e = new Error('falhou com password=Segredo1 e Bearer abc.def.ghi')
    const r = montarRegistro(entrada(e))
    expect(r.mensagem).not.toContain('Segredo1')
    expect(r.mensagem).not.toContain('abc.def.ghi')
    expect(r.pilha).not.toContain('Segredo1')
    expect(r).toMatchObject({
      referencia: 'ab12cd34',
      usuarioId: 'u1',
      organizationId: 'o1',
      tipo: 'Error',
      status: 500,
    })
  })

  it('corta mensagem e pilha nos tetos', () => {
    const e = new Error('x'.repeat(5000))
    e.stack = 'y'.repeat(20000)
    const r = montarRegistro(entrada(e))
    expect(r.mensagem.length).toBe(MAX_MENSAGEM)
    expect(r.pilha!.length).toBe(MAX_PILHA)
  })

  it('valor que não é Error vira texto', () => {
    const r = montarRegistro(entrada('caiu'))
    expect(r).toMatchObject({ tipo: 'string', mensagem: 'caiu', pilha: null })
  })
})

describe('diasDeRetencao', () => {
  it.each([
    [undefined, 90],
    ['30', 30],
    ['0', 90],
    ['abc', 90],
    ['-5', 90],
  ])('%s → %i', (v, d) => {
    expect(diasDeRetencao(v)).toBe(d)
  })
})

describe('RegistroDeErrosService', () => {
  it('grava e expurga só uma vez por hora', async () => {
    const banco = bancoFalso()
    const svc = new RegistroDeErrosService(banco as never)
    await svc.registrar(entrada(new Error('a')))
    await svc.registrar(entrada(new Error('b')))
    expect(banco.erroRegistrado.create).toHaveBeenCalledTimes(2)
    expect(banco.erroRegistrado.deleteMany).toHaveBeenCalledTimes(1)
  })

  it('falha do banco não propaga', async () => {
    const banco = bancoFalso()
    banco.erroRegistrado.create.mockRejectedValueOnce(new Error('banco fora'))
    const svc = new RegistroDeErrosService(banco as never)
    vi.spyOn(
      (svc as unknown as { logger: { warn: () => void } }).logger,
      'warn',
    ).mockImplementation(() => {})
    await expect(svc.registrar(entrada(new Error('a')))).resolves.toBeUndefined()
  })

  it('lista só a organização pedida, com filtro por referência', async () => {
    const banco = bancoFalso()
    const svc = new RegistroDeErrosService(banco as never)
    const r = await svc.listar('o1', { referencia: ' ab12cd34 ', pagina: 2, porPagina: 10 })
    const arg = (
      banco.erroRegistrado.findMany.mock.calls[0] as unknown as [
        { where: unknown; skip: number; take: number },
      ]
    )[0]
    expect(arg.where).toEqual({ organizationId: 'o1', referencia: 'ab12cd34' })
    expect(arg.skip).toBe(10)
    expect(arg.take).toBe(10)
    expect(r.rows[0].id).toBe('7')
    expect(r.total).toBe(1)
  })
})
