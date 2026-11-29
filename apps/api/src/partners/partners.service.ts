import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { ConferenciaTelaService } from '../screens/conferencia-tela.service'
import type { CurrentUserData } from '../auth/current-user.decorator'
import type { ConferenciaDaGravacao } from '../contracts/contracts.service'
import { CreatePartnerDto } from './dto/create-partner.dto'
import { UpdatePartnerDto } from './dto/update-partner.dto'
import { QueryPartnersDto } from './dto/query-partners.dto'
import { isDocumentoValido } from '@nxt/contracts-core'
import { compararValoresDaLista, ordemDaLista } from './ordem-da-lista'
import { tamanhoDaPagina } from '../contracts/list-query'
import { semDuplicado } from '../database/duplicado'
import { conflitoDeEdicao, mesmaVersao, versaoDoPedido } from '../database/edicao-simultanea'
import {
  conferirNaoArquivado,
  dadosDeArquivar,
  dadosDeRestaurar,
  exigir,
  motivoParaNaoArquivar,
  motivoParaNaoRestaurar,
  mudancasDoArquivamento,
  filtroDeArquivados,
  type Autor as AutorDoArquivamento,
} from '../database/arquivamento'
import {
  type CustomFieldMeta,
  isNegateOp,
  customValueWhere,
  displayCustomValue,
  customSearchOr,
} from './custom-field-query'
import { mascararParceiro, consultaSemDadosPessoais, SOMENTE_PJ } from '../lgpd/dados-pessoais'

/** SQL Server limita ~2100 parâmetros/consulta; fatiamos os `in` de ids em blocos. */
const IN_CHUNK = 1000

/** Condição Prisma sobre `id` FATIADA p/ não estourar o limite de ~2100 parâmetros do
 *  SQL Server: `in` grande vira OR de blocos; `notIn` grande vira AND de blocos. */
function idCondition(ids: string[], negate: boolean): object {
  if (ids.length <= IN_CHUNK) return { id: { [negate ? 'notIn' : 'in']: ids } }
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += IN_CHUNK) chunks.push(ids.slice(i, i + IN_CHUNK))
  return negate
    ? { AND: chunks.map((c) => ({ id: { notIn: c } })) }
    : { OR: chunks.map((c) => ({ id: { in: c } })) }
}
/** Colunas nativas conhecidas (nome/status → Prisma; cidade/estado/contato → JSON).
 *  Um filtro/sort fora deste conjunto é candidato a campo personalizado das Telas. */
const NATIVE_COLS = new Set([
  'nome',
  'categoria',
  'identificador',
  'status',
  'cidade',
  'estado',
  'contato',
])

/* ── legenda de categoria (label p/ display) ── */
const CAT_LABEL: Record<string, string> = {
  PJ_BR: 'PJ Brasileira',
  PJ_EST: 'PJ Estrangeira',
  PF_BR: 'PF Brasileira',
  PF_EST: 'PF Estrangeira',
}

const STATUS_LABEL: Record<string, string> = {
  ATIVO: 'Ativo',
  INATIVO: 'Inativo',
  EM_CADASTRAMENTO: 'Em cadastro',
}

/* ─── motor de diff (auditoria de campos) ─────────────────── */

export interface AuditChange {
  field: string
  label: string
  before: string
  after: string
}

function fmtDate(v: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('/') : v
}
function val(v: unknown): string {
  return v == null ? '' : String(v)
}

/* campos escalares: chave Prisma → rótulo + formatador opcional */
const SCALAR_FIELDS: { key: string; label: string; fmt?: (v: string) => string }[] = [
  { key: 'categoria', label: 'Categoria', fmt: (v) => CAT_LABEL[v] ?? v },
  { key: 'documento', label: 'Documento' },
  { key: 'razaoSocial', label: 'Razão Social / Nome' },
  { key: 'nomeFantasia', label: 'Nome Fantasia' },
  { key: 'ie', label: 'Inscrição Estadual' },
  { key: 'im', label: 'Inscrição Municipal' },
  { key: 'rg', label: 'RG' },
  { key: 'orgaoExpedidor', label: 'Órgão Expedidor' },
  { key: 'dataNascimento', label: 'Data de Nascimento', fmt: fmtDate },
  { key: 'dataAbertura', label: 'Data de Abertura', fmt: fmtDate },
  { key: 'naturezaJuridica', label: 'Natureza Jurídica' },
  { key: 'cnaePrincipal', label: 'CNAE Principal' },
  { key: 'paisOrigem', label: 'País de Origem' },
]

