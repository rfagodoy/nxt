import { BadRequestException } from '@nestjs/common'
import type { ValidationError } from 'class-validator'

/* Mensagens de validação em português (F-01).
 *
 * Os DTOs têm ~520 decorators do class-validator e só uns poucos com `message:` próprio;
 * o resto chegava à tela como "nome must be a string". Em vez de editar cada decorator
 * (e esquecer o próximo), a tradução é central: o `ValidationPipe` entrega os erros
 * aqui, e cada restrição vira uma frase pela CHAVE (isString, maxLength…), não pelo
 * texto. A mensagem própria de um DTO — sempre em português — passa intacta: ela é
 * reconhecida por não ter o "must/should" das frases padrão da biblioteca. */

type Frase = (campo: string, padrao: string, cada: boolean) => string

const numero = (padrao: string): string => padrao.match(/-?\d+(?:\.\d+)?/)?.[0] ?? ''
const valores = (padrao: string): string => padrao.split(/following values:\s*/)[1]?.trim() ?? ''

const sujeito = (campo: string, cada: boolean) =>
  cada ? `Cada item do campo "${campo}"` : `O campo "${campo}"`

const FRASES: Record<string, Frase> = {
  isString: (c, _p, e) => `${sujeito(c, e)} precisa ser um texto.`,
  isNotEmpty: (c, _p, e) =>
    e ? `Nenhum item do campo "${c}" pode ficar vazio.` : `Preencha o campo "${c}".`,
  isDefined: (c) => `Preencha o campo "${c}".`,
  isEmail: (c, _p, e) => `${sujeito(c, e)} precisa ser um e-mail válido.`,
  isBoolean: (c, _p, e) => `${sujeito(c, e)} precisa ser sim ou não.`,
  isInt: (c, _p, e) => `${sujeito(c, e)} precisa ser um número inteiro.`,
  isNumber: (c, _p, e) => `${sujeito(c, e)} precisa ser um número.`,
  isPositive: (c, _p, e) => `${sujeito(c, e)} precisa ser maior que zero.`,
  isArray: (c) => `O campo "${c}" precisa ser uma lista.`,
  isObject: (c, _p, e) => `${sujeito(c, e)} está em formato inválido.`,
  nestedValidation: (c) => `O campo "${c}" está em formato inválido.`,
  isIn: (c, p, e) => `${sujeito(c, e)} precisa ser um destes valores: ${valores(p)}.`,
  isEnum: (c, p, e) => `${sujeito(c, e)} precisa ser um destes valores: ${valores(p)}.`,
  min: (c, p, e) => `${sujeito(c, e)} precisa ser no mínimo ${numero(p)}.`,
  max: (c, p, e) => `${sujeito(c, e)} precisa ser no máximo ${numero(p)}.`,
  minLength: (c, p, e) => `${sujeito(c, e)} precisa ter pelo menos ${numero(p)} caracteres.`,
  maxLength: (c, p, e) => `${sujeito(c, e)} aceita no máximo ${numero(p)} caracteres.`,
  arrayMinSize: (c, p) => `O campo "${c}" precisa ter pelo menos ${numero(p)} item(ns).`,
  arrayMaxSize: (c, p) => `O campo "${c}" aceita no máximo ${numero(p)} item(ns).`,
  arrayNotEmpty: (c) => `O campo "${c}" precisa ter pelo menos um item.`,
  isDateString: (c, _p, e) => `${sujeito(c, e)} precisa ser uma data válida.`,
  isISO8601: (c, _p, e) => `${sujeito(c, e)} precisa ser uma data válida.`,
  isDate: (c, _p, e) => `${sujeito(c, e)} precisa ser uma data válida.`,
  isUUID: (c, _p, e) => `${sujeito(c, e)} está em formato inválido.`,
  matches: (c, _p, e) => `${sujeito(c, e)} está em formato inválido.`,
  whitelistValidation: (c) => `O campo "${c}" não é aceito aqui.`,
}

/** A frase é a padrão (em inglês) da biblioteca? */
const ehPadrao = (msg: string) => /\b(must|should)\b/.test(msg)

/** Caminho legível: índices de lista em base 1 e separador visual. */
const caminho = (partes: string[]) =>
  partes.map((p) => (/^\d+$/.test(p) ? String(Number(p) + 1) : p)).join(' › ')

function traduzir(chave: string, padrao: string, campo: string): string {
  if (!ehPadrao(padrao)) return padrao
  const cada = /^each value in /.test(padrao)
  const frase = FRASES[chave]
  return frase ? frase(campo, padrao, cada) : `O campo "${campo}" está com valor inválido.`
}

export function traduzirValidacao(erros: ValidationError[], pai: string[] = []): string[] {
  const saida: string[] = []
  for (const e of erros) {
    const partes = [...pai, e.property]
    for (const [chave, padrao] of Object.entries(e.constraints ?? {})) {
      saida.push(traduzir(chave, padrao, caminho(partes)))
    }
    if (e.children?.length) saida.push(...traduzirValidacao(e.children, partes))
  }
  return saida
}

/** `exceptionFactory` do ValidationPipe: mesmo formato de antes (`message: string[]`). */
export function excecaoDeValidacao(erros: ValidationError[]): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: traduzirValidacao(erros),
    error: 'Dados inválidos',
  })
}
