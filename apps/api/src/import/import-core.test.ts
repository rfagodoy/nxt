import { describe, it, expect } from 'vitest'
import {
  COLUNAS_PARCEIRO,
  avaliarContrato,
  avaliarParceiro,
  chaveDeTitulo,
  cnpjValido,
  cpfValido,
  dataISO,
  linhaVazia,
  marcarDuplicadasNoArquivo,
  numero,
} from './import-core'

/* Planilha de cliente não parece com planilha de exemplo. Estes testes são o
   inventário do que aparece de verdade: data em três formatos, valor com R$ e vírgula,
   documento com máscara, título de coluna com acento faltando, linha em branco no fim.
   Aceitar tudo isso é requisito; gravar lixo em silêncio é o que não pode acontecer. */

describe('chaveDeTitulo', () => {
  it('casa títulos que o usuário digitaria de formas diferentes', () => {
    const esperado = chaveDeTitulo('Razão social')
    for (const t of [
      'razao social',
      'RAZÃO SOCIAL',
      ' Razão  Social ',
      'razão_social',
      'Razao-Social',
    ]) {
      expect(chaveDeTitulo(t), t).toBe(esperado)
    }
  })
})

describe('dataISO', () => {
  it('aceita dd/mm/aaaa', () => {
    expect(dataISO('01/03/2015')).toBe('2015-03-01')
    expect(dataISO('1/3/2015')).toBe('2015-03-01')
  })

  it('aceita ISO e separadores alternativos', () => {
    expect(dataISO('2015-03-01')).toBe('2015-03-01')
    expect(dataISO('01.03.2015')).toBe('2015-03-01')
  })

  it('aceita a data serial do Excel', () => {
    expect(dataISO('45292')).toBe('2024-01-01')
  })

  it('distingue "não informado" de "informado errado"', () => {
    expect(dataISO('')).toBeUndefined()
    expect(dataISO(null)).toBeUndefined()
    expect(dataISO('31/02/2024')).toBeNull() // fevereiro não tem 31
    expect(dataISO('ontem')).toBeNull()
  })

  it('valida o último dia do mês', () => {
    expect(dataISO('29/02/2024')).toBe('2024-02-29') // bissexto
    expect(dataISO('29/02/2023')).toBeNull()
  })
})

describe('numero', () => {
  it('aceita o formato brasileiro', () => {
    expect(numero('120.000,00')).toBe(120000)
    expect(numero('1.234.567,89')).toBe(1234567.89)
    expect(numero('1234,56')).toBe(1234.56)
  })

  it('aceita o formato americano', () => {
    expect(numero('120000.00')).toBe(120000)
    expect(numero('1,234,567.89')).toBe(1234567.89)
  })

  it('limpa R$ e espaços', () => {
    expect(numero('R$ 1.500,00')).toBe(1500)
  })

  it('entende negativo entre parênteses (contabilidade)', () => {
    expect(numero('(1.500,00)')).toBe(-1500)
  })

  it('RECUSA quando não fecha como milhar nem como decimal', () => {
    // grupos de tamanhos incompatíveis: nem 1.234.567 (milhar) nem 1.2345 (decimal)
    expect(numero('1.2345.678')).toBeNull()
  })

  it('assume milhar quando o grupo tem exatamente 3 dígitos (viés pt-BR, declarado)', () => {
    expect(numero('1.234')).toBe(1234)
    expect(numero('12.345.678')).toBe(12345678)
  })

  it('assume decimal quando o grupo NÃO tem 3 dígitos (milhar seria impossível)', () => {
    expect(numero('1.2345')).toBe(1.2345)
    expect(numero('1.23')).toBe(1.23)
  })

  it('distingue vazio de inválido', () => {
    expect(numero('')).toBeUndefined()
    expect(numero('abc')).toBeNull()
  })
})

