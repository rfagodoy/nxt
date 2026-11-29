import { describe, it, expect } from 'vitest'
import {
  OCULTO,
  ehPessoaFisica,
  mascararParceiro,
  mascararTrilha,
  semDadosPessoais,
  consultaSemDadosPessoais,
  COLUNAS_PESSOAIS_DA_LISTA,
} from './dados-pessoais'

/* Dados SINTÉTICOS: nenhum CPF/CNPJ de pessoa ou empresa real. */
const PF = {
  id: 'p1',
  categoria: 'PF_BR',
  status: 'ATIVO',
  razaoSocial: 'Fulano de Teste',
  documento: '11122233344',
  rg: '1234567',
  orgaoExpedidor: 'SSP',
  dataNascimento: '1990-01-31',
  nomeFantasia: null,
  paisOrigem: 'Brasil',
  contatos: [
    {
      id: 'c1',
      nome: 'Fulano',
      email: 'fulano@exemplo.invalid',
      telefone: '1100000000',
      celular: '',
    },
  ],
  enderecos: [{ id: 'e1', cidade: 'Cidade Teste', estado: 'SP', logradouro: 'Rua A' }],
  bancos: [{ id: 'b1', banco: '000', agencia: '0001', conta: '123', pix: 'chave' }],
  socios: [],
}
const PJ = {
  ...PF,
  id: 'p2',
  categoria: 'PJ_BR',
  razaoSocial: 'Empresa Teste Ltda',
  documento: '11222333000181',
  rg: null,
  orgaoExpedidor: null,
  dataNascimento: null,
  socios: [
    { id: 's1', nome: 'Sócia Teste', documento: '***222333**', participacao: '50', cargo: 'Sócia' },
  ],
}

describe('ehPessoaFisica', () => {
  it.each([
    ['PF_BR', true],
    ['PF_EST', true],
    ['PJ_BR', false],
    ['PJ_EST', false],
    ['', false],
    [null, false],
  ])('%s → %s', (cat, esperado) => expect(ehPessoaFisica(cat)).toBe(esperado))
})

describe('mascararParceiro', () => {
  it('PF: documento, RG, órgão, nascimento e todas as listas viram (oculto)', () => {
    const m = mascararParceiro(PF)
    expect(m.documento).toBe(OCULTO)
    expect(m.rg).toBe(OCULTO)
    expect(m.orgaoExpedidor).toBe(OCULTO)
    expect(m.dataNascimento).toBe(OCULTO)
    expect(m.contatos).toEqual([
      { id: 'c1', nome: OCULTO, email: OCULTO, telefone: OCULTO, celular: '' },
    ])
    expect(m.enderecos[0]).toEqual({ id: 'e1', cidade: OCULTO, estado: OCULTO, logradouro: OCULTO })
    expect(m.bancos[0].pix).toBe(OCULTO)
    expect(m.razaoSocial).toBe('Fulano de Teste')
    expect(m.status).toBe('ATIVO')
    expect(m.dadosPessoaisOcultos).toBe(true)
  })

  it('PJ: o CNPJ fica; contatos, endereços, bancos e sócios são ocultados', () => {
    const m = mascararParceiro(PJ)
    expect(m.documento).toBe('11222333000181')
    expect(m.rg).toBeNull()
    expect(m.socios[0]).toEqual({
      id: 's1',
      nome: OCULTO,
      documento: OCULTO,
      participacao: OCULTO,
      cargo: OCULTO,
    })
    expect(m.contatos[0].email).toBe(OCULTO)
  })

  it('não altera o objeto recebido', () => {
    mascararParceiro(PF)
    expect(PF.documento).toBe('11122233344')
    expect(PF.contatos[0].email).toBe('fulano@exemplo.invalid')
  })

  it('campo vazio continua vazio (não revela que existe, nem inventa que existe)', () => {
    const m = mascararParceiro({ ...PF, rg: '', dataNascimento: null })
    expect(m.rg).toBe('')
    expect(m.dataNascimento).toBeNull()
  })

  it('lista guardada como texto não quebra', () => {
    const m = mascararParceiro({ ...PF, contatos: 'lixo' as unknown as [] })
    expect(m.contatos).toEqual([])
  })
})