/* listas: cada item compara subcampos por posição (cobre alteração/inclusão/remoção) */
const ARRAY_FIELDS: { key: string; label: string; sub: { k: string; l: string }[] }[] = [
  {
    key: 'contatos',
    label: 'Contato',
    sub: [
      { k: 'email', l: 'E-mail' },
      { k: 'nome', l: 'Nome do Contato' },
      { k: 'telefone', l: 'Telefone' },
      { k: 'celular', l: 'Celular' },
      { k: 'cargo', l: 'Cargo' },
      { k: 'website', l: 'Website' },
    ],
  },
  {
    key: 'enderecos',
    label: 'Endereço',
    sub: [
      { k: 'cep', l: 'CEP' },
      { k: 'estado', l: 'Estado' },
      { k: 'logradouro', l: 'Logradouro' },
      { k: 'numero', l: 'Número' },
      { k: 'complemento', l: 'Complemento' },
      { k: 'bairro', l: 'Bairro' },
      { k: 'cidade', l: 'Cidade' },
      { k: 'address1', l: 'Endereço — Linha 1' },
      { k: 'address2', l: 'Endereço — Linha 2' },
      { k: 'pais_endereco', l: 'País' },
    ],
  },
  {
    key: 'bancos',
    label: 'Banco',
    sub: [
      { k: 'banco', l: 'Banco' },
      { k: 'tipo_conta', l: 'Tipo de Conta' },
      { k: 'agencia', l: 'Agência' },
      { k: 'conta', l: 'Conta' },
      { k: 'pix', l: 'Chave PIX' },
    ],
  },
  {
    key: 'socios',
    label: 'Sócio',
    sub: [
      { k: 'nome', l: 'Nome' },
      { k: 'documento', l: 'Documento' },
      { k: 'participacao', l: 'Participação %' },
      { k: 'cargo', l: 'Cargo' },
    ],
  },
]

/* listas de CÓDIGOS (array de strings): audita cada inclusão/remoção separadamente */
const CODE_LIST_FIELDS: { key: string; label: string }[] = [
  { key: 'cnaesSecundarios', label: 'CNAE Secundário' },
]

type PartnerLike = Record<string, unknown>

function diffPartner(
  oldP: PartnerLike,
  newP: PartnerLike,
  cnaeLabel: (code: string) => string = (c) => c,
): AuditChange[] {
  const changes: AuditChange[] = []

  /* situação (tratada como campo) */
  if (val(oldP.status) !== val(newP.status)) {
    changes.push({
      field: 'status',
      label: 'Situação',
      before: STATUS_LABEL[val(oldP.status)] ?? val(oldP.status) ?? '—',
      after: STATUS_LABEL[val(newP.status)] ?? val(newP.status) ?? '—',
    })
  }

  /* escalares (cnaePrincipal resolve o código → descrição pelo catálogo) */
  for (const f of SCALAR_FIELDS) {
    const b = val(oldP[f.key])
    const a = val(newP[f.key])
    if (b !== a) {
      const fmt = f.key === 'cnaePrincipal' ? cnaeLabel : f.fmt
      changes.push({
        field: f.key,
        label: f.label,
        before: b ? (fmt ? fmt(b) : b) : '—',
        after: a ? (fmt ? fmt(a) : a) : '—',
      })
    }
  }

  /* listas de códigos (ex.: CNAEs secundários) → um log por inclusão/remoção */
  for (const cf of CODE_LIST_FIELDS) {
    const oldArr = ((oldP[cf.key] as string[]) ?? []).map(String)
    const newArr = ((newP[cf.key] as string[]) ?? []).map(String)
    const oldSet = new Set(oldArr)
    const newSet = new Set(newArr)
    for (const code of newArr)
      if (!oldSet.has(code))
        changes.push({
          field: `${cf.key}.add.${code}`,
          label: cf.label,
          before: '—',
          after: cnaeLabel(code),
        })
    for (const code of oldArr)
      if (!newSet.has(code))
        changes.push({
          field: `${cf.key}.rem.${code}`,
          label: cf.label,
          before: cnaeLabel(code),
          after: '—',
        })
  }

  /* listas (por posição → cobre add/remove/alteração de cada subcampo) */
  for (const af of ARRAY_FIELDS) {
    const oldArr = (oldP[af.key] as Array<Record<string, unknown>>) ?? []
    const newArr = (newP[af.key] as Array<Record<string, unknown>>) ?? []
    const n = Math.max(oldArr.length, newArr.length)
    for (let i = 0; i < n; i++) {
      const o = oldArr[i]
      const nw = newArr[i]
      for (const s of af.sub) {
        const b = val(o?.[s.k])
        const a = val(nw?.[s.k])
        if (b !== a)
          changes.push({
            field: `${af.key}.${i}.${s.k}`,
            label: `${s.l} · ${af.label} ${i + 1}`,
            before: b || '—',
            after: a || '—',
          })
      }
    }
  }

  return changes
}

/** Trilha da CRIAÇÃO (L-04): o "depois" de cada campo preenchido, no mesmo formato da alteração. */
export function mudancasDaCriacaoDoParceiro(
  criado: PartnerLike,
  cnaeLabel: (code: string) => string = (c) => c,
): AuditChange[] {
  return diffPartner({}, criado, cnaeLabel).map((c) => ({ ...c, before: c.before || '—' }))
}

function statusEvent(oldS: string, newS: string): string {
  if (oldS === newS) return 'ALTERADO'
  if (newS === 'ATIVO') return oldS === 'INATIVO' ? 'REATIVADO' : 'ATIVADO'
  if (newS === 'INATIVO') return 'INATIVADO'
  if (newS === 'EM_CADASTRAMENTO') return 'EM_REVISAO' // "Habilitar para alteração" (reabertura); criação usa EM_CADASTRAMENTO
  return 'ALTERADO'
}

/* ── coluna de sort → campo Prisma ── */
const SORT_FIELD: Record<string, string> = {
  nome: 'razaoSocial',
  categoria: 'categoria',
  identificador: 'documento',
  status: 'status',
}