describe('documentos', () => {
  it('valida CNPJ com e sem máscara', () => {
    expect(cnpjValido('11.222.333/0001-81')).toBe(true)
    expect(cnpjValido('11222333000181')).toBe(true)
    expect(cnpjValido('11.222.333/0001-99')).toBe(false)
    expect(cnpjValido('11111111111111')).toBe(false)
  })

  it('valida CPF com e sem máscara', () => {
    expect(cpfValido('529.982.247-25')).toBe(true)
    expect(cpfValido('52998224725')).toBe(true)
    expect(cpfValido('529.982.247-26')).toBe(false)
    expect(cpfValido('11111111111')).toBe(false)
  })
})

describe('avaliarParceiro', () => {
  const ok = { categoria: 'PJ_BR', razaoSocial: 'Acme LTDA', documento: '11.222.333/0001-81' }

  it('aceita a linha completa e limpa o documento', () => {
    const r = avaliarParceiro(ok, 2)
    expect(r.problemas).toEqual([])
    expect(r.dados?.documento).toBe('11222333000181')
    expect(r.dados?.status).toBe('EM_CADASTRAMENTO')
    expect(r.chave).toBe('11222333000181')
  })

  it('cobra CNPJ de PJ_BR e acusa dígito errado', () => {
    expect(avaliarParceiro({ ...ok, documento: '' }, 2).problemas[0].mensagem).toMatch(
      /CNPJ é obrigatório/,
    )
    expect(
      avaliarParceiro({ ...ok, documento: '11.222.333/0001-99' }, 2).problemas[0].mensagem,
    ).toMatch(/inválido/)
  })

  it('aceita variações de escrita da situação', () => {
    expect(avaliarParceiro({ ...ok, status: 'ativa' }, 2).dados?.status).toBe('ATIVO')
    expect(avaliarParceiro({ ...ok, status: 'Em Cadastramento' }, 2).dados?.status).toBe(
      'EM_CADASTRAMENTO',
    )
  })

  it('não exige documento de parceiro estrangeiro', () => {
    const r = avaliarParceiro({ categoria: 'PJ_EST', razaoSocial: 'Acme Corp' }, 2)
    expect(r.problemas).toEqual([])
    expect(r.chave).toBe('nome:acme corp')
  })

  it('junta TODOS os problemas da linha, não só o primeiro', () => {
    const r = avaliarParceiro({ categoria: 'XPTO', razaoSocial: '', documento: '123' }, 5)
    expect(r.problemas.length).toBeGreaterThanOrEqual(2)
    expect(r.dados).toBeNull()
    expect(r.problemas.every((p) => p.linha === 5)).toBe(true)
  })
})

