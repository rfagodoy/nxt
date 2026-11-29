import { describe, expect, it } from 'vitest'
import { ConflictException } from '@nestjs/common'
import { conflitoDeDuplicado, semDuplicado } from './duplicado'

const p2002 = (target: unknown) =>
  Object.assign(new Error('Unique constraint failed'), { code: 'P2002', meta: { target } })

describe('conflitoDeDuplicado', () => {
  it('número de contrato repetido vira 409 em português', () => {
    const c = conflitoDeDuplicado(p2002('ux_contracts_org_numero'), 'CT-1')
    expect(c).toBeInstanceOf(ConflictException)
    expect((c!.getResponse() as { message: string }).message).toBe(
      'Já existe um contrato com o número CT-1 nesta organização. Use outro número.',
    )
  })
  it('documento de parceiro repetido (alvo como lista)', () => {
    const c = conflitoDeDuplicado(p2002(['ux_partners_org_documento']), '12345678000195')
    expect((c!.getResponse() as { message: string }).message).toMatch(/CNPJ\/CPF 12345678000195/)
  })
  it('outro erro não é tratado', () => {
    expect(conflitoDeDuplicado(new Error('x'), 'a')).toBeNull()
    expect(conflitoDeDuplicado(p2002('outro_indice'), 'a')).toBeNull()
  })
  it('semDuplicado repassa o resultado e traduz o erro', async () => {
    await expect(semDuplicado(async () => 1, 'a')).resolves.toBe(1)
    await expect(
      semDuplicado(async () => {
        throw p2002('ux_contracts_org_numero')
      }, 'CT-9'),
    ).rejects.toBeInstanceOf(ConflictException)
  })
})
