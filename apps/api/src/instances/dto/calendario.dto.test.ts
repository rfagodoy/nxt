import 'reflect-metadata'
import { describe, expect, it } from 'vitest'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { CalendarioDto } from './calendario.dto'
import { DuplicarTelaDto } from '../../screens/dto/screen.dto'

const OPCOES = { whitelist: true, forbidNonWhitelisted: true }
const erros = async <T extends object>(cls: new () => T, corpo: unknown) =>
  (await validate(plainToInstance(cls, corpo) as object, OPCOES)).map((e) => e.property)

/** O que a tela Sistema › Calendário manda hoje (o objeto que o GET devolveu, editado). */
const DA_TELA = {
  workdays: [1, 2, 3, 4, 5],
  startMinute: 540,
  endMinute: 1080,
  breakStartMinute: null,
  breakEndMinute: null,
  tzOffsetMinutes: -180,
  days: [{ date: '2026-12-25', name: 'Natal', kind: 'NACIONAL' }],
  holidays: ['2026-12-25'],
}

describe('CalendarioDto (S-21)', () => {
  it('aceita o corpo que a tela manda', async () => {
    expect(await erros(CalendarioDto, DA_TELA)).toEqual([])
    expect(
      await erros(CalendarioDto, { ...DA_TELA, breakStartMinute: 720, breakEndMinute: 780 }),
    ).toEqual([])
  })
  it('recusa campo a mais', async () => {
    expect(await erros(CalendarioDto, { ...DA_TELA, admin: true })).toContain('admin')
  })
  it('recusa dia da semana fora de 0–6 e minuto fora do dia', async () => {
    expect(await erros(CalendarioDto, { ...DA_TELA, workdays: [9] })).toContain('workdays')
    expect(await erros(CalendarioDto, { ...DA_TELA, startMinute: 5000 })).toContain('startMinute')
  })
  it('recusa dia não útil malformado', async () => {
    expect(
      await erros(CalendarioDto, {
        ...DA_TELA,
        days: [{ date: '25/12', name: 'x', kind: 'NACIONAL' }],
      }),
    ).toContain('days')
    expect(
      await erros(CalendarioDto, {
        ...DA_TELA,
        days: [{ date: '2026-12-25', name: 'x', kind: 'OUTRO' }],
      }),
    ).toContain('days')
  })
})

describe('DuplicarTelaDto (S-21)', () => {
  it('aceita vazio e nome', async () => {
    expect(await erros(DuplicarTelaDto, {})).toEqual([])
    expect(await erros(DuplicarTelaDto, { name: 'Cópia' })).toEqual([])
  })
  it('recusa campo a mais e nome que não é texto', async () => {
    expect(await erros(DuplicarTelaDto, { x: 1 })).toContain('x')
    expect(await erros(DuplicarTelaDto, { name: 3 })).toContain('name')
  })
})
