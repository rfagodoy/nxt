import { describe, expect, it } from 'vitest'
import 'reflect-metadata'
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
  IsArray,
  validate,
} from 'class-validator'
import { Type, plainToInstance } from 'class-transformer'
import type { ValidationError } from 'class-validator'
import { excecaoDeValidacao, traduzirValidacao } from './mensagens-de-validacao'

const erro = (
  property: string,
  constraints: Record<string, string>,
  children: ValidationError[] = [],
): ValidationError => ({ property, constraints, children }) as ValidationError

describe('traduzirValidacao', () => {
  it.each([
    ['isString', 'nome must be a string', 'O campo "nome" precisa ser um texto.'],
    ['isNotEmpty', 'nome should not be empty', 'Preencha o campo "nome".'],
    ['isEmail', 'email must be an email', 'O campo "email" precisa ser um e-mail válido.'],
    ['isBoolean', 'ativo must be a boolean value', 'O campo "ativo" precisa ser sim ou não.'],
    ['isInt', 'porta must be an integer number', 'O campo "porta" precisa ser um número inteiro.'],
    ['isArray', 'itens must be an array', 'O campo "itens" precisa ser uma lista.'],
    [
      'whitelistValidation',
      'property extra should not exist',
      'O campo "extra" não é aceito aqui.',
    ],
    [
      'maxLength',
      'nome must be shorter than or equal to 120 characters',
      'O campo "nome" aceita no máximo 120 caracteres.',
    ],
    [
      'minLength',
      'senha must be longer than or equal to 8 characters',
      'O campo "senha" precisa ter pelo menos 8 caracteres.',
    ],
    [
      'isIn',
      'tipo must be one of the following values: A, B',
      'O campo "tipo" precisa ser um destes valores: A, B.',
    ],
    ['min', 'porta must not be less than 1', 'O campo "porta" precisa ser no mínimo 1.'],
    ['max', 'porta must not be greater than 65535', 'O campo "porta" precisa ser no máximo 65535.'],
    ['algoNovo', 'x must be something weird', 'O campo "x" está com valor inválido.'],
  ])('%s', (chave, padrao, esperado) => {
    const campo = padrao.startsWith('property ') ? padrao.split(' ')[1] : padrao.split(' ')[0]
    expect(traduzirValidacao([erro(campo, { [chave]: padrao })])).toEqual([esperado])
  })

  it('"each value in" também é traduzido', () => {
    expect(
      traduzirValidacao([erro('tags', { isString: 'each value in tags must be a string' })]),
    ).toEqual(['Cada item do campo "tags" precisa ser um texto.'])
  })

  it('mensagem própria do DTO passa intacta', () => {
    expect(traduzirValidacao([erro('email', { isEmail: 'Informe um e-mail válido.' })])).toEqual([
      'Informe um e-mail válido.',
    ])
  })

  it('erro aninhado mostra o caminho com o item em base 1', () => {
    const filho = erro('nome', { isString: 'nome must be a string' })
    const item = { property: '0', children: [filho] } as ValidationError
    const r = traduzirValidacao([{ property: 'partes', children: [item] } as ValidationError])
    expect(r).toEqual(['O campo "partes › 1 › nome" precisa ser um texto.'])
  })

  it('excecaoDeValidacao devolve 400 com a lista', () => {
    const e = excecaoDeValidacao([erro('nome', { isString: 'nome must be a string' })])
    expect(e.getStatus()).toBe(400)
    expect((e.getResponse() as { message: string[] }).message).toEqual([
      'O campo "nome" precisa ser um texto.',
    ])
  })
})

class Parte {
  @IsString() nome!: string
}
class Exemplo {
  @IsString() @MaxLength(5) nome!: string
  @IsOptional() @IsEmail() email?: string
  @IsOptional() @IsIn(['A', 'B']) tipo?: string
  @IsOptional() @MinLength(3) apelido?: string
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => Parte) partes?: Parte[]
}

describe('com o class-validator de verdade', () => {
  it('nenhuma frase em inglês chega ao usuário', async () => {
    const obj = plainToInstance(Exemplo, {
      nome: 'abcdefg',
      email: 'x',
      tipo: 'C',
      apelido: 'a',
      partes: [{ nome: 3 }],
    })
    const msgs = traduzirValidacao(
      await validate(obj, { whitelist: true, forbidNonWhitelisted: true }),
    )
    expect(msgs.length).toBe(5)
    for (const m of msgs) expect(m).not.toMatch(/\b(must|should|property)\b/)
    expect(msgs).toContain('O campo "nome" aceita no máximo 5 caracteres.')
    expect(msgs).toContain('O campo "partes › 1 › nome" precisa ser um texto.')
  })
})