describe('mascararTrilha', () => {
  const log = (changes: unknown) => ({ id: 'l1', event: 'ALTERADO', changes })
  it('oculta valores pessoais e mantém os outros', () => {
    const [m] = mascararTrilha([
      log([
        { field: 'documento', label: 'Documento', before: '111.222.333-44', after: '—' },
        { field: 'rg', label: 'RG', before: '—', after: '1234567' },
        {
          field: 'contatos.0.email',
          label: 'E-mail · Contato 1',
          before: 'a@exemplo.invalid',
          after: 'b@exemplo.invalid',
        },
        { field: 'enderecos.1.cidade', label: 'Cidade', before: 'X', after: 'Y' },
        { field: 'razaoSocial', label: 'Razão Social / Nome', before: 'A', after: 'B' },
        { field: 'status', label: 'Situação', before: 'Em cadastro', after: 'Ativo' },
      ]),
    ])
    const c = m.changes as Array<{ field: string; before: string; after: string }>
    expect(c[0]).toMatchObject({ before: OCULTO, after: '—' })
    expect(c[1]).toMatchObject({ before: '—', after: OCULTO })
    expect(c[2]).toMatchObject({ before: OCULTO, after: OCULTO })
    expect(c[3]).toMatchObject({ before: OCULTO, after: OCULTO })
    expect(c[4]).toMatchObject({ before: 'A', after: 'B' })
    expect(c[5]).toMatchObject({ before: 'Em cadastro', after: 'Ativo' })
  })

  it('CNPJ na trilha fica visível; documento que não é CNPJ é ocultado', () => {
    const [m] = mascararTrilha([
      log([
        { field: 'documento', label: 'Documento', before: '11.222.333/0001-81', after: 'AB123456' },
      ]),
    ])
    expect((m.changes as Array<{ before: string; after: string }>)[0]).toMatchObject({
      before: '11.222.333/0001-81',
      after: OCULTO,
    })
  })

  it('trilha sem lista de mudanças passa intacta', () => {
    expect(mascararTrilha([log(null)])[0].changes).toBeNull()
  })
})

describe('semDadosPessoais (gravação de quem não pode ver)', () => {
  const dto = {
    razaoSocial: 'Novo nome',
    status: 'ATIVO',
    categoria: 'PF_BR',
    documento: OCULTO,
    rg: OCULTO,
    orgaoExpedidor: OCULTO,
    dataNascimento: OCULTO,
    contatos: [],
    enderecos: [],
    bancos: [],
    socios: [],
    ie: '1',
    motivo: 'm',
  }
  it('PF: retira documento, RG, órgão, nascimento e as listas; mantém o resto', () => {
    const r = semDadosPessoais(dto, 'PF_BR')
    expect(r).toEqual({
      razaoSocial: 'Novo nome',
      status: 'ATIVO',
      categoria: 'PF_BR',
      ie: '1',
      motivo: 'm',
    })
  })
  it('PJ: o CNPJ pode ser gravado', () => {
    const r = semDadosPessoais({ ...dto, categoria: 'PJ_BR', documento: '11222333000181' }, 'PJ_BR')
    expect(r.documento).toBe('11222333000181')
    expect(r.contatos).toBeUndefined()
  })
  it('trocar de PJ para PF também não grava documento', () => {
    expect(
      semDadosPessoais({ ...dto, documento: '11122233344' }, 'PJ_BR').documento,
    ).toBeUndefined()
  })
  it('trocar de PF para PJ não grava documento (era CPF)', () => {
    expect(
      semDadosPessoais({ ...dto, categoria: 'PJ_BR', documento: '11222333000181' }, 'PF_BR')
        .documento,
    ).toBeUndefined()
  })
})

describe('consultaSemDadosPessoais', () => {
  it('tira filtros e filtros de coluna sobre dado pessoal e mantém os outros', () => {
    const q = consultaSemDadosPessoais({
      filters: [
        { col: 'cidade', op: 'eq', value: 'X' },
        { col: 'nome', op: 'contains', value: 'a' },
        { col: 'email', op: 'contains', value: '@' },
      ],
      columnFilters: [
        { col: 'contato', value: 'Ful' },
        { col: 'status', value: 'ATIVO' },
      ],
      sort: { col: 'nome', dir: 'asc' as const },
    })
    expect(q.filters).toEqual([{ col: 'nome', op: 'contains', value: 'a' }])
    expect(q.columnFilters).toEqual([{ col: 'status', value: 'ATIVO' }])
    expect(q.sort).toEqual({ col: 'nome', dir: 'asc' })
  })
  it('ordenar por identificador ou por coluna pessoal cai na ordenação padrão', () => {
    expect(
      consultaSemDadosPessoais({ sort: { col: 'identificador', dir: 'asc' as const } }).sort,
    ).toBeUndefined()
    expect(
      consultaSemDadosPessoais({ sort: { col: 'cidade', dir: 'desc' as const } }).sort,
    ).toBeUndefined()
  })
  it('as colunas cobertas incluem as de contato, endereço, banco e sócio', () => {
    for (const c of [
      'cidade',
      'estado',
      'contato',
      'rg',
      'dataNascimento',
      'email',
      'telefone',
      'cep',
      'conta',
      'pix',
      'socDoc',
    ])
      expect(COLUNAS_PESSOAIS_DA_LISTA.has(c)).toBe(true)
    expect(COLUNAS_PESSOAIS_DA_LISTA.has('nome')).toBe(false)
    expect(COLUNAS_PESSOAIS_DA_LISTA.has('identificador')).toBe(false)
  })
})