type PartnerSelectRow = {
  id: string
  razaoSocial: string
  categoria: string
  status: string
  arquivadoEm?: Date | null
  documento: string | null
  nomeFantasia: string | null
  ie: string | null
  im: string | null
  rg: string | null
  orgaoExpedidor: string | null
  dataNascimento: string | null
  dataAbertura: string | null
  naturezaJuridica: string | null
  cnaePrincipal: string | null
  cnaesSecundarios: unknown
  paisOrigem: string | null
  contatos: unknown
  enderecos: unknown
  bancos: unknown
  socios: unknown
}

/** Resolvedores de código → rótulo para as colunas de catálogo (natureza/CNAE). */
type RowResolvers = { nat: (code: string) => string; cnae: (code: string) => string }

function toRow(p: PartnerSelectRow, res?: RowResolvers) {
  const c0 = ((p.contatos as Array<Record<string, string>>) ?? [])[0] ?? {}
  const e0 = ((p.enderecos as Array<Record<string, string>>) ?? [])[0] ?? {}
  const b0 = ((p.bancos as Array<Record<string, string>>) ?? [])[0] ?? {}
  const s0 = ((p.socios as Array<Record<string, string>>) ?? [])[0] ?? {}
  return {
    arquivado: !!p.arquivadoEm,
    id: p.id,
    nome: p.razaoSocial,
    categoria: CAT_LABEL[p.categoria] ?? p.categoria,
    identificador: p.documento ?? '',
    cidade: e0.cidade ?? '',
    estado: e0.estado ?? '',
    contato: c0.nome ?? '',
    status: p.status,
    /* campos nativos extras */
    nomeFantasia: p.nomeFantasia ?? '',
    ie: p.ie ?? '',
    im: p.im ?? '',
    rg: p.rg ?? '',
    orgaoExpedidor: p.orgaoExpedidor ?? '',
    dataNascimento: p.dataNascimento ?? '',
    dataAbertura: p.dataAbertura ?? '',
    naturezaJuridica: p.naturezaJuridica
      ? (res?.nat(p.naturezaJuridica) ?? p.naturezaJuridica)
      : '',
    cnaePrincipal: p.cnaePrincipal ? (res?.cnae(p.cnaePrincipal) ?? p.cnaePrincipal) : '',
    cnaesSecundarios: (() => {
      const n = ((p.cnaesSecundarios as string[]) ?? []).length
      return n ? String(n) : ''
    })(),
    paisOrigem: p.paisOrigem ?? '',
    email: c0.email ?? '',
    telefone: c0.telefone ?? '',
    celular: c0.celular ?? '',
    cargo: c0.cargo ?? '',
    website: c0.website ?? '',
    cep: e0.cep ?? '',
    logradouro: e0.logradouro ?? '',
    numero: e0.numero ?? '',
    complemento: e0.complemento ?? '',
    bairro: e0.bairro ?? '',
    address1: e0.address1 ?? '',
    address2: e0.address2 ?? '',
    endPais: e0.pais_endereco ?? '',
    banco: b0.banco ?? '',
    tipoConta: b0.tipo_conta ?? '',
    agencia: b0.agencia ?? '',
    conta: b0.conta ?? '',
    pix: b0.pix ?? '',
    socNome: s0.nome ?? '',
    socDoc: s0.documento ?? '',
    socPart: s0.participacao ?? '',
    socCargo: s0.cargo ?? '',
  }
}

type FilterItem = { col: string; op: string; value: string }

// SQL Server é case-insensitive pela collation, então não há (nem o conector aceita)
// o `mode: 'insensitive'` do Postgres — os filtros de coluna usam comparação direta.
function applyStringFilter(col: string, op: string, val: string): object {
  switch (op) {
    case 'eq':
      return { [col]: { equals: val } }
    case 'neq':
      return { NOT: { [col]: { equals: val } } }
    case 'startsWith':
      return { [col]: { startsWith: val } }
    case 'notStartsWith':
      return { NOT: { [col]: { startsWith: val } } }
    case 'endsWith':
      return { [col]: { endsWith: val } }
    case 'notEndsWith':
      return { NOT: { [col]: { endsWith: val } } }
    case 'notContains':
      return { NOT: { [col]: { contains: val } } }
    default:
      return { [col]: { contains: val } }
  }
}

// Filtros sobre campos JSON (cidade/estado/contato). O conector SQL Server do Prisma
// não suporta filtro JSON-path, então são resolvidos por T-SQL (JSON_VALUE) em
// `resolveJsonFilter` — aqui o translate só os ignora (retorna null).
const JSON_FILTER: Record<string, { col: 'enderecos' | 'contatos'; path: string }> = {
  cidade: { col: 'enderecos', path: '$[0].cidade' },
  estado: { col: 'enderecos', path: '$[0].estado' },
  contato: { col: 'contatos', path: '$[0].nome' },
}

