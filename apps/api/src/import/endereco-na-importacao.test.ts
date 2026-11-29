import { describe, expect, it, vi } from 'vitest'
import { ConferenciaTelaService } from '../screens/conferencia-tela.service'
import { ImportService } from './import.service'

/* Decisão do PO de 29/11/2026: a planilha de parceiros tem colunas de endereço e o endereço
   volta a ser exigido também na importação, como a tela exige ao ativar (S-22). A conferência
   aqui é a DE VERDADE (ConferenciaTelaService, modo sistema), sem tela configurada. */

const SHA = 'a'.repeat(64)
const CNPJ = '11222333000181'
const endereco = {
  cep: '01310-100',
  logradouro: 'Av. Paulista',
  numero: '1000',
  bairro: 'Bela Vista',
  cidade: 'São Paulo',
  estado: 'SP',
}
const ativo = (extra: Record<string, unknown> = {}) => ({
  categoria: 'PJ_BR',
  razaoSocial: 'Acme LTDA',
  documento: CNPJ,
  status: 'ATIVO',
  ...extra,
})

type Dados = { data: Record<string, unknown> }

function montar(existentes: Record<string, unknown>[] = []) {
  const tx = {
    partner: {
      create: vi.fn(async ({ data }: Dados) => ({ id: 'novo', updatedAt: new Date(), ...data })),
      findFirst: vi.fn(async () => existentes[0] ?? null),
      update: vi.fn(async ({ data }: Dados) => ({
        ...existentes[0],
        ...data,
        updatedAt: new Date(),
      })),
    },
    partnerAuditLog: { create: vi.fn(async (_: Dados) => ({})) },
    importacaoRegistro: { create: vi.fn(async (_: Dados) => ({})) },
    importacaoLote: { update: vi.fn() },
  }
  const prisma = {
    partner: { findMany: vi.fn(async () => existentes) },
    contract: { findMany: vi.fn(async () => []) },
    screenFieldValue: { findMany: vi.fn(async () => []) },
    importacaoLote: { create: vi.fn(async () => ({ id: 'lote1' })), update: vi.fn() },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  }
  const conferencia = new ConferenciaTelaService(prisma as never, {} as never, {} as never)
  vi.spyOn(conferencia, 'telaPadrao').mockResolvedValue(null as never)
  return { svc: new ImportService(prisma as never, conferencia), tx }
}

describe('endereço na importação de parceiros', () => {
  it('parceiro ATIVO sem endereço é recusado com o que falta, como na tela', async () => {
    const { svc } = montar()
    const r = await svc.avaliar('parceiros', [ativo()], 'org', 'CRIAR')
    expect(r.linhas[0].acao).toBe('ERRO')
    expect(r.linhas[0].problemas[0].mensagem).toBe(
      'Para ativar, preencha: “CEP”, “Estado”, “Logradouro”, “Número”, “Bairro”, “Cidade”.',
    )
  })

  it('endereço incompleto também recusa, citando só o que falta', async () => {
    const { svc } = montar()
    const r = await svc.avaliar(
      'parceiros',
      [ativo({ ...endereco, numero: '', bairro: '' })],
      'org',
      'CRIAR',
    )
    expect(r.linhas[0].problemas[0].mensagem).toBe('Para ativar, preencha: “Número”, “Bairro”.')
  })

  it('em cadastramento, sem endereço, continua entrando', async () => {
    const { svc } = montar()
    const r = await svc.avaliar('parceiros', [ativo({ status: '' })], 'org', 'CRIAR')
    expect(r.linhas[0].acao).toBe('CRIAR')
  })

  it('grava o endereço como o primeiro de `enderecos`, no formato da tela', async () => {
    const { svc, tx } = montar()
    const r = await svc.aplicar(
      'parceiros',
      [ativo({ ...endereco, cep: '01310100', estado: 'sp' })],
      'org',
      'CRIAR',
      { nome: 'Ana' },
      { nome: 'p.xlsx', sha256: SHA },
    )
    expect(r.aplicado?.criados).toBe(1)
    const dados = tx.partner.create.mock.calls[0][0].data as { enderecos: unknown[] }
    expect(dados.enderecos).toEqual([
      {
        id: expect.stringMatching(/^e_\d+_\d+$/),
        cep: '01310-100',
        estado: 'SP',
        logradouro: 'Av. Paulista',
        numero: '1000',
        complemento: '',
        bairro: 'Bela Vista',
        cidade: 'São Paulo',
        address1: '',
        address2: '',
        pais_endereco: '',
      },
    ])
  })

  it('estrangeiro ATIVO precisa de linha 1, cidade, país do endereço e país de origem', async () => {
    const { svc } = montar()
    const est = { categoria: 'PJ_EST', razaoSocial: 'Acme Corp', status: 'ATIVO' }
    const sem = await svc.avaliar('parceiros', [{ ...est, documento: 'EIN-1' }], 'org', 'CRIAR')
    expect(sem.linhas[0].problemas[0].mensagem).toBe(
      'Para ativar, preencha: “País de Origem”, “Endereço — Linha 1”, “Cidade”, “País”.',
    )
    const com = await svc.avaliar(
      'parceiros',
      [
        {
          ...est,
          documento: 'EIN-1',
          paisOrigem: 'Estados Unidos',
          address1: '1 Main St',
          cidade: 'Austin',
          paisEndereco: 'Estados Unidos',
        },
      ],
      'org',
      'CRIAR',
    )
    expect(com.linhas[0]).toMatchObject({ acao: 'CRIAR', problemas: [] })
  })
})

