import {
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common'
import {
  aditivoAtivo,
  parcelaVigente,
  terminoVigente,
  valorVigente,
  num,
  lancPago,
  lancPrevisto,
  lancRealizado,
  lancDesvio,
  type CoreAditivo,
  type CoreContract,
  CONTRACT_NUMBERING_KEY,
  formatNumero,
  type NumberingCfg,
} from '@nxt/contracts-core'
import { PrismaService } from '../prisma.service'
import { ConferenciaTelaService, type OrigemDaGravacao } from '../screens/conferencia-tela.service'
import type { CurrentUserData } from '../auth/current-user.decorator'
import { StorageService } from '../files/storage.service'
import { collectAttachmentKeys } from '../files/attachment-keys'
import { CreateContractDto } from './dto/create-contract.dto'
import { UpdateContractDto } from './dto/update-contract.dto'
import { QueryContractsDto } from './dto/query-contracts.dto'
import {
  applyQuery,
  cabeNaLeituraLeve,
  computeStats,
  linhaLeve,
  SELECT_DA_LEITURA_LEVE,
  tamanhoDaPagina,
  type ListRow,
} from './list-query'
import { dinheiroParaGravar } from './dinheiro-do-contrato'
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
import type { CustomFieldMeta } from '../partners/custom-field-query'

/* Numeração automática de contratos (Parâmetros gerais): config em AppSetting (org-level,
   userId=''). A formatação é a mesma da tela, vinda de @nxt/contracts-core (A-04). */

type ContractRecord = {
  id: string
  numero: string
  titulo: string
  tipo: string
  situacao: string
  inicioVigencia: string | null
  terminoVigencia: string | null
  maoDeObra?: boolean | null
  maoDeObraLocal?: string | null
  arquivadoEm?: Date | null
  dataAssinatura: string | null
  moeda: string
  valorTotal: unknown
  valorParcela: unknown
  condicaoPagamento: string | null
  objeto: unknown
  partes: unknown
}

/* ── linha da listagem (deriva dados das partes) ── */
function toRow(c: ContractRecord) {
  const partes = (c.partes as Array<Record<string, string>>) ?? []
  const p0 = partes[0] ?? {}
  const findP = (re: RegExp) => partes.find((p) => re.test(p.papel ?? ''))
  const ctn = findP(/contratante/i)
  const ctd = findP(/contratad/i)
  return {
    id: c.id,
    arquivado: !!c.arquivadoEm,
    numero: c.numero,
    titulo: c.titulo,
    tipo: c.tipo,
    parte_principal: p0.nome ?? '',
    inicio: c.inicioVigencia ?? '',
    termino: c.terminoVigencia ?? null,
    valor_total: num(c.valorTotal as never),
    situacao: c.situacao,
    documento: p0.documento ?? '',
    papel: p0.papel ?? '',
    data_assinatura: c.dataAssinatura ?? '',
    mao_de_obra: c.maoDeObra == null ? '' : c.maoDeObra ? 'Sim' : 'Não',
    moeda: c.moeda ?? '',
    valor_parcela: num(c.valorParcela as never),
    condicao_pagamento: c.condicaoPagamento ?? '',
    objeto: (c.objeto as string[]) ?? [],
    contratante_nome: ctn?.nome ?? '',
    contratante_doc: ctn?.documento ?? '',
    contratada_nome: ctd?.nome ?? '',
    contratada_doc: ctd?.documento ?? '',
  }
}

/* ── Auditoria de contratos ─────────────────────────────────────────────────
   diffContract produz mudanças LEGÍVEIS (não JSON cru): escalares, situação e
   eventos semânticos de aditivos, lançamentos, documentos e partes.
   Mesmo formato do PartnerAuditLog: [{ field, label, before, after }]. */
type AuditChange = { field: string; label: string; before: string; after: string }
type CRec = Record<string, unknown>
export type Maps = {
  tipo: Map<string, string>
  condicao: Map<string, string>
  objeto: Map<string, string>
  papel: Map<string, string>
  forma: Map<string, string>
}

const aVal = (x: unknown): string => (x == null ? '' : String(x))
const aArr = (x: unknown): CRec[] => (Array.isArray(x) ? (x as CRec[]) : [])
const aLbl = (m: Map<string, string>, id: string): string => (id ? (m.get(id) ?? id) : '')
const aMoney = (x: unknown): string => {
  if (x === '' || x == null) return ''
  const n = Number(x)
  return Number.isFinite(n)
    ? n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : ''
}
const aDate = (x: unknown): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(aVal(x))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : aVal(x)
}
const aMesAno = (x: unknown): string => {
  const m = /^(\d{4})-(\d{2})/.exec(aVal(x))
  return m ? `${m[2]}/${m[1]}` : aVal(x)
}
const SIT_LABEL: Record<string, string> = {
  EM_CADASTRO: 'Em cadastro',
  VIGENTE: 'Vigente',
  ENCERRADO: 'Encerrado',
  RESCINDIDO: 'Rescindido',
  CANCELADO: 'Cancelado',
  PENDENTE: 'Em cadastro',
  ATIVO: 'Vigente',
}
const NAT_LABEL: Record<string, string> = { DESPESA: 'Despesa', RECEITA: 'Receita', AMBOS: 'Ambos' }
const aSimNao = (x: unknown): string => (x == null || x === '' ? '' : x ? 'Sim' : 'Não')
const MDO_LOCAL_LABEL: Record<string, string> = {
  CONTRATADA: 'Instalações da contratada',
  CONTRATANTE: 'Instalações da contratante',
  TERCEIRO: 'Instalações de terceiro',
}
const ACAO_LABEL: Record<string, string> = {
  MANUAL: 'Definir manualmente',
  RENOVAR: 'Renovar automaticamente',
  ENCERRAR: 'Encerrar automaticamente',
}