// Mapeia o operador para o padrão LIKE/igualdade e se a condição final é negada.
function jsonLikeParam(
  op: string,
  val: string,
): { param: string; exact: boolean; negate: boolean } {
  switch (op) {
    case 'eq':
      return { param: val, exact: true, negate: false }
    case 'neq':
      return { param: val, exact: true, negate: true }
    case 'startsWith':
      return { param: `${val}%`, exact: false, negate: false }
    case 'notStartsWith':
      return { param: `${val}%`, exact: false, negate: true }
    case 'endsWith':
      return { param: `%${val}`, exact: false, negate: false }
    case 'notEndsWith':
      return { param: `%${val}`, exact: false, negate: true }
    case 'notContains':
      return { param: `%${val}%`, exact: false, negate: true }
    default:
      return { param: `%${val}%`, exact: false, negate: false }
  }
}

/** Ramo de documento do `where`: para quem não pode ver dados pessoais, só casa CNPJ
 *  (PJ). Senão um filtro "começa com 111" descobriria o CPF dígito a dígito (P-03). */
function soPjSeOculto(cond: object, ocultar: boolean): object {
  return ocultar ? { AND: [cond, SOMENTE_PJ] } : cond
}

function translateFilter(f: FilterItem, ocultar = false): object | null {
  const val = f.value.trim()
  if (!val) return null
  switch (f.col) {
    case 'nome':
      return applyStringFilter('razaoSocial', f.op, val)
    case 'categoria':
      return applyStringFilter('categoria', f.op, val)
    case 'identificador':
      return soPjSeOculto(applyStringFilter('documento', f.op, val), ocultar)
    case 'status':
      return applyStringFilter('status', f.op, val)
    default:
      return null // cidade/estado/contato → resolveJsonFilter
  }
}

export function buildWhere(
  organizationId: string,
  search?: string,
  filters?: FilterItem[],
  logic?: 'AND' | 'OR',
  jsonConditions: object[] = [],
  searchCustomIds: string[] = [],
  ocultarDadosPessoais = false,
) {
  const conditions: object[] = []

  if (search?.trim()) {
    const q = search.trim()
    const or: object[] = [
      { razaoSocial: { contains: q } },
      { nomeFantasia: { contains: q } },
      soPjSeOculto({ documento: { contains: q } }, ocultarDadosPessoais),
    ]
    /* busca "todas as colunas" também alcança os valores custom (por id resolvido) */
    if (searchCustomIds.length) or.push(idCondition(searchCustomIds, false))
    conditions.push({ OR: or })
  }

  const filterConditions = [
    ...(filters ?? [])
      .map((f) => translateFilter(f, ocultarDadosPessoais))
      .filter((c): c is object => c !== null),
    ...jsonConditions,
  ]

  if (filterConditions.length) {
    conditions.push(logic === 'OR' ? { OR: filterConditions } : { AND: filterConditions })
  }

  if (!conditions.length) return { organizationId }
  return { organizationId, AND: conditions }
}

function buildOrder(sort?: { col: string; dir: 'asc' | 'desc' }) {
  return ordemDaLista(sort, SORT_FIELD) // sempre com desempate por id (E-01)
}

/** Colunas do Partner trazidas para a listagem (reutilizado nos dois caminhos de query). */
const PARTNER_SELECT = {
  id: true,
  razaoSocial: true,
  categoria: true,
  status: true,
  documento: true,
  nomeFantasia: true,
  ie: true,
  im: true,
  rg: true,
  orgaoExpedidor: true,
  dataNascimento: true,
  paisOrigem: true,
  dataAbertura: true,
  naturezaJuridica: true,
  cnaePrincipal: true,
  cnaesSecundarios: true,
  contatos: true,
  enderecos: true,
  bancos: true,
  socios: true,
  arquivadoEm: true,
} satisfies Record<string, true>

@Injectable()
export class PartnersService {
  constructor(
    private readonly prisma: PrismaService,
    /* opcional só para os testes de unidade; no Nest sempre vem (ScreensModule) */
    @Optional() private readonly conferencia?: ConferenciaTelaService,
  ) {}

  /** Regras da tela antes de gravar (S-22) — da tela que vale, ou do sistema. */
  private conferir(
    organizationId: string,
    entidadeId: string | null,
    antes: Record<string, unknown> | null,
    depois: Record<string, unknown>,
    c?: ConferenciaDaGravacao,
  ) {
    return this.conferencia?.conferir({
      organizationId,
      subject: 'FORNECEDOR',
      entidadeId,
      antes,
      depois,
      actor: c?.actor ?? ({ sub: '', name: 'Sistema', roles: [] } as unknown as CurrentUserData),
      origem: c?.origem ?? {},
      customDepois: c?.customDepois,
      modo: c ? 'tela' : 'sistema',
    })
  }

  async create(
    dto: CreatePartnerDto,
    organizationId: string,
    actor?: string,
    actorId?: string,
    conferencia?: ConferenciaDaGravacao,
  ) {
    if (!isDocumentoValido(dto.categoria, dto.documento ?? '')) {
      throw new BadRequestException('Documento (CPF/CNPJ) inválido')
    }
    /* `user` do payload é descartado — o autor vem do token (`actor`/`actorId`), não do cliente.
       `user` = snapshot do nome; `userId` resolve o nome ATUAL na leitura (renome reflete). */
    const { user: _clientUser, ...data } = dto
    await this.conferir(organizationId, null, null, data as Record<string, unknown>, conferencia)
    /* parceiro + trilha na MESMA transação (B-10/L-05); a trilha da criação traz o
       "depois" de cada campo preenchido (L-04) — o mesmo diff da alteração, a partir do vazio */
    return this.prisma.$transaction(async (tx) => {
      const created = await semDuplicado(
        () =>
          tx.partner.create({
            data: { ...data, organizationId } as never,
          }),
        data.documento,
      )
      const cnaeLabel = await this.rotuloDeCnae(tx, [created as PartnerLike])
      await tx.partnerAuditLog.create({
        data: {
          partnerId: created.id,
          user: actor ?? 'Usuário do sistema',
          userId: actorId ?? null,
          event: created.status === 'ATIVO' ? 'ATIVADO' : 'EM_CADASTRAMENTO',
          changes: mudancasDaCriacaoDoParceiro(created as PartnerLike, cnaeLabel) as never,
        },
      })
      return created
    })
  }

