import { describe, it, expect } from 'vitest'
import { recusaDaPlanilha } from './import.service'

/* A planilha de parceiros não tem colunas de endereço: o endereço obrigatório para ativar
   não pode barrar a importação (seria impossível importar parceiro ativo). O resto dos
   obrigatórios da tela padrão continua valendo (S-22). */
describe('recusaDaPlanilha', () => {
  const endereco = [
    { secao: 'endereco', campo: 'CEP' },
    { secao: 'endereco', campo: 'Cidade' },
  ]

  it('parceiro: faltar só endereço não recusa a linha', () => {
    expect(
      recusaDaPlanilha('FORNECEDOR', {
        code: 'CAMPOS_OBRIGATORIOS',
        message: 'Para ativar, preencha: “CEP”, “Cidade”.',
        campos: endereco,
      }),
    ).toBeNull()
  })

  it('parceiro: o que a planilha traz continua obrigatório, sem citar o endereço', () => {
    const r = recusaDaPlanilha('FORNECEDOR', {
      code: 'CAMPOS_OBRIGATORIOS',
      message: 'Para ativar, preencha: “CNPJ”, “CEP”, “Cidade”.',
      campos: [{ secao: 'identificacao', campo: 'CNPJ' }, ...endereco],
    })
    expect(r).toBe('Para ativar, preencha “CNPJ”.')
  })

  it('contrato: nada é dispensado', () => {
    const resposta = {
      code: 'CAMPOS_OBRIGATORIOS',
      message: 'Para ativar, preencha “Objeto”.',
      campos: [{ secao: 'dados', campo: 'Objeto' }],
    }
    expect(recusaDaPlanilha('CONTRATO', resposta)).toBe('Para ativar, preencha “Objeto”.')
  })

  it('recusa que não é de obrigatórios fica como está', () => {
    expect(recusaDaPlanilha('FORNECEDOR', { code: 'PARTE_RESTRITA', message: 'x' })).toBeUndefined()
    expect(recusaDaPlanilha('FORNECEDOR', undefined)).toBeUndefined()
  })
})
