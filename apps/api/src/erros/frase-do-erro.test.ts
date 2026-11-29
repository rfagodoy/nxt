import { describe, expect, it } from 'vitest'
import { BadRequestException } from '@nestjs/common'
import { fraseDoErro } from './frase-do-erro'

describe('fraseDoErro (erro dentro de um lote, como a importação)', () => {
  it('erro esperado mostra a frase da regra', () => {
    expect(fraseDoErro(new BadRequestException('CNPJ inválido'), 'r1')).toBe('CNPJ inválido')
    const p2002 = Object.assign(new Error('Unique constraint failed on dbo.partners_doc_key'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    })
    expect(fraseDoErro(p2002, 'r1')).toBe('Já existe um registro com esses dados.')
  })

  it('erro inesperado vira frase genérica com a referência, sem o texto do banco', () => {
    const f = fraseDoErro(
      Object.assign(new Error('Invalid `prisma.contract.create()` invocation: dbo.contracts'), {
        name: 'PrismaClientValidationError',
      }),
      'ab12cd34',
    )
    expect(f).toBe(
      'Não foi possível gravar esta linha por um erro no sistema. Código de referência: ab12cd34.',
    )
    expect(f).not.toMatch(/prisma|dbo/i)
  })

  it('sem referência não cita código', () => {
    expect(fraseDoErro(new Error('x'))).toBe(
      'Não foi possível gravar esta linha por um erro no sistema.',
    )
  })

  it('lista de mensagens do Nest vira uma frase só', () => {
    expect(fraseDoErro(new BadRequestException({ message: ['a.', 'b.'] }))).toBe('a. b.')
  })
})
