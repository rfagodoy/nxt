import { describe, expect, it } from 'vitest'
import { FalhaDaApi, mensagemDeFalha, textoDoErro } from './mensagem-de-erro'

describe('textoDoErro', () => {
  it('4xx: o motivo da API', () => {
    expect(textoDoErro(400, { message: 'Informe o nome.' }, null, 'Não foi possível salvar')).toBe(
      'Não foi possível salvar: Informe o nome.',
    )
    expect(textoDoErro(400, { message: ['A.', 'B.'] }, null, 'Não foi possível salvar')).toBe(
      'Não foi possível salvar: A.; B.',
    )
  })

  it('500: frase fixa com o código de referência do corpo', () => {
    const t = textoDoErro(
      500,
      { message: 'qualquer coisa', referencia: 'ab12cd34' },
      null,
      'Não foi possível salvar',
    )
    expect(t).toBe(
      'Não foi possível salvar por um erro no sistema. Tente de novo; se continuar, informe ao suporte o código ab12cd34.',
    )
  })

  it('500: referência pelo cabeçalho quando o corpo não tem', () => {
    expect(textoDoErro(500, null, 'zz99', 'Falhou')).toContain('código zz99')
  })

  it('500 sem referência nenhuma: só a frase fixa, sem texto do servidor', () => {
    expect(textoDoErro(500, { message: 'TypeError: x is undefined' }, null, 'Falhou')).toBe(
      'Falhou por um erro no sistema. Tente de novo em instantes.',
    )
  })

  it('503 com frase do servidor (serviço de fora): mostra a frase', () => {
    expect(
      textoDoErro(503, { message: 'Não foi possível consultar o Banco Central.' }, null, 'Falhou'),
    ).toBe('Falhou: Não foi possível consultar o Banco Central.')
  })

  it('sem corpo legível: código do erro', () => {
    expect(textoDoErro(404, null, null, 'Falhou')).toBe('Falhou (erro 404).')
  })
})

describe('mensagemDeFalha', () => {
  it('só a mensagem de FalhaDaApi aparece', () => {
    expect(mensagemDeFalha(new FalhaDaApi('Tipo de arquivo não aceito.'), 'Falha no upload')).toBe(
      'Tipo de arquivo não aceito.',
    )
  })
  it('erro qualquer (rede, código) vira a frase padrão', () => {
    expect(mensagemDeFalha(new TypeError('Failed to fetch'), 'Falha no upload')).toBe(
      'Falha no upload. Confira a conexão e tente de novo.',
    )
    expect(mensagemDeFalha('x', 'Falha no upload')).toBe(
      'Falha no upload. Confira a conexão e tente de novo.',
    )
  })
})
