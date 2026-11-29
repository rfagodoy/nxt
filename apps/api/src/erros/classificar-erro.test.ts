import { describe, expect, it } from 'vitest'
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  InternalServerErrorException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import { classificarErro, FRASE_ERRO_INESPERADO } from './classificar-erro'

const prisma = (
  code: string,
  message = 'Invalid `prisma.user.create()` invocation: Unique constraint failed on the constraint: `dbo.users`',
) =>
  Object.assign(new Error(message), {
    name: 'PrismaClientKnownRequestError',
    code,
    clientVersion: '6.2.1',
  })

describe('classificarErro', () => {
  it('erro esperado mantém o status e a frase da regra', () => {
    const r = classificarErro(new BadRequestException('Informe o nome.'))
    expect(r.status).toBe(400)
    expect(r.corpo.message).toBe('Informe o nome.')
    expect(r.inesperado).toBe(false)
  })

  it('403 e 404 continuam 4xx', () => {
    expect(classificarErro(new ForbiddenException()).status).toBe(403)
    expect(classificarErro(new NotFoundException('Contrato não encontrado.')).corpo.message).toBe(
      'Contrato não encontrado.',
    )
  })

  it('erro inesperado vira 500 com frase genérica', () => {
    const r = classificarErro(new TypeError("Cannot read properties of undefined (reading 'id')"))
    expect(r.status).toBe(500)
    expect(r.corpo).toEqual({ statusCode: 500, message: FRASE_ERRO_INESPERADO })
    expect(r.inesperado).toBe(true)
  })

  it('HttpException 5xx não vaza o texto', () => {
    const r = classificarErro(new InternalServerErrorException('senha do banco errada'))
    expect(r.status).toBe(500)
    expect(r.corpo.message).toBe(FRASE_ERRO_INESPERADO)
    expect(r.inesperado).toBe(true)
  })

  it('serviço de fora indisponível (502/503) mantém a frase de quem lançou', () => {
    const r = classificarErro(
      new ServiceUnavailableException('Não foi possível consultar o Banco Central.'),
    )
    expect(r.status).toBe(503)
    expect(r.corpo.message).toBe('Não foi possível consultar o Banco Central.')
    expect(r.inesperado).toBe(false)
    expect(
      classificarErro(new HttpException('Serviço de CEP indisponível', 502)).corpo.message,
    ).toBe('Serviço de CEP indisponível')
  })

  it.each([
    ['P2002', 409],
    ['P2003', 409],
    ['P2025', 404],
  ])('Prisma %s → %i, sem o texto do banco', (code, status) => {
    const r = classificarErro(prisma(code))
    expect(r.status).toBe(status)
    expect(String(r.corpo.message)).not.toMatch(/dbo|prisma|constraint/i)
    expect(r.inesperado).toBe(false)
  })

  it('outro código do Prisma é inesperado', () => {
    const r = classificarErro(prisma('P1001', "Can't reach database server"))
    expect(r.status).toBe(500)
    expect(r.inesperado).toBe(true)
  })

  it.each([['texto'], [null], [undefined], [42]])('valor que não é erro (%s) → 500', (v) => {
    expect(classificarErro(v).status).toBe(500)
  })

  it('corpo de objeto do Nest é preservado (lista de validação)', () => {
    const r = classificarErro(
      new BadRequestException({ statusCode: 400, message: ['a', 'b'], error: 'Bad Request' }),
    )
    expect(r.corpo.message).toEqual(['a', 'b'])
  })
})

describe('frase padrão do Nest em inglês vira português (F-01)', () => {
  it.each([
    [new ForbiddenException(), 403, 'Você não tem permissão para fazer isto.'],
    [new NotFoundException('Cannot GET /api/nada'), 404, 'Não encontrado.'],
    [
      new HttpException('ThrottlerException: Too Many Requests', 429),
      429,
      'Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.',
    ],
    [
      new PayloadTooLargeException('File too large'),
      413,
      'O arquivo ou os dados enviados passam do tamanho permitido.',
    ],
    [new UnauthorizedException(), 401, 'Sua sessão terminou. Entre de novo.'],
    [new BadRequestException(), 400, 'Dados inválidos.'],
  ])('%#', (erro, status, frase) => {
    const r = classificarErro(erro)
    expect(r.status).toBe(status)
    expect(r.corpo.message).toBe(frase)
  })

  it('frase própria em português não é trocada', () => {
    expect(classificarErro(new ForbiddenException('Só administradores.')).corpo.message).toBe(
      'Só administradores.',
    )
    expect(classificarErro(new UnauthorizedException('Credenciais inválidas')).corpo.message).toBe(
      'Credenciais inválidas',
    )
  })
})