function diffContract(o: CRec, n: CRec, maps: Maps): AuditChange[] {
  const ch: AuditChange[] = []
  const push = (field: string, label: string, b: string, a: string) => {
    if (b !== a) ch.push({ field, label, before: b || '—', after: a || '—' })
  }

  /* situação + escalares */
  push(
    'situacao',
    'Situação',
    SIT_LABEL[aVal(o.situacao)] ?? aVal(o.situacao),
    SIT_LABEL[aVal(n.situacao)] ?? aVal(n.situacao),
  )
  push('numero', 'Número', aVal(o.numero), aVal(n.numero))
  push('titulo', 'Título', aVal(o.titulo), aVal(n.titulo))
  push('descricao', 'Descrição', aVal(o.descricao), aVal(n.descricao))
  push(
    'natureza',
    'Natureza',
    NAT_LABEL[aVal(o.natureza)] ?? aVal(o.natureza),
    NAT_LABEL[aVal(n.natureza)] ?? aVal(n.natureza),
  )
  push('maoDeObra', 'Mão de obra alocada', aSimNao(o.maoDeObra), aSimNao(n.maoDeObra))
  push(
    'maoDeObraLocal',
    'Onde a equipe trabalha',
    MDO_LOCAL_LABEL[aVal(o.maoDeObraLocal)] ?? aVal(o.maoDeObraLocal),
    MDO_LOCAL_LABEL[aVal(n.maoDeObraLocal)] ?? aVal(n.maoDeObraLocal),
  )
  push('tipo', 'Tipo de contrato', aLbl(maps.tipo, aVal(o.tipo)), aLbl(maps.tipo, aVal(n.tipo)))
  push('inicioVigencia', 'Início da vigência', aDate(o.inicioVigencia), aDate(n.inicioVigencia))
  push('terminoVigencia', 'Término da vigência', aDate(o.terminoVigencia), aDate(n.terminoVigencia))
  push(
    'prazoIndeterminado',
    'Prazo indeterminado',
    o.prazoIndeterminado ? 'Sim' : 'Não',
    n.prazoIndeterminado ? 'Sim' : 'Não',
  )
  push(
    'acaoTermino',
    'Ação no término',
    ACAO_LABEL[aVal(o.acaoTermino)] ?? aVal(o.acaoTermino),
    ACAO_LABEL[aVal(n.acaoTermino)] ?? aVal(n.acaoTermino),
  )
  push('dataAssinatura', 'Data de assinatura', aDate(o.dataAssinatura), aDate(n.dataAssinatura))
  push('moeda', 'Moeda', aVal(o.moeda), aVal(n.moeda))
  push('valorTotal', 'Valor total', aMoney(o.valorTotal), aMoney(n.valorTotal))
  push('valorParcela', 'Valor da parcela', aMoney(o.valorParcela), aMoney(n.valorParcela))
  push('qtdParcelas', 'Quantidade de parcelas', aVal(o.qtdParcelas), aVal(n.qtdParcelas))
  push(
    'condicaoPagamento',
    'Condição de pagamento',
    aLbl(maps.condicao, aVal(o.condicaoPagamento)),
    aLbl(maps.condicao, aVal(n.condicaoPagamento)),
  )
  push(
    'formaPagamento',
    'Forma de pagamento',
    aLbl(maps.forma, aVal(o.formaPagamento)),
    aLbl(maps.forma, aVal(n.formaPagamento)),
  )
  push(
    'complementoValor',
    'Complemento do valor',
    aVal(o.complementoValor),
    aVal(n.complementoValor),
  )
  push('observacoes', 'Observações', aVal(o.observacoes), aVal(n.observacoes))
  const objL = (arr: unknown) =>
    (Array.isArray(arr) ? (arr as string[]) : [])
      .map((id) => aLbl(maps.objeto, aVal(id)))
      .join(', ')
  push('objeto', 'Objeto do contrato', objL(o.objeto), objL(n.objeto))

  /* aditivos (ciclo de vida) */
  const oA = aArr(o.aditivos),
    nA = aArr(n.aditivos)
  const oAById = new Map(oA.map((a) => [aVal(a.id), a] as [string, CRec]))
  const nAById = new Map(nA.map((a) => [aVal(a.id), a] as [string, CRec]))
  const numA = (a: CRec) => (a.numero ? `${aVal(a.numero)}º aditivo` : 'aditivo')
  const efA = (a: CRec) =>
    [
      a.alteraTermino && 'prorrogação',
      a.alteraValor && 'reajuste',
      a.alteraObjeto && 'escopo',
      a.alteraPartes && 'cessão',
    ]
      .filter(Boolean)
      .join(', ')
  for (const a of nA)
    if (!oAById.has(aVal(a.id)))
      ch.push({
        field: `aditivo.${aVal(a.id)}`,
        label: 'Aditivo criado',
        before: '—',
        after: `${numA(a)}${efA(a) ? ' — ' + efA(a) : ''}`,
      })
  for (const a of oA)
    if (!nAById.has(aVal(a.id)))
      ch.push({
        field: `aditivo.${aVal(a.id)}`,
        label: 'Aditivo removido',
        before: numA(a),
        after: '—',
      })
  for (const a of nA) {
    const prev = oAById.get(aVal(a.id))
    if (!prev) continue
    const ps = aVal(prev.situacao) || 'ATIVO',
      ns = aVal(a.situacao) || 'ATIVO'
    if (ps !== ns)
      ch.push({
        field: `aditivo.${aVal(a.id)}.situacao`,
        label: ns === 'ATIVO' ? 'Aditivo ativado' : 'Aditivo reaberto para revisão',
        before: '—',
        after: `${numA(a)}${efA(a) ? ' — ' + efA(a) : ''}`,
      })
  }

  /* lançamentos */
  for (const [field, label] of [
    ['pagamentos', 'Pagamento'],
    ['recebimentos', 'Recebimento'],
  ] as const) {
    const oL = aArr(o[field]),
      nL = aArr(n[field])
    const oIds = new Set(oL.map((l) => aVal(l.id))),
      nIds = new Set(nL.map((l) => aVal(l.id)))
    /* previsto sempre; pago (com o desvio) só quando a parcela foi baixada */
    const descL = (l: CRec) => {
      const previsto = lancPrevisto(l as never)
      const partes = [aMoney(previsto)]
      if (lancPago(l as never)) {
        const desvio = lancDesvio(l as never)
        partes.push(
          `pago ${aMoney(lancRealizado(l as never))}${desvio ? ` (${desvio > 0 ? '+' : '−'}${aMoney(Math.abs(desvio))})` : ''}`,
        )
      }
      partes.push(aLbl(maps.forma, aVal(l.forma)), aDate(l.data))
      return partes.filter(Boolean).join(' · ')
    }
    for (const l of nL)
      if (!oIds.has(aVal(l.id)))
        ch.push({
          field: `${field}.${aVal(l.id)}`,
          label: `${label} registrado`,
          before: '—',
          after: descL(l),
        })
    for (const l of oL)
      if (!nIds.has(aVal(l.id)))
        ch.push({
          field: `${field}.${aVal(l.id)}`,
          label: `${label} removido`,
          before: descL(l),
          after: '—',
        })

    /* BAIXA e ESTORNO de parcela mexem em DINHEIRO e antes não deixavam rastro nenhum:
       o diff só enxergava lançamento criado ou removido. Registrar a mudança do valor
       pago (e do previsto) é o que permite responder "quem baixou esta parcela, e quando". */
    const oById = new Map(oL.map((l) => [aVal(l.id), l]))
    const venc = (l: CRec) => aDate(l.vencimento) || aDate(l.data)
    for (const l of nL) {
      const prev = oById.get(aVal(l.id))
      if (!prev) continue
      const eraPago = lancPago(prev as never),
        agoraPago = lancPago(l as never)
      const campo = `${field}.${aVal(l.id)}`

      if (!eraPago && agoraPago) {
        ch.push({
          field: campo,
          label: `${label} baixado · venc. ${venc(l)}`,
          before: `previsto ${aMoney(lancPrevisto(l as never))}`,
          after: descL(l),
        })
      } else if (eraPago && !agoraPago) {
        ch.push({
          field: campo,
          label: `${label} estornado · venc. ${venc(l)}`,
          before: descL(prev),
          after: `previsto ${aMoney(lancPrevisto(l as never))}`,
        })
      } else if (agoraPago && lancRealizado(prev as never) !== lancRealizado(l as never)) {
        ch.push({
          field: campo,
          label: `${label} · valor pago alterado · venc. ${venc(l)}`,
          before: aMoney(lancRealizado(prev as never)),
          after: aMoney(lancRealizado(l as never)),
        })
      }
      if (lancPrevisto(prev as never) !== lancPrevisto(l as never)) {
        ch.push({
          field: campo,
          label: `${label} · valor previsto alterado · venc. ${venc(l)}`,
          before: aMoney(lancPrevisto(prev as never)),
          after: aMoney(lancPrevisto(l as never)),
        })
      }

      /* comprovante: fecha a trilha de quem provou o pagamento, e quando. Compara a KEY
         (o nome pode repetir entre arquivos diferentes); exibe o NOME, que é o que a
         pessoa reconhece. Substituir um comprovante é remoção + anexo numa linha só. */
      const kAnt = aVal(prev.comprovante_key),
        kNovo = aVal(l.comprovante_key)
      if (kAnt !== kNovo) {
        const nomeAnt = aVal(prev.comprovante_nome) || '(sem nome)'
        const nomeNovo = aVal(l.comprovante_nome) || '(sem nome)'
        if (!kAnt)
          ch.push({
            field: `${campo}.comprovante`,
            label: `${label} · comprovante anexado · venc. ${venc(l)}`,
            before: '—',
            after: nomeNovo,
          })
        else if (!kNovo)
          ch.push({
            field: `${campo}.comprovante`,
            label: `${label} · comprovante removido · venc. ${venc(l)}`,
            before: nomeAnt,
            after: '—',
          })
        else
          ch.push({
            field: `${campo}.comprovante`,
            label: `${label} · comprovante substituído · venc. ${venc(l)}`,
            before: nomeAnt,
            after: nomeNovo,
          })
      }
    }
  }

  /* reajustes efetivamente aplicados */
  const oR = aArr(o.reajustesRealizados),
    nR = aArr(n.reajustesRealizados)
  const oRIds = new Set(oR.map((r) => aVal(r.id))),
    nRIds = new Set(nR.map((r) => aVal(r.id)))
  const descR = (r: CRec) => {
    const alvo = aVal(r.base) === 'parcela' ? aMoney(r.parcelaNova) : aMoney(r.valorNovo)
    return [
      aVal(r.indiceSnapshot),
      aVal(r.percentual) !== '' ? `${aVal(r.percentual)}%` : '',
      aMesAno(r.competencia),
      alvo,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  for (const r of nR)
    if (!oRIds.has(aVal(r.id)))
      ch.push({
        field: `reajuste.${aVal(r.id)}`,
        label: 'Reajuste aplicado',
        before: '—',
        after: descR(r),
      })
  for (const r of oR)
    if (!nRIds.has(aVal(r.id)))
      ch.push({
        field: `reajuste.${aVal(r.id)}`,
        label: 'Reajuste removido',
        before: descR(r),
        after: '—',
      })

  /* documentos */
  const oD = aArr(o.documentos),
    nD = aArr(n.documentos)
  const oDIds = new Set(oD.map((d) => aVal(d.id))),
    nDIds = new Set(nD.map((d) => aVal(d.id)))
  const descD = (d: CRec) => aVal(d.nome) || aVal(d.arquivo_nome) || 'documento'
  for (const d of nD)
    if (!oDIds.has(aVal(d.id)))
      ch.push({
        field: `documento.${aVal(d.id)}`,
        label: 'Documento anexado',
        before: '—',
        after: descD(d),
      })
  for (const d of oD)
    if (!nDIds.has(aVal(d.id)))
      ch.push({
        field: `documento.${aVal(d.id)}`,
        label: 'Documento removido',
        before: descD(d),
        after: '—',
      })

  /* partes */
  const oP = aArr(o.partes),
    nP = aArr(n.partes)
  const oPById = new Map(oP.map((p) => [aVal(p.id), p] as [string, CRec]))
  const nPById = new Map(nP.map((p) => [aVal(p.id), p] as [string, CRec]))
  const papelL = (p: CRec) => aLbl(maps.papel, aVal(p.papel)) || 'parte'
  for (const p of nP) {
    const prev = oPById.get(aVal(p.id))
    if (!prev) {
      ch.push({
        field: `parte.${aVal(p.id)}`,
        label: `Parte adicionada · ${papelL(p)}`,
        before: '—',
        after: aVal(p.nome) || '—',
      })
      continue
    }
    if (aVal(prev.ref_id) !== aVal(p.ref_id) || aVal(prev.papel) !== aVal(p.papel))
      ch.push({
        field: `parte.${aVal(p.id)}`,
        label: `Parte alterada · ${papelL(p)}`,
        before: aVal(prev.nome) || '—',
        after: aVal(p.nome) || '—',
      })
  }
  for (const p of oP)
    if (!nPById.has(aVal(p.id)))
      ch.push({
        field: `parte.${aVal(p.id)}`,
        label: `Parte removida · ${papelL(p)}`,
        before: aVal(p.nome) || '—',
        after: '—',
      })

  return ch
}

/** Trilha da CRIAÇÃO (L-04): o "depois" de cada campo preenchido, no mesmo formato da
 *  alteração — o diff a partir do contrato vazio. Antes, a criação registrava só a situação. */
export function mudancasDaCriacao(criado: CRec, maps: Maps): AuditChange[] {
  return diffContract({}, criado, maps)
}

/* Classifica UMA mudança no seu evento: a transição de situação é ATIVADO/EM_REVISAO/...
   (só ela); aditivo/lançamento/documento têm seus eventos; o resto é ATUALIZAÇÃO.
   Assim, alterar campos + ativar num mesmo salvar gera logs SEPARADOS. */
function classifyChange(c: AuditChange, novaSituacao: string): string {
  if (c.field === 'situacao') {
    if (novaSituacao === 'VIGENTE') return 'ATIVADO'
    if (novaSituacao === 'EM_CADASTRO') return 'EM_REVISAO'
    if (novaSituacao === 'ENCERRADO') return 'ENCERRADO'
    if (novaSituacao === 'RESCINDIDO') return 'RESCINDIDO'
    return 'ATUALIZADO'
  }
  if (c.field.startsWith('aditivo')) return 'ADITIVO'
  if (c.field.startsWith('reajuste')) return 'REAJUSTE'
  if (c.field.startsWith('pagamentos') || c.field.startsWith('recebimentos')) return 'LANCAMENTO'
  if (c.field.startsWith('documento')) return 'DOCUMENTO'
  return 'ATUALIZADO'
}
const isTransitionEvent = (ev: string) =>
  ['ATIVADO', 'EM_REVISAO', 'ENCERRADO', 'RESCINDIDO'].includes(ev)

/** De onde vem a gravação (S-22). Ausente = sistema (importação, conector do workflow):
 *  valem os obrigatórios da tela padrão, não as travas. */
export interface ConferenciaDaGravacao {
  actor: CurrentUserData
  origem: OrigemDaGravacao
  customDepois?: Record<string, string>
}
const ATOR_DO_SISTEMA: CurrentUserData = {
  sub: '',
  name: 'Sistema',
  roles: [],
} as unknown as CurrentUserData

@Injectable()
export class ContractsService {
  private readonly logger = new Logger('ContractsService')
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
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
      subject: 'CONTRATO',
      entidadeId,
      antes,
      depois,
      actor: c?.actor ?? ATOR_DO_SISTEMA,
      origem: c?.origem ?? {},
      customDepois: c?.customDepois,
      modo: c ? 'tela' : 'sistema',
    })
  }

  /* Resolve nome/documento das partes "ao vivo" a partir da entidade referenciada
     (parceiro/empresa/unidade) pelo ref_id — assim o contrato sempre reflete os
     dados atuais, mesmo que tenham mudado depois de selecionados. Mantém o snapshot
     gravado como fallback quando a entidade não é encontrada (ex.: excluída). */
  private async resolvePartesLive(contracts: Array<{ partes: unknown }>, organizationId: string) {
    const ids = {
      PARCEIRO: new Set<string>(),
      EMPRESA: new Set<string>(),
      UNIDADE: new Set<string>(),
    }
    for (const c of contracts)
      for (const p of (c.partes as Array<Record<string, string>>) ?? [])
        if (p?.ref_id && ids[p.ref_tipo as keyof typeof ids])
          ids[p.ref_tipo as keyof typeof ids].add(p.ref_id)

    const [partners, empresas, unidades] = await Promise.all([
      ids.PARCEIRO.size
        ? this.prisma.partner.findMany({
            where: { organizationId, id: { in: [...ids.PARCEIRO] } },
            select: { id: true, razaoSocial: true, documento: true },
          })
        : [],
      ids.EMPRESA.size
        ? this.prisma.groupCompany.findMany({
            where: { organizationId, id: { in: [...ids.EMPRESA] } },
            select: { id: true, razaoSocial: true, nomeFantasia: true, cnpj: true },
          })
        : [],
      ids.UNIDADE.size
        ? this.prisma.orgUnit.findMany({
            where: { organizationId, id: { in: [...ids.UNIDADE] } },
            select: { id: true, nome: true, codigo: true },
          })
        : [],
    ])
    const pMap = new Map(
      partners.map((p) => [p.id, { nome: p.razaoSocial, documento: p.documento ?? '' }]),
    )
    const eMap = new Map(
      empresas.map((e) => [
        e.id,
        { nome: e.nomeFantasia || e.razaoSocial, documento: e.cnpj ?? '' },
      ]),
    )
    const uMap = new Map(unidades.map((u) => [u.id, { nome: u.nome, documento: u.codigo ?? '' }]))
    const pick = (tipo: string, id: string) =>
      tipo === 'PARCEIRO'
        ? pMap.get(id)
        : tipo === 'EMPRESA'
          ? eMap.get(id)
          : tipo === 'UNIDADE'
            ? uMap.get(id)
            : undefined

    for (const c of contracts) {
      const partes = (c.partes as Array<Record<string, string>>) ?? []
      c.partes = partes.map((p) => {
        const live = p?.ref_id ? pick(p.ref_tipo, p.ref_id) : undefined
        return live ? { ...p, nome: live.nome, documento: live.documento } : p
      })
    }
  }

  async create(
    dto: CreateContractDto,
    organizationId: string,
    actor?: string,
    actorId?: string,
    conferencia?: ConferenciaDaGravacao,
  ) {
    /* `user` do payload é DESCARTADO (só serve para não vazar como coluna): o autor da
       auditoria vem do token autenticado (`actor`/`actorId`), que o cliente não consegue forjar.
       `user` é o snapshot do nome; `userId` resolve o nome ATUAL na leitura (renome reflete). */
    const { user: _clientUser, ...data } = dto
    await this.conferir(organizationId, null, null, data as Record<string, unknown>, conferencia)
    const numero = await this.resolveNumero(organizationId, (data as { numero?: string }).numero)
    const maps = await this.loadMaps(organizationId)
    /* contrato + trilha na MESMA transação (B-10/L-05): se a trilha falhar, o contrato não
       nasce. A trilha da criação traz o "depois" de cada campo preenchido (L-04) — o mesmo
       diff da alteração, partindo do vazio. */
    return this.prisma.$transaction(async (tx) => {
      const created = await semDuplicado(
        () =>
          tx.contract.create({
            data: { ...dinheiroParaGravar(data), numero, organizationId } as never,
          }),
        numero,
      )
      await tx.contractAuditLog.create({
        data: {
          contractId: created.id,
          user: actor ?? 'Usuário do sistema',
          userId: actorId ?? null,
          event: 'CRIADO',
          changes: mudancasDaCriacao(created as CRec, maps) as never,
        },
      })
      return created
    })
  }

  /** Resolve o número do contrato: no modo AUTO gera pela config e incrementa o contador;
   *  no modo MANUAL (ou sem config) usa o número informado pelo cliente.
   *  O incremento é um CAS pelo `updatedAt` da linha (o @updatedAt muda a cada gravação):
   *  duas criações simultâneas liam o mesmo `proximo` e saíam com o MESMO número — o
   *  perdedor da corrida agora relê e pega o seguinte (auditoria 2026-08-21). */
  private async resolveNumero(organizationId: string, provided?: string): Promise<string> {
    const where = {
      organizationId_userId_key: { organizationId, userId: '', key: CONTRACT_NUMBERING_KEY },
    }
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const row = await this.prisma.appSetting.findUnique({ where })
      const cfg = (row?.value ?? null) as NumberingCfg | null
      if (!row || !cfg || cfg.modo !== 'AUTO') return (provided ?? '').trim()

      const year = new Date().getFullYear()
      let seq: number
      let ano = cfg.ano ?? year
      if (cfg.incluirAno && cfg.ano !== year) {
        seq = cfg.inicio ?? 1
        ano = year
      } // reinício anual
      else seq = cfg.proximo ?? cfg.inicio ?? 1

      const numero = formatNumero(cfg, seq, year)
      const gravado = await this.prisma.appSetting.updateMany({
        where: {
          organizationId,
          userId: '',
          key: CONTRACT_NUMBERING_KEY,
          updatedAt: row.updatedAt,
        },
        data: { value: { ...cfg, proximo: seq + 1, ano } as never },
      })
      if (gravado.count === 1) return numero
      // outra criação incrementou o contador entre a leitura e a gravação — relê.
    }
    throw new ServiceUnavailableException(
      'Não foi possível gerar o número do contrato — tente novamente.',
    )
  }

  /* mapas id -> rótulo das tabelas auxiliares, para a auditoria mostrar nomes (não ids) */
  private async loadMaps(organizationId: string): Promise<Maps> {
    const [tipo, condicao, objeto, papel, forma] = await Promise.all([
      this.loadLookupMap(organizationId, 'nxt:settings:contratos:tipos'),
      this.loadLookupMap(organizationId, 'nxt:settings:contratos:condicoes'),
      this.loadLookupMap(organizationId, 'nxt:settings:contratos:objetos'),
      this.loadLookupMap(organizationId, 'nxt:settings:contratos:papeis:v2'),
      this.loadLookupMap(organizationId, 'nxt:settings:contratos:formas-pagamento'),
    ])
    return { tipo, condicao, objeto, papel, forma }
  }

  /* Carrega uma tabela auxiliar (AppSetting de organização) como mapa id → rótulo atual. */
  private async loadLookupMap(organizationId: string, key: string): Promise<Map<string, string>> {
    const row = await this.prisma.appSetting.findUnique({
      where: { organizationId_userId_key: { organizationId, userId: '', key } },
    })
    const entries = (row?.value as unknown as Array<{ id: string; label: string }> | null) ?? []
    return new Map(entries.map((e) => [e.id, e.label]))
  }

  /* Aplica os termos aditivos sobre o registro (em memória) para refletir o estado
     VIGENTE na listagem/dashboard: término, valor, objeto e partes (cessão). O original
     persistido não muda — a tela de detalhe recebe o bruto e deriva o vigente no front.
     Término/valor/parcela vêm de @nxt/contracts-core, a MESMA implementação que o front
     usa; objeto e partes (cessão) não são financeiros e ficam aqui. */
  private applyAditivos(c: Record<string, unknown>) {
    /* derivar ANTES de mutar o registro — as funções do core leem o estado original */
    const termino = terminoVigente(c as CoreContract)
    const total = valorVigente(c as CoreContract)
    const parcela = parcelaVigente(c as CoreContract)

    for (const a of (c.aditivos as Array<Record<string, unknown>>) ?? []) {
      if (!aditivoAtivo(a as CoreAditivo)) continue
      if (a.alteraObjeto) c.objeto = (a.novoObjeto as unknown[]) ?? []
      if (a.alteraPartes) {
        const cessoes = (a.cessoes as Array<Record<string, string>>) ?? []
        for (const ce of cessoes)
          c.partes = ((c.partes as Array<Record<string, string>>) ?? []).map((p) =>
            p.id === ce.parteId
              ? {
                  ...p,
                  ref_tipo: ce.ref_tipo,
                  ref_id: ce.ref_id,
                  nome: ce.nome,
                  documento: ce.documento,
                }
              : p,
          )
      }
    }

    if (termino) c.terminoVigencia = termino
    c.valorTotal = total
    if (c.valorParcela != null || parcela) c.valorParcela = parcela
  }

  async findAll(organizationId: string) {
    return { rows: await this.loadDerivedRows(organizationId) }
  }

  /** Linhas da org já DERIVADAS (aditivos aplicados, partes/rótulos ao vivo) — base do
   *  findAll e da consulta paginada. Com `ids`, deriva só esses (a página da listagem).
   *  Arquivados ficam de fora, a menos que a tela peça "Mostrar arquivados" (L-04). */
  private async loadDerivedRows(
    organizationId: string,
    opcoes: { ids?: string[]; mostrarArquivados?: boolean } = {},
  ): Promise<ListRow[]> {
    const onde = this.ondeDaListagem(organizationId, opcoes.mostrarArquivados)
    const data = await this.prisma.contract.findMany({
      where: opcoes.ids ? { ...onde, id: { in: opcoes.ids } } : onde,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    })
    for (const c of data as Array<Record<string, unknown>>) this.applyAditivos(c)
    await this.resolvePartesLive(data as Array<{ partes: unknown }>, organizationId)

    /* Resolve ao vivo os rótulos de tabelas auxiliares usados na listagem:
       tipo (coluna) e papel (deriva Contratante/Contratada). Fallback no valor
       gravado para registros legados (gravados como rótulo antes do padrão por id). */
    const [tiposMap, papeisMap] = await Promise.all([
      this.loadLookupMap(organizationId, 'nxt:settings:contratos:tipos'),
      this.loadLookupMap(organizationId, 'nxt:settings:contratos:papeis:v2'),
    ])
    const live = (map: Map<string, string>, v: string) => map.get(v) ?? v
    for (const c of data as Array<{ tipo: string; partes: unknown }>) {
      c.tipo = live(tiposMap, c.tipo)
      for (const p of (c.partes as Array<Record<string, string>>) ?? [])
        p.papel = live(papeisMap, p.papel)
    }

    return data.map((c) => toRow(c as ContractRecord)) as ListRow[]
  }

  /** Quais contratos entram na listagem (um lugar só, para os dois caminhos da consulta). */
  private ondeDaListagem(organizationId: string, mostrarArquivados?: boolean) {
    return { organizationId, ...filtroDeArquivados(mostrarArquivados) } // L-04: "Mostrar arquivados"
  }

  /** Campos personalizados de CONTRATO: CHAVE do campo → tipo/opções (rótulos).
   *  Chaveado por `fieldKey`, não pelo id da linha: o mesmo campo tem uma linha por tela,
   *  e o valor gravado responde pela chave. Por id, a coluna sairia vazia na tela em que
   *  o campo é espelho. */
  private async loadContractCustomFields(
    organizationId: string,
  ): Promise<Map<string, CustomFieldMeta>> {
    const fields = await this.prisma.screenField.findMany({
      where: { source: 'CUSTOM', screen: { organizationId, subjectType: 'CONTRATO' } },
      select: { id: true, fieldKey: true, type: true, options: true },
    })
    return new Map(
      fields.map((f) => [
        f.fieldKey ?? f.id,
        {
          type: f.type,
          options: (f.options as unknown as { value: string; label: string }[] | null) ?? [],
        } as CustomFieldMeta,
      ]),
    )
  }

  /** Consulta PAGINADA da listagem (ver list-query.ts para o porquê de derivar em
   *  memória). Devolve só a página + os valores custom DELA.
   *
   *  Dois caminhos (aderência E-01, 29/11/2026):
   *  - LEVE (a lista ao abrir, os indicadores e a ordenação por coluna gravada): lê do
   *    banco só as colunas de ordenação e situação, decide a ordem e o recorte com as
   *    MESMAS funções do caminho completo e busca o registro inteiro só da página;
   *  - COMPLETO (busca, filtros, ordenação por coluna derivada ou personalizada): deriva
   *    todas as linhas em memória, como antes — essas colunas não existem no banco. */
  async query(dto: QueryContractsDto, organizationId: string) {
    const page = Math.max(1, Math.trunc(dto.page ?? 1) || 1)
    const pageSize = tamanhoDaPagina(dto.pageSize, 25)
    const inicio = (page - 1) * pageSize

    if (cabeNaLeituraLeve(dto)) {
      const leves = (
        await this.prisma.contract.findMany({
          where: this.ondeDaListagem(organizationId, dto.mostrarArquivados),
          select: SELECT_DA_LEITURA_LEVE,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
      ).map((c) => linhaLeve(c as Parameters<typeof linhaLeve>[0]))
      const stats = computeStats(leves) // tiles contam a ORG inteira, não o recorte
      const filtered = applyQuery(leves, {
        situacao: dto.situacao,
        sort: dto.sort ?? null,
        customMeta: new Map(),
        customValues: new Map(),
      })
      const idsDaPagina = filtered.slice(inicio, inicio + pageSize).map((r) => r.id)
      const [completas, valores] = idsDaPagina.length
        ? await Promise.all([
            this.loadDerivedRows(organizationId, {
              ids: idsDaPagina,
              mostrarArquivados: dto.mostrarArquivados,
            }),
            this.prisma.screenFieldValue.findMany({
              where: { organizationId, subjectType: 'CONTRACT', subjectId: { in: idsDaPagina } },
              select: { subjectId: true, fieldId: true, value: true },
            }),
          ])
        : [[], []]
      const porId = new Map(completas.map((r) => [r.id, r]))
      const pageRows = idsDaPagina.map((id) => porId.get(id)).filter((r): r is ListRow => !!r)
      const pageValues: Record<string, Record<string, string>> = {}
      for (const v of valores) (pageValues[v.subjectId] ??= {})[v.fieldId] = v.value ?? ''
      return { rows: pageRows, total: filtered.length, stats, customValues: pageValues }
    }

    const [rows, customMeta, valores] = await Promise.all([
      this.loadDerivedRows(organizationId, { mostrarArquivados: dto.mostrarArquivados }),
      this.loadContractCustomFields(organizationId),
      this.prisma.screenFieldValue.findMany({
        where: { organizationId, subjectType: 'CONTRACT' },
        select: { subjectId: true, fieldId: true, value: true },
      }),
    ])
    const customValues = new Map<string, Map<string, string>>()
    for (const v of valores) {
      if (!customValues.has(v.subjectId)) customValues.set(v.subjectId, new Map())
      customValues.get(v.subjectId)!.set(v.fieldId, v.value ?? '')
    }

    const stats = computeStats(rows) // tiles contam a ORG inteira, não o recorte
    const filtered = applyQuery(rows, {
      search: dto.search,
      situacao: dto.situacao,
      columnFilters: dto.columnFilters,
      filters: dto.filters,
      logic: dto.logic,
      sort: dto.sort ?? null,
      customMeta,
      customValues,
    })
    const pageRows = filtered.slice(inicio, inicio + pageSize)

    /* Valores custom BRUTOS só da página — o front formata para exibir, como antes. */
    const pageValues: Record<string, Record<string, string>> = {}
    for (const r of pageRows) {
      const vals = customValues.get(r.id)
      if (vals?.size) pageValues[r.id] = Object.fromEntries(vals)
    }

    return { rows: pageRows, total: filtered.length, stats, customValues: pageValues }
  }

  async findOne(id: string, organizationId: string) {
    const contract = await this.prisma.contract.findFirst({ where: { id, organizationId } })
    if (!contract) throw new NotFoundException('Contrato não encontrado')
    await this.resolvePartesLive([contract as { partes: unknown }], organizationId)
    return contract
  }

  async update(
    id: string,
    dto: UpdateContractDto,
    organizationId: string,
    actor?: string,
    actorId?: string,
    conferencia?: ConferenciaDaGravacao,
  ) {
    /* busca o BRUTO (sem resolvePartesLive) para o diff comparar estado gravado vs novo */
    const old = await this.prisma.contract.findFirst({ where: { id, organizationId } })
    if (!old) throw new NotFoundException('Contrato não encontrado')
    conferirNaoArquivado('contrato', old)
    /* `user` do payload é descartado — o autor vem do token (`actor`), não do cliente */
    const { user: _clientUser, motivo, versao: versaoLida, ...data } = dto
    /* edição simultânea (B-16): a tela diz qual versão leu; outra gravação no meio = 409 */
    const versao = versaoDoPedido(versaoLida)
    if (versao && !mesmaVersao(old.updatedAt, versao))
      throw conflitoDeEdicao('contrato', await this.ultimaAlteracao(id))
    await this.conferir(
      organizationId,
      id,
      old as Record<string, unknown>,
      data as Record<string, unknown>,
      conferencia,
    )
    const maps = await this.loadMaps(organizationId)

    /* gravação + trilha na MESMA transação (B-10/L-05): se a trilha falhar, a alteração
       volta junto — não existe mudança no contrato sem rastro. */
    const updated = await this.prisma.$transaction(async (tx) => {
      const numero = (data as { numero?: string }).numero ?? old.numero
      const salvo = versao
        ? /* o UPDATE só casa se a versão ainda for a lida — duas gravações simultâneas não passam */
          await semDuplicado(async () => {
            const r = await tx.contract.updateMany({
              where: { id, organizationId, updatedAt: versao },
              data: dinheiroParaGravar(data) as never,
            })
            if (r.count !== 1)
              throw conflitoDeEdicao('contrato', await this.ultimaAlteracao(id, tx))
            return (await tx.contract.findFirst({ where: { id } }))!
          }, numero)
        : await semDuplicado(
            () => tx.contract.update({ where: { id }, data: dinheiroParaGravar(data) as never }),
            numero,
          )

      const changes = diffContract(old as CRec, salvo as CRec, maps)
      if (changes.length) {
        /* cada mudança vai pro SEU evento (situação → transição; campos → Atualização; etc.),
           gerando um log por evento. O motivo acompanha só a transição de situação. */
        const na = aVal(salvo.situacao)
        const byEvent = new Map<string, AuditChange[]>()
        for (const c of changes) {
          const ev = classifyChange(c, na)
          const list = byEvent.get(ev) ?? []
          list.push(c)
          byEvent.set(ev, list)
        }
        /* não-transições primeiro; a transição por último (createdAt maior → topo do histórico) */
        const order = [...byEvent.keys()].sort(
          (a, b) => Number(isTransitionEvent(a)) - Number(isTransitionEvent(b)),
        )
        for (const ev of order) {
          await tx.contractAuditLog.create({
            data: {
              contractId: id,
              user: actor ?? 'Usuário do sistema',
              userId: actorId ?? null,
              event: ev,
              motivo: isTransitionEvent(ev) && motivo?.trim() ? motivo.trim() : null,
              changes: byEvent.get(ev) as never,
            },
          })
        }
      }
      return salvo
    })

    /* FRENTE 1 — apagar no salvar: as keys que estavam no contrato e sumiram nesta atualização
       (anexo removido ou substituído na UI) viram lixo no storage no instante do salvar. Apaga
       na hora, best-effort — a falha não impede o salvar (a varredura agendada recolhe o que
       escapar). Uma key só é referenciada pelo contrato que a subiu, então cair da linha
       significa que ninguém mais a usa: é seguro apagar. */
    const antes = this.anexosDo(old as Record<string, unknown>)
    const depois = new Set(this.anexosDo(updated as Record<string, unknown>))
    for (const key of antes) {
      if (depois.has(key)) continue
      try {
        await this.storage.delete(key)
      } catch (e) {
        this.logger.warn(
          `anexo ${key} (removido do contrato ${id}) não pôde ser apagado: ${String(e)}`,
        )
      }
    }

    return updated
  }

  /** Quem alterou por último (para a frase do 409 da edição simultânea). */
  private async ultimaAlteracao(
    contractId: string,
    db: Pick<PrismaService, 'contractAuditLog'> = this.prisma,
  ) {
    return db.contractAuditLog.findFirst({
      where: { contractId },
      orderBy: { createdAt: 'desc' },
      select: { user: true, createdAt: true },
    })
  }

  async getAuditLogs(contractId: string, organizationId: string) {
    const exists = await this.prisma.contract.findFirst({
      where: { id: contractId, organizationId },
      select: { id: true },
    })
    if (!exists) throw new NotFoundException('Contrato não encontrado')
    const logs = await this.prisma.contractAuditLog.findMany({
      where: { contractId },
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

  /** Chaves de TODO anexo do contrato (documentos, arquivos de aditivo, comprovantes de
   *  parcela). Reconhece por SHAPE da key, não por lista de campos: qualquer anexo novo é
   *  coberto sozinho, sem ninguém lembrar de cadastrá-lo aqui — a exclusão continua completa.
   *  Como as keys carregam o prefixo da organização, só as do PRÓPRIO contrato aparecem na
   *  sua linha. Ver [[collectAttachmentKeys]] em files/attachment-keys.ts. */
  private anexosDo(c: Record<string, unknown>): string[] {
    return [...collectAttachmentKeys(c)]
  }

  /** Arquiva o contrato (L-04): sai das listas, dos avisos e da rotina automática, mas nada
   *  é apagado — nem o registro, nem a trilha, nem os anexos. A marca e a trilha vão na
   *  mesma transação. O `updateMany` com `arquivadoEm: null` resolve a corrida de dois
   *  arquivamentos simultâneos: só um conta. */
  async arquivar(id: string, organizationId: string, autor: AutorDoArquivamento, motivo?: string) {
    return this.prisma.$transaction(async (tx) => {
      const atual = await tx.contract.findFirst({
        where: { id, organizationId },
        select: { arquivadoEm: true, arquivadoPor: true },
      })
      if (!atual) throw new NotFoundException('Contrato não encontrado')
      exigir(motivoParaNaoArquivar('contrato', atual))
      const agora = new Date()
      const r = await tx.contract.updateMany({
        where: { id, organizationId, arquivadoEm: null },
        data: dadosDeArquivar(autor, agora),
      })
      if (r.count !== 1) exigir('Este contrato acabou de ser arquivado por outra pessoa.')
      await tx.contractAuditLog.create({
        data: {
          contractId: id,
          user: autor.nome,
          userId: autor.id ?? null,
          event: 'ARQUIVADO',
          motivo: motivo?.trim() || null,
          changes: mudancasDoArquivamento('ARQUIVADO', atual, agora, autor) as never,
        },
      })
      return tx.contract.findFirst({ where: { id } })
    })
  }

  /** Restaura um contrato arquivado (só admin, no controller). */
  async restaurar(id: string, organizationId: string, autor: AutorDoArquivamento) {
    return this.prisma.$transaction(async (tx) => {
      const atual = await tx.contract.findFirst({
        where: { id, organizationId },
        select: { arquivadoEm: true, arquivadoPor: true },
      })
      if (!atual) throw new NotFoundException('Contrato não encontrado')
      exigir(motivoParaNaoRestaurar('contrato', atual))
      const r = await tx.contract.updateMany({
        where: { id, organizationId, arquivadoEm: { not: null } },
        data: dadosDeRestaurar(),
      })
      if (r.count !== 1) exigir('Este contrato acabou de ser restaurado por outra pessoa.')
      await tx.contractAuditLog.create({
        data: {
          contractId: id,
          user: autor.nome,
          userId: autor.id ?? null,
          event: 'RESTAURADO',
          changes: mudancasDoArquivamento('RESTAURADO', atual, null, autor) as never,
        },
      })
      return tx.contract.findFirst({ where: { id } })
    })
  }

  /* Consulta a série mensal de um índice na API pública do Banco Central (SGS) e devolve
     [{ competencia: 'yyyy-mm', valor: <% do mês> }]. Fonte opcional (Fase 3): a tabela manual
     continua sendo a fonte de verdade; este import só é usado quando o servidor tem internet. */
  async importBcb(
    code: string,
    from?: string,
    to?: string,
    full = false,
  ): Promise<Array<{ competencia: string; valor: number }>> {
    if (!code || !/^\d+$/.test(code))
      throw new BadRequestException('Código da série (SGS) inválido.')
    const toBcbDate = (yyyymm: string | undefined, mesesAtras: number): string => {
      let d: Date
      if (yyyymm && /^\d{4}-\d{2}$/.test(yyyymm)) {
        const [y, m] = yyyymm.split('-').map(Number)
        d = new Date(Date.UTC(y, m - 1, 1))
      } else {
        d = new Date()
        d.setUTCDate(1)
        d.setUTCMonth(d.getUTCMonth() - mesesAtras)
      }
      return `01/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
    }
    // full = série completa (sem intervalo → BCB devolve toda a série); senão, janela padrão de 5 anos
    const url = full
      ? `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados?formato=json`
      : `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados?formato=json&dataInicial=${toBcbDate(from, 60)}&dataFinal=${toBcbDate(to, 0)}`
    let raw: Array<{ data: string; valor: string }>
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(String(res.status))
      raw = (await res.json()) as Array<{ data: string; valor: string }>
    } catch {
      throw new ServiceUnavailableException(
        'Não foi possível consultar o Banco Central (verifique a conexão do servidor).',
      )
    }
    return (raw ?? [])
      .map((d) => {
        const [, mm, yyyy] = String(d.data).split('/')
        return {
          competencia: yyyy && mm ? `${yyyy}-${mm}` : '',
          valor: Number(String(d.valor).replace(',', '.')),
        }
      })
      .filter((x) => x.competencia && Number.isFinite(x.valor))
  }
}