  /** "código — descrição" dos CNAEs dos registros (principal + secundários), para o histórico. */
  private async rotuloDeCnae(
    db: Pick<PrismaService, 'cnae'>,
    registros: PartnerLike[],
  ): Promise<(c: string) => string> {
    const cnaeCodes = new Set<string>()
    for (const p of registros) {
      if (p.cnaePrincipal) cnaeCodes.add(String(p.cnaePrincipal))
      for (const c of (p.cnaesSecundarios as string[] | undefined) ?? []) cnaeCodes.add(String(c))
    }
    let cnaeMap = new Map<string, string>()
    if (cnaeCodes.size) {
      const rows = await db.cnae.findMany({ where: { code: { in: [...cnaeCodes] } } })
      cnaeMap = new Map(rows.map((r) => [r.code, r.descricao]))
    }
    return (c: string) => {
      const d = cnaeMap.get(c)
      return d ? `${c} — ${d}` : c
    }
  }

  findAll(organizationId: string) {
    return this.prisma.partner.findMany({
      where: { organizationId, ...filtroDeArquivados(false) }, // arquivado (L-04) some das buscas
      orderBy: { createdAt: 'desc' },
    })
  }

  async findOne(id: string, organizationId: string) {
    const partner = await this.prisma.partner.findFirst({ where: { id, organizationId } })
    if (!partner) throw new NotFoundException('Parceiro não encontrado')
    return partner
  }

  async update(
    id: string,
    dto: UpdatePartnerDto,
    organizationId: string,
    actor?: string,
    actorId?: string,
    conferencia?: ConferenciaDaGravacao,
  ) {
    const old = await this.findOne(id, organizationId)
    conferirNaoArquivado('parceiro', old)
    // valida o documento efetivo (o que vier no payload, senão o já gravado)
    const cat = dto.categoria ?? (old as { categoria?: string }).categoria ?? ''
    const doc = dto.documento ?? (old as { documento?: string }).documento ?? ''
    if (!isDocumentoValido(cat, doc)) {
      throw new BadRequestException('Documento (CPF/CNPJ) inválido')
    }
    /* `user` do payload é descartado — o autor vem do token (`actor`), não do cliente */
    const { user: _clientUser, motivo, versao: versaoLida, ...data } = dto
    /* edição simultânea (B-16): a tela diz qual versão leu; outra gravação no meio = 409 */
    const versao = versaoDoPedido(versaoLida)
    if (versao && !mesmaVersao((old as { updatedAt: Date }).updatedAt, versao))
      throw conflitoDeEdicao('parceiro', await this.ultimaAlteracao(id))
    await this.conferir(
      organizationId,
      id,
      old as Record<string, unknown>,
      data as Record<string, unknown>,
      conferencia,
    )
    /* gravação + trilha na MESMA transação (B-10/L-05): sem rastro, nada muda */
    return this.prisma.$transaction(async (tx) => {
      const updated = versao
        ? await semDuplicado(async () => {
            const r = await tx.partner.updateMany({
              where: { id, organizationId, updatedAt: versao },
              data: data as never,
            })
            if (r.count !== 1)
              throw conflitoDeEdicao('parceiro', await this.ultimaAlteracao(id, tx))
            return (await tx.partner.findFirst({ where: { id } }))!
          }, doc)
        : await semDuplicado(() => tx.partner.update({ where: { id }, data: data as never }), doc)

      /* resolvedor de CNAE (principal + secundários, antes e depois) → "código — descrição" no histórico */
      const cnaeLabel = await this.rotuloDeCnae(tx, [old, updated] as PartnerLike[])

      const changes = diffPartner(old as PartnerLike, updated as PartnerLike, cnaeLabel)
      if (changes.length) {
        /* cada mudança vai pro SEU evento: a transição de status vira Ativado/Inativado/...
           (só a mudança de situação) e os campos viram Atualização — logs separados. */
        const transEvent = statusEvent(val(old.status), val(updated.status))
        const byEvent = new Map<string, AuditChange[]>()
        for (const c of changes) {
          const ev = c.field === 'status' ? transEvent : 'ALTERADO'
          const list = byEvent.get(ev) ?? []
          list.push(c)
          byEvent.set(ev, list)
        }
        const isTransition = (ev: string) => ev !== 'ALTERADO'
        /* não-transição primeiro; a transição por último (createdAt maior → topo do histórico) */
        const order = [...byEvent.keys()].sort(
          (a, b) => Number(isTransition(a)) - Number(isTransition(b)),
        )
        for (const ev of order) {
          await tx.partnerAuditLog.create({
            data: {
              partnerId: id,
              user: actor ?? 'Usuário do sistema',
              userId: actorId ?? null,
              event: ev,
              motivo: isTransition(ev) && motivo?.trim() ? motivo.trim() : null,
              changes: byEvent.get(ev) as never,
            },
          })
        }
      }
      return updated
    })
  }