describe('CRIAR_E_ATUALIZAR com endereço já gravado', () => {
  const gravado = {
    id: 'p1',
    organizationId: 'org',
    categoria: 'PJ_BR',
    razaoSocial: 'Acme LTDA',
    documento: CNPJ,
    status: 'ATIVO',
    paisOrigem: null,
    updatedAt: new Date('2026-11-01T10:00:00Z'),
    arquivadoEm: null,
    enderecos: [
      {
        id: 'e_1_1',
        cep: '20040-002',
        estado: 'RJ',
        logradouro: 'Rua Velha',
        numero: '1',
        complemento: '',
        bairro: 'Centro',
        cidade: 'Rio de Janeiro',
        address1: '',
        address2: '',
        pais_endereco: '',
      },
      { id: 'e_1_2', cidade: 'Niterói', estado: 'RJ' },
    ],
  }

  it('a planilha com endereço substitui o principal, mantém o id dele e os demais', async () => {
    const { svc, tx } = montar([gravado])
    await svc.aplicar(
      'parceiros',
      [ativo(endereco)],
      'org',
      'CRIAR_E_ATUALIZAR',
      { nome: 'Ana' },
      { nome: 'p.xlsx', sha256: SHA },
    )
    const dados = tx.partner.update.mock.calls[0][0].data as { enderecos: unknown[] }
    expect(dados.enderecos).toEqual([
      expect.objectContaining({ id: 'e_1_1', cep: '01310-100', logradouro: 'Av. Paulista' }),
      gravado.enderecos[1],
    ])
    /* a trilha e o antes/depois do lote mostram a troca do endereço */
    const trilha = tx.partnerAuditLog.create.mock.calls[0][0].data.changes
    expect(JSON.stringify(trilha)).toMatch(/Endereços/)
    const registro = tx.importacaoRegistro.create.mock.calls[0][0].data as {
      antes: { enderecos: unknown[] }
      depois: { enderecos: unknown[] }
    }
    expect(registro.antes.enderecos).toEqual(gravado.enderecos)
    expect(registro.depois.enderecos[0]).toMatchObject({ logradouro: 'Av. Paulista' })
  })

  it('sem endereço na planilha, o gravado fica como está (e o parceiro segue ativo)', async () => {
    const { svc, tx } = montar([gravado])
    const r = await svc.aplicar(
      'parceiros',
      [ativo({ nomeFantasia: 'Acme' })],
      'org',
      'CRIAR_E_ATUALIZAR',
      { nome: 'Ana' },
      { nome: 'p.xlsx', sha256: SHA },
    )
    expect(r.aplicado?.atualizados).toBe(1)
    expect(tx.partner.update.mock.calls[0][0].data).not.toHaveProperty('enderecos')
  })
})