describe('endereço na planilha de parceiros (decisão do PO de 29/11/2026)', () => {
  const base = { categoria: 'PJ_BR', razaoSocial: 'Acme LTDA', documento: '11.222.333/0001-81' }
  const endBR = {
    cep: '01310100',
    logradouro: 'Av. Paulista',
    numero: '1000',
    complemento: 'Sala 1',
    bairro: 'Bela Vista',
    cidade: 'São Paulo',
    estado: 'sp',
  }

  it('o modelo traz as colunas na ordem de um endereço brasileiro, depois as do estrangeiro', () => {
    const titulos = COLUNAS_PARCEIRO.map((c) => c.titulo)
    const ordem = [
      'CEP',
      'Logradouro',
      'Número',
      'Complemento',
      'Bairro',
      'Cidade',
      'UF',
      'Endereço linha 1',
      'Endereço linha 2',
      'País do endereço',
    ]
    const posicoes = ordem.map((t) => titulos.indexOf(t))
    expect(posicoes.every((i) => i >= 0)).toBe(true)
    expect([...posicoes].sort((a, b) => a - b)).toEqual(posicoes)
    expect(titulos).toContain('País de origem')
    /* nenhum título repetido depois de normalizado: a tela casa o cabeçalho por ele */
    const chaves = titulos.map(chaveDeTitulo)
    expect(new Set(chaves).size).toBe(chaves.length)
  })

  it('grava o endereço brasileiro com as chaves da tela, CEP com máscara e UF em maiúscula', () => {
    const r = avaliarParceiro({ ...base, ...endBR }, 2)
    expect(r.problemas).toEqual([])
    expect(r.dados?.endereco).toEqual({
      cep: '01310-100',
      estado: 'SP',
      logradouro: 'Av. Paulista',
      numero: '1000',
      complemento: 'Sala 1',
      bairro: 'Bela Vista',
      cidade: 'São Paulo',
      address1: '',
      address2: '',
      pais_endereco: '',
    })
  })

  it('aceita CEP com hífen e o CEP que o Excel guardou como número (sem o zero à esquerda)', () => {
    expect(avaliarParceiro({ ...base, ...endBR, cep: '01310-100' }, 2).dados?.endereco?.cep).toBe(
      '01310-100',
    )
    expect(avaliarParceiro({ ...base, ...endBR, cep: 1310100 }, 2).dados?.endereco?.cep).toBe(
      '01310-100',
    )
  })

  it('recusa CEP que não tem 8 dígitos, dizendo o formato certo', () => {
    for (const cep of ['1310-100', '013101000', '01310.100', 'abc']) {
      const r = avaliarParceiro({ ...base, ...endBR, cep }, 3)
      expect(r.dados, cep).toBeNull()
      expect(r.problemas[0]).toMatchObject({ linha: 3, coluna: 'CEP' })
      expect(r.problemas[0].mensagem).toMatch(/8 dígitos, com ou sem hífen/)
    }
  })

  it('recusa UF que não é uma das 27 siglas', () => {
    for (const estado of ['São Paulo', 'XX', 'S']) {
      const r = avaliarParceiro({ ...base, ...endBR, estado }, 4)
      expect(r.dados, estado).toBeNull()
      expect(r.problemas[0]).toMatchObject({ coluna: 'UF' })
      expect(r.problemas[0].mensagem).toMatch(/sigla do estado/)
    }
    expect(avaliarParceiro({ ...base, ...endBR, estado: ' df ' }, 2).dados?.endereco?.estado).toBe(
      'DF',
    )
  })

  it('sem nenhuma coluna de endereço, não há endereço (o rascunho continua aceito)', () => {
    const r = avaliarParceiro({ ...base, cep: '', cidade: '  ' }, 2)
    expect(r.problemas).toEqual([])
    expect(r.dados?.endereco).toBeUndefined()
  })

  it('endereço incompleto passa na avaliação: quem cobra o que falta para ativar é a tela', () => {
    const r = avaliarParceiro({ ...base, cidade: 'Campinas', estado: 'SP' }, 2)
    expect(r.problemas).toEqual([])
    expect(r.dados?.endereco).toMatchObject({ cidade: 'Campinas', estado: 'SP', cep: '' })
  })

  it('parceiro brasileiro não usa as linhas do endereço estrangeiro', () => {
    const r = avaliarParceiro({ ...base, ...endBR, address1: '1 Main St' }, 2)
    expect(r.dados).toBeNull()
    expect(r.problemas[0].coluna).toBe('Endereço linha 1')
    expect(r.problemas[0].mensagem).toMatch(/estrangeiro.*Logradouro/)
  })

  it('estrangeiro: linhas 1 e 2, país, estado e ZIP livres', () => {
    const r = avaliarParceiro(
      {
        categoria: 'PJ_EST',
        razaoSocial: 'Acme Corp',
        paisOrigem: 'Estados Unidos',
        address1: '1 Main St',
        address2: 'Suite 5',
        cidade: 'Austin',
        estado: 'Texas',
        cep: '73301',
        paisEndereco: 'Estados Unidos',
      },
      2,
    )
    expect(r.problemas).toEqual([])
    expect(r.dados?.paisOrigem).toBe('Estados Unidos')
    expect(r.dados?.endereco).toEqual({
      cep: '73301',
      estado: 'Texas',
      logradouro: '',
      numero: '',
      complemento: '',
      bairro: '',
      cidade: 'Austin',
      address1: '1 Main St',
      address2: 'Suite 5',
      pais_endereco: 'Estados Unidos',
    })
  })

  it('estrangeiro não usa Logradouro, Número, Complemento e Bairro', () => {
    const r = avaliarParceiro(
      { categoria: 'PF_EST', razaoSocial: 'John Doe', logradouro: 'Main St' },
      2,
    )
    expect(r.dados).toBeNull()
    expect(r.problemas[0].coluna).toBe('Logradouro')
    expect(r.problemas[0].mensagem).toMatch(/Endereço linha 1/)
  })
})