  /** Quem alterou por último (para a frase do 409 da edição simultânea). */
  private async ultimaAlteracao(
    partnerId: string,
    db: Pick<PrismaService, 'partnerAuditLog'> = this.prisma,
  ) {
    return db.partnerAuditLog.findFirst({
      where: { partnerId },
      orderBy: { createdAt: 'desc' },
      select: { user: true, createdAt: true },
    })
  }

  async getAuditLogs(partnerId: string, organizationId: string) {
    await this.findOne(partnerId, organizationId) // garante que o parceiro é do tenant
    const logs = await this.prisma.partnerAuditLog.findMany({
      where: { partnerId },
      orderBy: { createdAt: 'desc' },
    })
    /* nome do autor resolvido AO VIVO pelo userId (renome reflete); cai para o snapshot
       gravado (`user`) em logs sem id — ex.: "Sistema" ou registros legados. */
    const ids = [...new Set(logs.map((l) => l.userId).filter((v): v is string => !!v))]
    const users = ids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true },
        })
      : []
    const nome = new Map(users.map((u) => [u.id, u.name]))
    return logs.map((l) => ({ ...l, user: (l.userId && nome.get(l.userId)) || l.user }))
  }

  /** Arquiva o parceiro (L-04): sai das listas e das buscas, nada é apagado. Contratos que o
   *  citam continuam mostrando o nome (o vínculo é por id). Marca e trilha na mesma transação;
   *  o `updateMany` com `arquivadoEm: null` resolve dois arquivamentos simultâneos. */
  async arquivar(id: string, organizationId: string, autor: AutorDoArquivamento, motivo?: string) {
    return this.prisma.$transaction(async (tx) => {
      const atual = await tx.partner.findFirst({
        where: { id, organizationId },
        select: { arquivadoEm: true, arquivadoPor: true },
      })
      if (!atual) throw new NotFoundException('Parceiro não encontrado')
      exigir(motivoParaNaoArquivar('parceiro', atual))
      const agora = new Date()
      const r = await tx.partner.updateMany({
        where: { id, organizationId, arquivadoEm: null },
        data: dadosDeArquivar(autor, agora),
      })
      if (r.count !== 1) exigir('Este parceiro acabou de ser arquivado por outra pessoa.')
      await tx.partnerAuditLog.create({
        data: {
          partnerId: id,
          user: autor.nome,
          userId: autor.id ?? null,
          event: 'ARQUIVADO',
          motivo: motivo?.trim() || null,
          changes: mudancasDoArquivamento('ARQUIVADO', atual, agora, autor) as never,
        },
      })
      return tx.partner.findFirst({ where: { id } })
    })
  }

  /** Restaura um parceiro arquivado (só admin, no controller). */
  async restaurar(id: string, organizationId: string, autor: AutorDoArquivamento) {
    return this.prisma.$transaction(async (tx) => {
      const atual = await tx.partner.findFirst({
        where: { id, organizationId },
        select: { arquivadoEm: true, arquivadoPor: true },
      })
      if (!atual) throw new NotFoundException('Parceiro não encontrado')
      exigir(motivoParaNaoRestaurar('parceiro', atual))
      const r = await tx.partner.updateMany({
        where: { id, organizationId, arquivadoEm: { not: null } },
        data: dadosDeRestaurar(),
      })
      if (r.count !== 1) exigir('Este parceiro acabou de ser restaurado por outra pessoa.')
      await tx.partnerAuditLog.create({
        data: {
          partnerId: id,
          user: autor.nome,
          userId: autor.id ?? null,
          event: 'RESTAURADO',
          changes: mudancasDoArquivamento('RESTAURADO', atual, null, autor) as never,
        },
      })
      return tx.partner.findFirst({ where: { id } })
    })
  }

  /**
   * Resolve um filtro sobre campo JSON (cidade/estado/contato) em SQL Server.
   * O conector não suporta filtro JSON-path, então buscamos os ids casados por
   * T-SQL cru — `col`/`path` vêm de uma allow-list fixa (JSON_FILTER), nunca do
   * usuário; o termo vai parametrizado (@P2). Retorna {id:{in|notIn}} ou null
   * (filtro não-JSON ou valor vazio) para o chamador ignorar. Espelha o padrão
   * de modules.service.searchRecords.
   */
  private async resolveJsonFilter(organizationId: string, f: FilterItem): Promise<object | null> {
    const val = f.value.trim()
    const spec = JSON_FILTER[f.col]
    if (!val || !spec) return null

    const { param, exact, negate } = jsonLikeParam(f.op, val)
    const cmp = exact ? '= @P2' : 'LIKE @P2'
    const sql =
      `SELECT id FROM partners ` +
      `WHERE organizationId = @P1 AND JSON_VALUE(${spec.col}, '${spec.path}') ${cmp}`
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      sql,
      organizationId,
      param,
    )
    const ids = rows.map((r) => r.id)
    return idCondition(ids, negate)
  }

  /** Campos personalizados do Parceiro (source=CUSTOM da tela do FORNECEDOR): CHAVE → tipo/opções.
   *  Por `fieldKey` e não pelo id da linha — ver loadContractCustomFields. */
  private async loadPartnerCustomFields(
    organizationId: string,
  ): Promise<Map<string, CustomFieldMeta>> {
    const fields = await this.prisma.screenField.findMany({
      where: { source: 'CUSTOM', screen: { organizationId, subjectType: 'FORNECEDOR' } },
      select: { id: true, fieldKey: true, type: true, options: true },
    })
    return new Map(
      fields.map((f) => [
        f.fieldKey ?? f.id,
        {
          type: f.type,
          options: (f.options as unknown as { value: string; label: string }[] | null) ?? [],
        },
      ]),
    )
  }

  /** Filtro por campo custom → {id:{in|notIn}} (mesmo shape do filtro JSON), via screen_field_values. */
  private async resolveCustomFilter(
    organizationId: string,
    f: FilterItem,
    meta: CustomFieldMeta,
  ): Promise<object | null> {
    const val = f.value.trim()
    if (!val) return null
    const rows = await this.prisma.screenFieldValue.findMany({
      where: {
        organizationId,
        subjectType: 'PARTNER',
        fieldId: f.col,
        ...customValueWhere(f.op, val, meta),
      },
      select: { subjectId: true },
    })
    const ids = [...new Set(rows.map((r) => r.subjectId))]
    return idCondition(ids, isNegateOp(f.op))
  }

  /** Ids de parceiros cujos valores custom casam a busca global (por rótulo, resolvendo listas). */
  private async resolveCustomSearchIds(
    organizationId: string,
    q: string,
    fields: Map<string, CustomFieldMeta>,
  ): Promise<string[]> {
    const rows = await this.prisma.screenFieldValue.findMany({
      where: { organizationId, subjectType: 'PARTNER', OR: customSearchOr(q, fields) },
      select: { subjectId: true },
    })
    return [...new Set(rows.map((r) => r.subjectId))]
  }

  /** Totais por situação (org-wide, independem de filtro/sort). `total` é COUNT(*) real
   *  (não soma dos 3 status) → não some registro com status fora do trio conhecido. */
  private async computeStats(organizationId: string) {
    const [total, ativo, inativo, emCad] = await this.prisma.$transaction([
      this.prisma.partner.count({ where: { organizationId, arquivadoEm: null } }),
      this.prisma.partner.count({ where: { organizationId, arquivadoEm: null, status: 'ATIVO' } }),
      this.prisma.partner.count({
        where: { organizationId, arquivadoEm: null, status: 'INATIVO' },
      }),
      this.prisma.partner.count({
        where: { organizationId, arquivadoEm: null, status: 'EM_CADASTRAMENTO' },
      }),
    ])
    return { total, ativo, inativo, emCadastramento: emCad }
  }

  /** Resolve Natureza Jurídica/CNAE da página → descrição e mapeia para Row. */
  private async hydrateRows(data: PartnerSelectRow[], ocultarDadosPessoais = false) {
    const natCodes = [
      ...new Set(data.map((d) => d.naturezaJuridica).filter((c): c is string => !!c)),
    ]
    const cnaeCodes = [...new Set(data.map((d) => d.cnaePrincipal).filter((c): c is string => !!c))]
    const [nats, cnaes] = await Promise.all([
      natCodes.length
        ? this.prisma.naturezaJuridica.findMany({ where: { code: { in: natCodes } } })
        : Promise.resolve([]),
      cnaeCodes.length
        ? this.prisma.cnae.findMany({ where: { code: { in: cnaeCodes } } })
        : Promise.resolve([]),
    ])
    const natMap = new Map(nats.map((n) => [n.code, n.descricao]))
    const cnaeMap = new Map(cnaes.map((c) => [c.code, c.descricao]))
    const res: RowResolvers = {
      nat: (c) => {
        const d = natMap.get(c)
        return d ? `${c} — ${d}` : c
      },
      cnae: (c) => {
        const d = cnaeMap.get(c)
        return d ? `${c} — ${d}` : c
      },
    }
    /* máscara ANTES do toRow: as colunas derivadas (cidade, contato, e-mail…) já nascem ocultas */
    return data.map((p) =>
      toRow(ocultarDadosPessoais ? (mascararParceiro(p) as unknown as PartnerSelectRow) : p, res),
    )
  }

  /** `ocultarDadosPessoais` (quem pede não tem a permissão, P-03): filtro/ordenação por
   *  dado pessoal são ignorados, o documento só casa CNPJ e as linhas vêm mascaradas. */
  async query(
    dtoPedido: QueryPartnersDto,
    organizationId: string,
    opcoes: { ocultarDadosPessoais?: boolean } = {},
  ) {
    const ocultar = !!opcoes.ocultarDadosPessoais
    const dto = ocultar ? consultaSemDadosPessoais(dtoPedido) : dtoPedido
    const page = Math.max(1, dto.page ?? 1)
    const pageSize = tamanhoDaPagina(dto.pageSize, 50)

    /* Filtro na coluna = "contém" em cada coluna preenchida, sempre em E — passa pelos
       MESMOS tradutores dos Filtros avançados (nativos, JSON e personalizados). */
    const colFilters: FilterItem[] = (dto.columnFilters ?? [])
      .filter((f) => f.col && f.value?.trim())
      .map((f) => ({ col: f.col, op: 'contains', value: f.value }))

    /* carrega os campos custom só quando o request os referencia (filtro/sort/busca) */
    const referencesCustom =
      !!dto.search?.trim() ||
      (!!dto.sort && !SORT_FIELD[dto.sort.col]) ||
      [...(dto.filters ?? []), ...colFilters].some(
        (f) => f.value?.trim() && !NATIVE_COLS.has(f.col),
      )
    const customFields = referencesCustom
      ? await this.loadPartnerCustomFields(organizationId)
      : new Map<string, CustomFieldMeta>()

    const [jsonConditions, customFilterConds] = await Promise.all([
      Promise.all((dto.filters ?? []).map((f) => this.resolveJsonFilter(organizationId, f))).then(
        (cs) => cs.filter((c): c is object => c !== null),
      ),
      Promise.all(
        (dto.filters ?? [])
          .filter((f) => customFields.has(f.col) && f.value?.trim())
          .map((f) => this.resolveCustomFilter(organizationId, f, customFields.get(f.col)!)),
      ).then((cs) => cs.filter((c): c is object => c !== null)),
    ])
    const searchCustomIds = dto.search?.trim()
      ? await this.resolveCustomSearchIds(organizationId, dto.search.trim(), customFields)
      : []

    const base = buildWhere(
      organizationId,
      dto.search,
      dto.filters,
      dto.logic,
      [...jsonConditions, ...customFilterConds],
      searchCustomIds,
      ocultar,
    )
    const extras: object[] = []
    if (colFilters.length) {
      const [colJson, colCustom] = await Promise.all([
        Promise.all(colFilters.map((f) => this.resolveJsonFilter(organizationId, f))).then((cs) =>
          cs.filter((c): c is object => c !== null),
        ),
        Promise.all(
          colFilters
            .filter((f) => customFields.has(f.col))
            .map((f) => this.resolveCustomFilter(organizationId, f, customFields.get(f.col)!)),
        ).then((cs) => cs.filter((c): c is object => c !== null)),
      ])
      extras.push(
        buildWhere(
          organizationId,
          undefined,
          colFilters,
          'AND',
          [...colJson, ...colCustom],
          [],
          ocultar,
        ),
      )
    }
    if (dto.status) extras.push({ status: dto.status })
    extras.push(filtroDeArquivados(dto.mostrarArquivados)) // L-04: "Mostrar arquivados"
    const where = extras.length ? { AND: [base, ...extras] } : base
    const stats = await this.computeStats(organizationId)

    /* ordenação por campo custom: não há coluna no Partner → carrega ids filtrados,
       ordena pelos valores (rótulo resolvido) e pagina em memória */
    const sortCol = dto.sort?.col
    if (dto.sort && sortCol && !SORT_FIELD[sortCol] && customFields.has(sortCol)) {
      return this.queryByCustomSort(
        organizationId,
        where,
        page,
        pageSize,
        dto.sort.dir,
        sortCol,
        customFields.get(sortCol)!,
        stats,
        ocultar,
      )
    }

    const [data, total] = await this.prisma.$transaction([
      this.prisma.partner.findMany({
        where,
        orderBy: buildOrder(dto.sort),
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: PARTNER_SELECT,
      }),
      this.prisma.partner.count({ where }),
    ])
    return { rows: await this.hydrateRows(data as PartnerSelectRow[], ocultar), total, stats }
  }

  private async queryByCustomSort(
    organizationId: string,
    where: object,
    page: number,
    pageSize: number,
    dir: 'asc' | 'desc',
    fieldId: string,
    meta: CustomFieldMeta,
    stats: { total: number; ativo: number; inativo: number; emCadastramento: number },
    ocultarDadosPessoais = false,
  ) {
    const idRows = await this.prisma.partner.findMany({ where, select: { id: true } })
    const allIds = idRows.map((r) => r.id)

    const valMap = new Map<string, string>()
    for (let i = 0; i < allIds.length; i += IN_CHUNK) {
      const chunk = allIds.slice(i, i + IN_CHUNK)
      const vals = await this.prisma.screenFieldValue.findMany({
        where: { organizationId, subjectType: 'PARTNER', fieldId, subjectId: { in: chunk } },
        select: { subjectId: true, value: true },
      })
      for (const v of vals) valMap.set(v.subjectId, displayCustomValue(v.value, meta))
    }

    // vazios sempre por último, independentemente da direção; empate desempata por id
    const sorted = [...allIds].sort((a, b) =>
      compararValoresDaLista(valMap.get(a) ?? '', valMap.get(b) ?? '', a, b, dir),
    )

    const pageIds = sorted.slice((page - 1) * pageSize, page * pageSize)
    const rows = pageIds.length
      ? await this.prisma.partner.findMany({
          where: idCondition(pageIds, false),
          select: PARTNER_SELECT,
        })
      : []
    const byId = new Map((rows as PartnerSelectRow[]).map((r) => [r.id, r]))
    const ordered = pageIds.map((id) => byId.get(id)).filter((r): r is PartnerSelectRow => !!r)
    return {
      rows: await this.hydrateRows(ordered, ocultarDadosPessoais),
      total: allIds.length,
      stats,
    }
  }
}
