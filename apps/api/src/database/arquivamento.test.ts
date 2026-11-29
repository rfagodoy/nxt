import { describe, expect, it } from 'vitest'
import { ConflictException } from '@nestjs/common'
import {
  conferirNaoArquivado,
  dadosDeArquivar,
  dadosDeRestaurar,
  filtroDeArquivados,
  motivoParaNaoArquivar,
  motivoParaNaoRestaurar,
  mudancasDoArquivamento,
  statusAoRestaurarWorkflow,
} from './arquivamento'

const em = new Date('2026-11-29T17:32:00Z') // 14:32 em Brasília

describe('regras do arquivamento', () => {
  it('arquiva o que está em uso; recusa arquivar de novo, dizendo quando e por quem', () => {
    expect(motivoParaNaoArquivar('contrato', { arquivadoEm: null })).toBeNull()
    expect(motivoParaNaoArquivar('contrato', { arquivadoEm: em, arquivadoPor: 'Ana' })).toBe(
      'Este contrato já foi arquivado por Ana em 29/11/2026 às 14:32.',
    )
  })
  it('restaura só o que está arquivado', () => {
    expect(motivoParaNaoRestaurar('parceiro', { arquivadoEm: em })).toBeNull()
    expect(motivoParaNaoRestaurar('parceiro', { arquivadoEm: null })).toBe(
      'Este parceiro não está arquivado.',
    )
  })
  it('alterar registro arquivado é 409', () => {
    expect(() => conferirNaoArquivado('contrato', { arquivadoEm: em })).toThrow(ConflictException)
    expect(() => conferirNaoArquivado('contrato', { arquivadoEm: null })).not.toThrow()
  })
  it('dados de gravação', () => {
    expect(dadosDeArquivar({ nome: 'Ana', id: 'u1' }, em)).toEqual({
      arquivadoEm: em,
      arquivadoPor: 'Ana',
      arquivadoPorId: 'u1',
    })
    expect(dadosDeRestaurar()).toEqual({
      arquivadoEm: null,
      arquivadoPor: null,
      arquivadoPorId: null,
    })
  })
  it('trilha com antes e depois', () => {
    expect(mudancasDoArquivamento('ARQUIVADO', { arquivadoEm: null }, em, { nome: 'Ana' })).toEqual(
      [
        {
          field: 'arquivamento',
          label: 'Arquivamento',
          before: 'Em uso',
          after: 'Arquivado em 29/11/2026 às 14:32 por Ana',
        },
      ],
    )
    expect(
      mudancasDoArquivamento('RESTAURADO', { arquivadoEm: em, arquivadoPor: 'Ana' }, null, {
        nome: 'Bia',
      }),
    ).toEqual([
      {
        field: 'arquivamento',
        label: 'Arquivamento',
        before: 'Arquivado em 29/11/2026 às 14:32 por Ana',
        after: 'Em uso',
      },
    ])
  })
  it('listas escondem arquivados, a menos que peçam', () => {
    expect(filtroDeArquivados()).toEqual({ arquivadoEm: null })
    expect(filtroDeArquivados(false)).toEqual({ arquivadoEm: null })
    expect(filtroDeArquivados(true)).toEqual({})
    expect(filtroDeArquivados('true')).toEqual({})
  })
  it('workflow restaurado nunca volta ativo sozinho', () => {
    expect(statusAoRestaurarWorkflow('DRAFT')).toBe('DRAFT')
    expect(statusAoRestaurarWorkflow('INACTIVE')).toBe('INACTIVE')
    expect(statusAoRestaurarWorkflow('ACTIVE')).toBe('INACTIVE')
    expect(statusAoRestaurarWorkflow(null)).toBe('INACTIVE')
  })
})