describe('avaliarContrato', () => {
  const ok = {
    numero: 'CCT-2024-014',
    titulo: 'Manutenção',
    documentoParceiro: '11.222.333/0001-81',
    situacao: 'VIGENTE',
    inicioVigencia: '01/01/2024',
    terminoVigencia: '31/12/2026',
    valorTotal: 'R$ 120.000,00',
  }

  it('aceita a linha completa', () => {
    const r = avaliarContrato(ok, 2)
    expect(r.problemas).toEqual([])
    expect(r.dados?.valorTotal).toBe(120000)
    expect(r.dados?.terminoVigencia).toBe('2026-12-31')
    expect(r.dados?.moeda).toBe('BRL')
  })

  it('converte VENCIDO para VIGENTE (vencido é derivado, nunca gravado)', () => {
    expect(avaliarContrato({ ...ok, situacao: 'Vencido' }, 2).dados?.situacao).toBe('VIGENTE')
  })

  it('recusa término anterior ao início', () => {
    const r = avaliarContrato(
      { ...ok, inicioVigencia: '01/01/2025', terminoVigencia: '31/12/2024' },
      2,
    )
    expect(r.problemas[0].mensagem).toMatch(/anterior ao início/)
  })

  it('recusa valor ambíguo em vez de errar por mil vezes', () => {
    const r = avaliarContrato({ ...ok, valorTotal: '1.2345.678' }, 2)
    expect(r.problemas[0].mensagem).toMatch(/ambíguo/)
  })

  it('exige número, título e parceiro', () => {
    const r = avaliarContrato({ numero: '', titulo: '', documentoParceiro: '' }, 3)
    expect(r.problemas.length).toBe(3)
  })

  it('término vazio é permitido (prazo indeterminado)', () => {
    const r = avaliarContrato({ ...ok, terminoVigencia: '' }, 2)
    expect(r.problemas).toEqual([])
    expect(r.dados?.terminoVigencia).toBeUndefined()
  })
})

describe('linhaVazia', () => {
  it('reconhece a linha em branco do fim da planilha', () => {
    expect(linhaVazia({ a: '', b: null, c: '   ' })).toBe(true)
    expect(linhaVazia({ a: '', b: 'x' })).toBe(false)
  })
})

describe('marcarDuplicadasNoArquivo', () => {
  it('barra a segunda ocorrência e aponta a linha da primeira', () => {
    const linhas = [
      { linha: 2, chave: 'A', dados: { x: 1 }, problemas: [] },
      { linha: 3, chave: 'B', dados: { x: 2 }, problemas: [] },
      { linha: 4, chave: 'A', dados: { x: 3 }, problemas: [] },
    ]
    const r = marcarDuplicadasNoArquivo(linhas)
    expect(r[0].dados).not.toBeNull()
    expect(r[1].dados).not.toBeNull()
    expect(r[2].dados).toBeNull()
    expect(r[2].problemas[0].mensagem).toMatch(/linha 2/)
  })

  it('linha sem chave não é tratada como duplicada', () => {
    const linhas = [
      { linha: 2, chave: null, dados: null, problemas: [] },
      { linha: 3, chave: null, dados: null, problemas: [] },
    ]
    expect(marcarDuplicadasNoArquivo(linhas)[1].problemas).toEqual([])
  })
})
