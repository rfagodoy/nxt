'use client'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import {
  Building2,
  Phone,
  MapPin,
  CreditCard,
  Users,
  Briefcase,
  Clock,
  Plus,
  X,
  SlidersHorizontal,
  CheckCircle2,
  RotateCcw,
  Pencil,
  Ban,
  UserCog,
  Eye,
  type LucideIcon,
} from 'lucide-react'
import { LoadErrorInline } from '@/components/list/load-error'
import { ResponsaveisSection } from '@/components/responsaveis/responsaveis-section'
import { cn } from '@/lib/utils'
import { DENS_CEL, DENS_CAB, DENS_TABELA } from '@/lib/densidade'
import { apiFetch, motivoDoErro, cabecalhosDaTarefa, type OrigemDaTarefa } from '@/lib/http'
import {
  faltantesParceiro,
  rotuloDeSecao,
  SECOES_PARCEIRO,
  type AcaoSalvar,
} from '@/lib/campos-obrigatorios'
import { AvisoCamposFaltantes } from '@/components/forms/aviso-campos-faltantes'
import { usePartnerFields, useFieldVisibility } from '@/hooks/use-partner-fields'
import { getLogUser } from '@/hooks/use-partner-logs'
import { SaveStatus } from '@/components/save-status'
import {
  useArquivamento,
  estadoDeArquivo,
  type EstadoDeArquivo,
} from '@/components/forms/arquivamento'
import { useScreens, getScreenValues } from '@/hooks/use-screens'
import { pickDefaultScreen, resolvePartnerSections } from '@/lib/screen-partner-layout'
import { reconcileNative } from '@/lib/screen-native-structure'
import type { Screen } from '@/lib/screen-types'
import { isDocumentoValido } from '@nxt/contracts-core'
import { estaOculto } from '@/lib/dados-pessoais'
import { useSession } from '@/lib/session-context'
import { DadosDoTitular } from './dados-do-titular'
import { PartnerSectionBody } from './partner-screen-body'
import {
  usePartnerForm,
  newPCon,
  newPEnd,
  newPBan,
  CategoryTabs,
  IdentificacaoFields,
  ContatoFields,
  EnderecoFields,
  BancarioFields,
  SociosFields,
  CnaeFields,
  validateSociosParticipacao,
  CATEGORIES,
  maskCNPJ,
  maskCPF,
  type PartnerCategory,
} from '@/components/partners/partner-fields'

export interface PartnerAPI {
  id: string
  organizationId: string
  categoria: string
  status: string
  documento: string | null
  razaoSocial: string
  nomeFantasia: string | null
  ie: string | null
  im: string | null
  rg: string | null
  orgaoExpedidor: string | null
  dataNascimento: string | null
  dataAbertura: string | null
  naturezaJuridica: string | null
  paisOrigem: string | null
  contatos: DCon[]
  enderecos: DEnd[]
  bancos: DBan[]
  socios: DSoc[]
  cnaePrincipal: string | null
  cnaesSecundarios: string[] | null
  createdAt: string
  updatedAt: string
  /** LGPD (P-03): a API mascarou os dados pessoais — quem pede não tem a permissão */
  dadosPessoaisOcultos?: boolean
}

interface DCon {
  id: string
  email: string
  nome: string
  telefone: string
  celular: string
  cargo: string
  website: string
}
interface DEnd {
  id: string
  cep: string
  estado: string
  logradouro: string
  numero: string
  complemento: string
  bairro: string
  cidade: string
  address1: string
  address2: string
  pais_endereco: string
}
interface DBan {
  id: string
  banco: string
  tipo_conta: string
  agencia: string
  conta: string
  pix: string
}
interface DSoc {
  id: string
  nome: string
  documento: string
  participacao: string
  cargo: string
}

const STATUS_LABEL: Record<string, string> = {
  ATIVO: 'Ativo',
  EM_CADASTRAMENTO: 'Em cadastro',
  INATIVO: 'Inativo',
}

/* ── ícones/cores por evento (mesma linguagem visual do histórico de contratos) ── */
const EVENT_META: Record<string, { label: string; color: string; icon: LucideIcon }> = {
  EM_CADASTRAMENTO: { label: 'Cadastrado', color: 'emerald', icon: Plus },
  EM_REVISAO: { label: 'Habilitado para alteração', color: 'amber', icon: RotateCcw },
  ATIVADO: { label: 'Ativado', color: 'emerald', icon: CheckCircle2 },
  INATIVADO: { label: 'Inativado', color: 'gray', icon: Ban },
  REATIVADO: { label: 'Reativado', color: 'teal', icon: RotateCcw },
  ALTERADO: { label: 'Atualização', color: 'blue', icon: Pencil },
  RESPONSAVEL: { label: 'Responsável', color: 'blue', icon: UserCog },
  ARQUIVADO: { label: 'Arquivado', color: 'gray', icon: Ban },
  RESTAURADO: { label: 'Restaurado', color: 'teal', icon: RotateCcw },
  IMPORTACAO_DESFEITA: { label: 'Importação desfeita', color: 'amber', icon: RotateCcw },
}
const EVENT_FALLBACK = { label: 'Alteração', color: 'blue', icon: Pencil }
const DOT_CLS: Record<string, string> = {
  emerald: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  blue: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  red: 'bg-red-500/10 text-red-600 dark:text-red-500',
  teal: 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
  gray: 'bg-gray-500/10 text-gray-600 dark:text-gray-400',
}

/* ── filtros do Histórico (auditoria) — client-side ── */
const HIST_COLUMNS = [
  { key: 'eventLabel', label: 'Evento' },
  { key: 'ts', label: 'Data / Hora' },
  { key: 'user', label: 'Usuário' },
  { key: 'label', label: 'Campo Alterado' },
  { key: 'before', label: 'Valor Anterior' },
  { key: 'after', label: 'Novo Valor' },
]

function fmtAuditTs(ts: string): string {
  return new Date(ts).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function matchAudit(cell: string, op: string, raw: string): boolean {
  const c = cell.toLowerCase(),
    v = raw.toLowerCase()
  const nc = Number(cell.replace(',', '.')),
    nv = Number(raw.replace(',', '.'))
  const bothNum = cell.trim() !== '' && raw.trim() !== '' && !Number.isNaN(nc) && !Number.isNaN(nv)
  switch (op) {
    case 'eq':
      return c === v
    case 'neq':
      return c !== v
    case 'startsWith':
      return c.startsWith(v)
    case 'notStartsWith':
      return !c.startsWith(v)
    case 'endsWith':
      return c.endsWith(v)
    case 'notEndsWith':
      return !c.endsWith(v)
    case 'notContains':
      return !c.includes(v)
    case 'gt':
      return bothNum ? nc > nv : c > v
    case 'gte':
      return bothNum ? nc >= nv : c >= v
    case 'lt':
      return bothNum ? nc < nv : c < v
    case 'lte':
      return bothNum ? nc <= nv : c <= v
    default:
      return c.includes(v)
  }
}

const OPERATORS = [
  { value: 'contains', label: 'Contém' },
  { value: 'notContains', label: 'Não contém' },
  { value: 'eq', label: 'Igual a' },
  { value: 'neq', label: 'Diferente de' },
  { value: 'startsWith', label: 'Começa com' },
  { value: 'notStartsWith', label: 'Não começa com' },
  { value: 'endsWith', label: 'Termina com' },
  { value: 'notEndsWith', label: 'Não termina com' },
  { value: 'gt', label: 'Maior que' },
  { value: 'gte', label: 'Maior ou igual a' },
  { value: 'lt', label: 'Menor que' },
  { value: 'lte', label: 'Menor ou igual a' },
]

interface AuditChange {
  field: string
  label: string
  before: string
  after: string
}
interface AuditEntry {
  id: string
  createdAt: string
  user: string
  event: string
  motivo: string | null
  changes: AuditChange[]
}

/* ── painel de aba: só renderiza quando a aba está ativa (o título é a própria sub-aba) ── */
function DSection({ active, children }: { active: boolean; children: React.ReactNode }) {
  if (!active) return null
  return (
    <div className="rounded-xl border bg-card p-[var(--secao-pad)] space-y-[var(--form-gap)] shadow-sm">
      {children}
    </div>
  )
}

export function PartnerDetailView({
  partner,
  onSaved,
  onDirtyChange,
  screen,
  readOnly: readOnlyProp,
  lockedFields,
  origem,
}: {
  partner: PartnerAPI
  onClose: () => void
  onSaved: () => void
  onDirtyChange?: (dirty: boolean) => void
  /** Override: renderiza dirigido por ESTA tela (runtime de workflow). Ausente = padrão. */
  screen?: Screen
  /** CONSULTA (atividade de workflow com entityMode=VIEW): campos travados e nenhuma
   *  ação que grave — nem as que a situação normalmente permitiria. */
  readOnly?: boolean
  /** Campos travados pela ATIVIDADE do workflow (ids de campo da tela). Só apertam. */
  lockedFields?: string[]
  /** gravação de dentro de uma tarefa (a API aplica a tela da etapa) */
  origem?: OrigemDaTarefa
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const partnerForm = usePartnerForm({
    category: partner.categoria as PartnerCategory,
    /* "(oculto)" (LGPD) não passa pela máscara de CPF — viraria vazio */
    documento: ((d, c) =>
      estaOculto(d) ? d : c === 'PJ_BR' ? maskCNPJ(d) : c === 'PF_BR' ? maskCPF(d) : d)(
      partner.documento ?? '',
      partner.categoria,
    ),
    razaoSocial: partner.razaoSocial ?? '',
    nomeFantasia: partner.nomeFantasia ?? '',
    ie: partner.ie ?? '',
    im: partner.im ?? '',
    rg: partner.rg ?? '',
    orgaoExpedidor: partner.orgaoExpedidor ?? '',
    dataNascimento: partner.dataNascimento ?? '',
    dataAbertura: partner.dataAbertura ?? '',
    naturezaJuridica: partner.naturezaJuridica ?? '',
    paisOrigem: partner.paisOrigem ?? (partner.categoria === 'PF_BR' ? 'Brasil' : ''),
    contatos: partner.contatos?.length ? partner.contatos : [newPCon()],
    enderecos: partner.enderecos?.length ? partner.enderecos : [newPEnd()],
    bancos: partner.bancos?.length ? partner.bancos : [newPBan()],
    socios: partner.socios ?? [],
    cnaePrincipal: partner.cnaePrincipal ?? '',
    cnaesSecundarios: partner.cnaesSecundarios ?? [],
  })
  const v = partnerForm.values
  const category = v.category

  /* indicador de "não salvo": compara o estado atual com o baseline (capturado na montagem) —
     para a aba (workspace) e para o selo de estado no cabeçalho */
  const cleanRef = useRef<string | null>(null)
  const [dirty, setDirtyLocal] = useState(false)
  const [justSaved, setJustSaved] = useState(false) // "Salvo" verde por instantes após salvar
  const [screenValues, setScreenValues] = useState<Record<string, string>>({}) // valores das telas personalizadas
  const [screenDirty, setScreenDirty] = useState(false)
  useEffect(() => {
    if (cleanRef.current === null) cleanRef.current = JSON.stringify(v)
    const d = (cleanRef.current !== null && JSON.stringify(v) !== cleanRef.current) || screenDirty
    setDirtyLocal(d)
    onDirtyChange?.(d)
  }, [v, screenDirty, onDirtyChange])
  useEffect(() => {
    if (!justSaved) return
    const t = setTimeout(() => setJustSaved(false), 2000)
    return () => clearTimeout(t)
  }, [justSaved])

  /* edição respeita a visibilidade de campo e renderiza campos personalizados (paridade com o cadastro) */
  const { isVisibleInForm } = useFieldVisibility()
  const { fieldsForSection } = usePartnerFields()
  const vfs = (section: string) =>
    fieldsForSection(section).filter(
      (f) => (f.visible === 'form' || f.visible === 'both') && isVisibleInForm(f.id),
    )

  /* R2 — a tela padrão (isDefault/ACTIVE) desenha o cadastro; valores custom ligados ao Save. */
  const { screens: allScreens } = useScreens('FORNECEDOR')
  const defaultScreen = useMemo(
    () => (screen ? reconcileNative(screen) : pickDefaultScreen(allScreens)),
    [screen, allScreens],
  )
  const screenDriven = !!defaultScreen
  /* Consulta pode vir da ETAPA (entityMode=VIEW) ou da própria TELA (somente consulta).
     As duas produzem o mesmo efeito: campos travados e nenhuma ação que grave. */
  /* O registro completo (a aba pode ter nascido da linha da lista): de onde sai o estado de
     arquivamento (L-04). */
  const [arquivo, setArquivo] = useState<EstadoDeArquivo>(
    estadoDeArquivo(partner as unknown as Record<string, unknown>),
  )
  /* versão lida (updatedAt): vai no PATCH; outra gravação no meio = 409 (B-16) */
  const versaoRef = useRef<string | null>(
    (partner as unknown as { updatedAt?: string }).updatedAt ?? null,
  )
  const lerRegistro = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/partners/${partner.id}`)
      if (!res.ok) return
      const r = (await res.json()) as Record<string, unknown>
      setArquivo(estadoDeArquivo(r))
      versaoRef.current = (r.updatedAt as string | undefined) ?? versaoRef.current
    } catch {
      /* mantém o que veio da lista */
    }
  }, [partner.id])
  useEffect(() => {
    void lerRegistro()
  }, [lerRegistro])
  const arquivamento = useArquivamento('partners', partner.id, arquivo, () => {
    void lerRegistro()
    onSaved()
  })
  const readOnly = readOnlyProp || !!defaultScreen?.readOnly || !!arquivo.arquivadoEm // arquivado não se altera (L-04)
  useEffect(() => {
    let alive = true
    void getScreenValues('PARTNER', partner.id).then((vals) => {
      if (!alive) return
      const map: Record<string, string> = {}
      vals.forEach((x) => {
        map[x.fieldId] = x.value
      })
      setScreenValues(map)
    })
    return () => {
      alive = false
    }
  }, [partner.id])
  const onScreenChange = (fieldId: string, value: string) => {
    setScreenValues((p) => ({ ...p, [fieldId]: value }))
    setScreenDirty(true)
  }

  const [tab, setTab] = useState<string>('identificacao')
  const [situacao, setSituacao] = useState(partner.status)
  const [showMotivo, setShowMotivo] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [motivoAction, setMotivoAction] = useState<'habilitar' | 'inativar' | 'reativar' | ''>('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [audit, setAudit] = useState<AuditEntry[]>([])
  /* Falha ao carregar o histórico ≠ "Nenhuma alteração registrada" (Q-03). */
  const [falhaAudit, setFalhaAudit] = useState(false)
  /* LGPD (P-08): atendimento ao titular, só para o admin */
  const { data: sessao } = useSession()
  const ehAdmin = sessao?.user.role === 'admin'
  const [showTitular, setShowTitular] = useState(false)
  const fetchAudit = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/partners/${partner.id}/audit`)
      if (!res.ok) {
        setFalhaAudit(true)
        return
      }
      setAudit((await res.json()) as AuditEntry[])
      setFalhaAudit(false)
    } catch {
      setFalhaAudit(true)
    }
  }, [partner.id])
  useEffect(() => {
    void fetchAudit()
  }, [fetchAudit])

  /* linhas planas: cada alteração vira uma linha (Evento/Data/Hora/Usuário repetidos) */
  const auditRows = audit.flatMap((e) => {
    const meta = EVENT_META[e.event] ?? EVENT_FALLBACK
    return (e.changes ?? []).map((c, i) => ({
      key: `${e.id}_${i}`,
      ts: e.createdAt,
      user: e.user,
      eventLabel: meta.label,
      color: meta.color,
      Icon: meta.icon,
      motivo: c.field === 'status' ? e.motivo : null,
      label: c.label,
      before: c.before,
      after: c.after,
    }))
  })

  /* filtros do histórico (client-side, igual à tabela de parceiros) */
  const [showHistFilters, setShowHistFilters] = useState(false)
  const [histLogic, setHistLogic] = useState<'AND' | 'OR'>('AND')
  const [histFilters, setHistFilters] = useState<
    { id: string; col: string; op: string; value: string }[]
  >([])

  const addHistFilter = () =>
    setHistFilters((p) => [
      ...p,
      { id: `hf${Date.now()}`, col: 'label', op: 'contains', value: '' },
    ])
  const removeHistFilter = (id: string) => setHistFilters((p) => p.filter((f) => f.id !== id))
  const updateHistFilter = (id: string, key: 'col' | 'op' | 'value', val: string) =>
    setHistFilters((p) => p.map((f) => (f.id === id ? { ...f, [key]: val } : f)))
  const clearHistFilters = () => setHistFilters([])

  const activeHistFilters = histFilters.filter((f) => f.value.trim())
  const filteredAuditRows = auditRows.filter((r) => {
    if (!activeHistFilters.length) return true
    const cellOf = (col: string) =>
      col === 'ts' ? fmtAuditTs(r.ts) : String((r as Record<string, unknown>)[col] ?? '')
    const res = activeHistFilters.map((f) => matchAudit(cellOf(f.col), f.op, f.value.trim()))
    return histLogic === 'AND' ? res.every(Boolean) : res.some(Boolean)
  })

  const histSelCls =
    'h-7 rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'

  const isPJ = category === 'PJ_BR' || category === 'PJ_EST'
  const isPJBR = category === 'PJ_BR' // CNAE é classificação nacional: só PJ brasileira
  const locked = readOnly || situacao !== 'EM_CADASTRAMENTO'

  const docLabel = category === 'PJ_BR' ? 'CNPJ' : category === 'PF_BR' ? 'CPF' : 'Código'
  const catLabel = CATEGORIES.find((c) => c.value === category)?.label ?? category

  /* R2 — seções resolvidas da tela padrão (ordem/rótulos/visibilidade); gating de categoria por cima.
     R3 — o Histórico entrou na estrutura da tela (seção-bloco só-detalhe): agora liga/desliga pela tela. */
  /* Campos travados por ESTA atividade do workflow (camada 2). Só apertam: o que a Tela
     já travou segue travado, e um id daqui nunca destrava nada. */
  const stepLocked = useMemo(() => new Set(lockedFields ?? []), [lockedFields])
  const screenSections = useMemo(
    () =>
      defaultScreen
        ? resolvePartnerSections(defaultScreen, category as PartnerCategory, 'detail', {
            stepLocked,
            screenReadOnly: readOnlyProp || undefined,
          })
        : [],
    [defaultScreen, category, stepLocked, readOnlyProp],
  )

  /* abas: dirigidas pela tela quando há tela padrão (o Histórico é uma seção da tela, quando visível);
     senão, seções nativas (sem a antiga aba "Telas"). */
  const baseTabs = screenDriven
    ? screenSections.map((s) => ({ id: s.key, label: s.label, icon: s.icon }))
    : [
        { id: 'identificacao', label: 'Identificação', icon: Building2 },
        ...(isPJBR ? [{ id: 'cnae', label: 'CNAE', icon: Briefcase }] : []),
        { id: 'contato', label: 'Contato', icon: Phone },
        { id: 'endereco', label: 'Endereço', icon: MapPin },
        { id: 'bancario', label: 'Dados Bancários', icon: CreditCard },
        ...(isPJ ? [{ id: 'socios', label: 'Sócios', icon: Users }] : []),
        { id: 'historico', label: 'Histórico', icon: Clock },
      ]
  // "Partes envolvidas" (pessoas por papel) = logo ANTES do Histórico (última seção
  // de dados, antes da trilha de auditoria). Seção fixa, fora da tela customizável.
  const responsaveisTab = { id: 'responsaveis', label: 'Partes envolvidas', icon: UserCog }
  const hIdx = baseTabs.findIndex((t) => t.id === 'historico')
  const sectionTabs =
    hIdx >= 0
      ? [...baseTabs.slice(0, hIdx), responsaveisTab, ...baseTabs.slice(hIdx)]
      : [...baseTabs, responsaveisTab]

  /* se a aba ativa deixar de existir (ex.: trocar PJ→PF, ou CNAE ao sair de PJ_BR), volta para a primeira. */
  useEffect(() => {
    if (!sectionTabs.some((t) => t.id === tab)) setTab(sectionTabs[0]?.id ?? 'identificacao')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPJ, isPJBR, screenDriven, screenSections.length, tab])

  /* Campos obrigatórios: a MESMA regra do cadastro novo. Antes, o Ativar daqui só conferia
     os campos personalizados. A lista é recalculada a cada render (o aviso encolhe e some). */
  const [tentativa, setTentativa] = useState<AcaoSalvar | null>(null)
  const calcFaltantes = (acao: AcaoSalvar) =>
    faltantesParceiro(v, {
      acao,
      secoes: screenDriven ? screenSections : null,
      valores: screenValues,
    })
  const faltantes = tentativa ? calcFaltantes(tentativa) : []
  const rotuloSecao = rotuloDeSecao(SECOES_PARCEIRO, screenDriven ? screenSections : null)

  const handleSave = async (statusOverride?: string, motivoTexto?: string) => {
    /* obrigatórios: salvar rascunho cobra o nome; ativar/reativar cobra o cadastro completo.
       Outras transições (inativar, habilitar para alteração) não ficam presas em campo. */
    const acaoObrig: AcaoSalvar | null =
      statusOverride === 'ATIVO' ? 'ativar' : statusOverride === undefined ? 'rascunho' : null
    if (acaoObrig) {
      const itens = calcFaltantes(acaoObrig)
      if (itens.length > 0) {
        setTentativa(acaoObrig)
        setSaveError(null)
        setTab(itens[0].secao)
        return
      }
    }
    setTentativa(null)
    // Regra dos sócios: valida ao salvar rascunho (sem override) e ao ativar/reativar.
    const validaSocios = statusOverride === undefined || statusOverride === 'ATIVO'
    if (isPJ && validaSocios) {
      const socErr = validateSociosParticipacao(v.socios)
      if (socErr) {
        setTab('socios')
        setSaveError(socErr)
        return
      }
    }
    /* documento oculto (LGPD): a API não grava os dados pessoais de quem não pode vê-los */
    if (
      v.documento.trim() !== '' &&
      !estaOculto(v.documento) &&
      !isDocumentoValido(v.category, v.documento)
    ) {
      setSaveError('CPF/CNPJ inválido — confira o número digitado.')
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      const res = await apiFetch(`/api/partners/${partner.id}`, {
        method: 'PATCH',
        headers: cabecalhosDaTarefa(origem),
        body: JSON.stringify({
          categoria: v.category,
          documento: v.documento.trim(),
          razaoSocial: v.razaoSocial.trim(),
          nomeFantasia: v.nomeFantasia.trim(),
          ie: v.ie.trim(),
          im: v.im.trim(),
          rg: v.rg.trim(),
          orgaoExpedidor: v.orgaoExpedidor.trim(),
          dataNascimento: v.dataNascimento.trim() || undefined,
          dataAbertura: v.dataAbertura.trim() || undefined,
          naturezaJuridica: v.naturezaJuridica.trim() || undefined,
          paisOrigem: v.paisOrigem.trim() || undefined,
          status: statusOverride ?? situacao,
          contatos: v.contatos,
          enderecos: v.enderecos,
          bancos: v.bancos,
          socios: v.socios,
          cnaePrincipal: v.cnaePrincipal.trim() || undefined,
          cnaesSecundarios: v.cnaesSecundarios,
          user: getLogUser(),
          motivo: motivoTexto,
          ...(versaoRef.current ? { versao: versaoRef.current } : {}),
          /* personalizados no MESMO pedido: a API confere o conjunto antes de gravar */
          ...(screenDriven ? { valoresPersonalizados: screenValues } : {}),
        }),
      })
      if (!res.ok) {
        setSaveError(await motivoDoErro(res, 'Não foi possível salvar o parceiro'))
        return
      }
      const salvo = (await res.json().catch(() => null)) as { updatedAt?: string } | null
      if (salvo?.updatedAt) versaoRef.current = salvo.updatedAt
      if (screenDriven) setScreenDirty(false)
      if (statusOverride) setSituacao(statusOverride)
      cleanRef.current = JSON.stringify(v)
      setDirtyLocal(false)
      setJustSaved(true)
      onDirtyChange?.(false)
      void fetchAudit()
      onSaved()
    } catch {
      setSaveError('Erro ao salvar. Tente novamente.')
    } finally {
      setSaving(false)
    }
  }

  const handleAtivar = () => {
    void handleSave('ATIVO')
  }

  const confirmAction = () => {
    const newStatus =
      motivoAction === 'habilitar'
        ? 'EM_CADASTRAMENTO'
        : motivoAction === 'inativar'
          ? 'INATIVO'
          : motivoAction === 'reativar'
            ? 'ATIVO'
            : undefined
    const motivoTexto = motivo.trim()
    setShowMotivo(false)
    setMotivo('')
    setMotivoAction('')
    if (newStatus) void handleSave(newStatus, motivoTexto)
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* cabeçalho fixo: identidade + ações + abas (padrão do sistema) */}
      <div className="shrink-0 space-y-3">
        {/* cabeçalho de identidade */}
        <div className="rounded-xl border bg-card px-4 py-3 flex items-start justify-between gap-4 shadow-sm">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold truncate max-w-[460px]">
                {v.razaoSocial.trim() || 'Sem nome'}
              </h2>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
                  situacao === 'ATIVO' &&
                    'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
                  situacao === 'EM_CADASTRAMENTO' &&
                    'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
                  situacao === 'INATIVO' &&
                    'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    situacao === 'ATIVO' && 'bg-green-500',
                    situacao === 'EM_CADASTRAMENTO' && 'bg-blue-500 animate-pulse',
                    situacao === 'INATIVO' && 'bg-gray-400',
                  )}
                />
                {STATUS_LABEL[situacao] ?? situacao}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
              <span>
                {docLabel}:{' '}
                <span className="font-medium text-foreground/80">{v.documento || '—'}</span>
              </span>
              <span className="text-muted-foreground/40">·</span>
              <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground/70">
                {catLabel}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {ehAdmin && (
              <button
                type="button"
                onClick={() => setShowTitular(true)}
                className="inline-flex items-center h-7 rounded-md border px-3 text-xs font-medium hover:bg-muted transition-colors"
              >
                Dados do titular
              </button>
            )}
            {!origem && arquivamento.botao}
            {!readOnly && !showMotivo && (
              <SaveStatus dirty={dirty} saving={saving} justSaved={justSaved} className="mr-1" />
            )}
            {readOnly && (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                <Eye className="h-3 w-3" />
                Somente consulta
              </span>
            )}
            {!readOnly && situacao === 'EM_CADASTRAMENTO' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void handleSave()
                  }}
                  disabled={saving}
                  className="inline-flex items-center h-7 rounded-md border px-3 text-xs font-medium hover:bg-muted disabled:opacity-40 transition-colors"
                >
                  {saving ? 'Salvando...' : 'Salvar rascunho'}
                </button>
                <button
                  type="button"
                  onClick={handleAtivar}
                  disabled={saving}
                  className="inline-flex items-center h-7 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40 transition-colors"
                >
                  {saving ? 'Salvando...' : 'Ativar'}
                </button>
              </>
            )}
            {!readOnly && situacao === 'ATIVO' && !showMotivo && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMotivoAction('habilitar')
                    setShowMotivo(true)
                  }}
                  className="inline-flex items-center h-7 rounded-md border px-3 text-xs font-medium hover:bg-muted transition-colors"
                >
                  Abrir para revisão
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMotivoAction('inativar')
                    setShowMotivo(true)
                  }}
                  className="inline-flex items-center h-7 rounded-md border border-red-200 text-red-600 px-3 text-xs font-medium hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                >
                  Inativar
                </button>
              </>
            )}
            {!readOnly && situacao === 'INATIVO' && !showMotivo && (
              <button
                type="button"
                onClick={() => {
                  setMotivoAction('reativar')
                  setShowMotivo(true)
                }}
                className="inline-flex items-center h-7 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Ativar
              </button>
            )}
          </div>
        </div>

        {/* prompt de motivo */}
        {showMotivo && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 p-3 space-y-2">
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
              {motivoAction === 'habilitar' && 'Motivo da abertura para alteração'}
              {motivoAction === 'inativar' && 'Motivo da inativação'}
              {motivoAction === 'reativar' && 'Motivo da reativação'}
            </p>
            <textarea
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={2}
              placeholder="Descreva o motivo..."
              autoFocus
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowMotivo(false)
                  setMotivo('')
                }}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmAction}
                disabled={!motivo.trim() || saving}
                className="inline-flex items-center h-7 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Confirmar
              </button>
            </div>
          </div>
        )}

        {tentativa && (
          <AvisoCamposFaltantes
            itens={faltantes}
            acao={tentativa}
            rotuloSecao={rotuloSecao}
            onIrParaSecao={setTab}
          />
        )}
        {arquivamento.faixa}
        {saveError && (
          <p role="alert" className="text-xs text-destructive">
            {saveError}
          </p>
        )}

        {showTitular && (
          <DadosDoTitular
            partnerId={partner.id}
            nome={v.razaoSocial.trim() || 'Parceiro'}
            onClose={() => setShowTitular(false)}
            onAnonimizado={() => {
              setShowTitular(false)
              void fetchAudit()
              onSaved()
            }}
          />
        )}

        {partner.dadosPessoaisOcultos && (
          <div
            role="status"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
          >
            Os dados pessoais deste parceiro estão ocultos para você (documento de pessoa física,
            RG, nascimento, contatos, endereços, dados bancários e sócios). O que você mudar nesses
            campos não é gravado. Para ver ou alterar, peça a permissão ao administrador.
          </div>
        )}

        {/* categoria — editável apenas em rascunho */}
        {!locked && <CategoryTabs value={category} onChange={partnerForm.setCategory} />}

        {/* sub-abas por seção */}
        <div className="flex items-center gap-1 flex-wrap border-b pb-2">
          {sectionTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                tab === t.id
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted',
              )}
            >
              <t.icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {/* fim do cabeçalho fixo */}

      <form
        ref={formRef}
        className="flex-1 min-h-0 overflow-y-auto space-y-2 pt-3"
        onSubmit={(e) => e.preventDefault()}
      >
        {/* R2 — seções dirigidas pela tela padrão; fallback ao nativo quando não há tela padrão. */}
        {screenDriven ? (
          // Histórico é seção-bloco (auditoria): renderizado pela seção dedicada abaixo, não pelo corpo genérico
          screenSections
            .filter((s) => s.nativeKey !== 'historico')
            .map((s) => (
              <DSection key={s.id} active={tab === s.key}>
                <PartnerSectionBody
                  section={s}
                  form={partnerForm}
                  ro={locked}
                  screenValues={screenValues}
                  onScreenChange={onScreenChange}
                />
              </DSection>
            ))
        ) : (
          <>
            {/* Identificação */}
            <DSection active={tab === 'identificacao'}>
              <IdentificacaoFields
                form={partnerForm}
                ro={locked}
                isVisible={isVisibleInForm}
                customFields={vfs('identificacao')}
              />
            </DSection>

            {/* Contato */}
            <DSection active={tab === 'contato'}>
              <ContatoFields
                form={partnerForm}
                ro={locked}
                isVisible={isVisibleInForm}
                customFields={vfs('contato')}
              />
            </DSection>

            {/* Endereço */}
            <DSection active={tab === 'endereco'}>
              <EnderecoFields
                form={partnerForm}
                ro={locked}
                isVisible={isVisibleInForm}
                customFields={vfs('endereco')}
              />
            </DSection>

            {/* Dados Bancários */}
            <DSection active={tab === 'bancario'}>
              <BancarioFields
                form={partnerForm}
                ro={locked}
                isVisible={isVisibleInForm}
                customFields={vfs('bancario')}
              />
            </DSection>

            {/* Quadro de Sócios */}
            {isPJ && (
              <DSection active={tab === 'socios'}>
                <SociosFields form={partnerForm} ro={locked} isVisible={isVisibleInForm} />
              </DSection>
            )}

            {/* CNAE — classificação nacional: só PJ brasileira */}
            {isPJBR && (
              <DSection active={tab === 'cnae'}>
                <CnaeFields form={partnerForm} ro={locked} />
              </DSection>
            )}
          </>
        )}

        {/* Responsáveis — pessoas por papel (relacional; seção fixa) */}
        <DSection active={tab === 'responsaveis'}>
          <ResponsaveisSection entityType="PARCEIRO" entityId={partner.id} readOnly={locked} />
        </DSection>

        {/* Histórico — controle de alterações (auditoria) */}
        <DSection active={tab === 'historico'}>
          {falhaAudit ? (
            <LoadErrorInline
              onRetry={() => {
                void fetchAudit()
              }}
              texto="Não foi possível carregar o histórico."
            />
          ) : auditRows.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-3">
              Nenhuma alteração registrada.
            </p>
          ) : (
            <>
              {/* toolbar de filtros */}
              <div className="flex items-center gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowHistFilters((v) => !v)
                    if (!histFilters.length) addHistFilter()
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-xs font-medium transition-colors',
                    showHistFilters || activeHistFilters.length > 0
                      ? 'border-primary bg-primary/5 text-primary'
                      : 'hover:bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Filtros
                  {activeHistFilters.length > 0 && (
                    <span className="inline-flex items-center justify-center h-3.5 w-3.5 rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
                      {activeHistFilters.length}
                    </span>
                  )}
                </button>
                {activeHistFilters.length > 0 && (
                  <button
                    type="button"
                    onClick={clearHistFilters}
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Limpar
                  </button>
                )}
                <p className="ml-auto text-[11px] text-muted-foreground tabular-nums">
                  {filteredAuditRows.length} de {auditRows.length}
                </p>
              </div>

              {/* painel de filtros */}
              {showHistFilters && (
                <div className="rounded-lg border bg-muted/20 p-3 space-y-2.5 mb-3">
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-muted-foreground font-medium">
                      Combinar condições com:
                    </span>
                    <div className="flex rounded-md border overflow-hidden">
                      {(['AND', 'OR'] as const).map((l) => (
                        <button
                          key={l}
                          type="button"
                          onClick={() => setHistLogic(l)}
                          className={cn(
                            'px-3 py-1 text-xs font-semibold transition-colors',
                            histLogic === l
                              ? 'bg-primary text-primary-foreground'
                              : 'hover:bg-muted text-muted-foreground',
                          )}
                        >
                          {l === 'AND' ? 'E' : 'OU'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {histFilters.map((f, idx) => (
                      <div key={f.id} className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground w-6 text-right shrink-0">
                          {idx === 0 ? 'Se' : histLogic === 'AND' ? 'E' : 'OU'}
                        </span>
                        <select
                          value={f.col}
                          onChange={(e) => updateHistFilter(f.id, 'col', e.target.value)}
                          className={cn(histSelCls, 'w-36')}
                        >
                          {HIST_COLUMNS.map((c) => (
                            <option key={c.key} value={c.key}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={f.op}
                          onChange={(e) => updateHistFilter(f.id, 'op', e.target.value)}
                          className={cn(histSelCls, 'w-40')}
                        >
                          {OPERATORS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        <input
                          value={f.value}
                          onChange={(e) => updateHistFilter(f.id, 'value', e.target.value)}
                          placeholder="Valor..."
                          className="h-7 flex-1 rounded-md border border-input bg-background px-2.5 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        />
                        <button
                          aria-label="Remover filtro"
                          type="button"
                          onClick={() => removeHistFilter(f.id)}
                          className="text-muted-foreground hover:text-destructive transition-colors"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={addHistFilter}
                    className="inline-flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 font-medium transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar condição
                  </button>
                </div>
              )}

              {/* tabela — rola por dentro nos dois sentidos, com o cabeçalho fixo no topo dela */}
              <div className="rounded-lg border overflow-auto rolagem-visivel max-h-[calc(100vh-17rem)]">
                <table className={cn('w-full', DENS_TABELA)}>
                  <thead className="sticky top-0 z-10">
                    <tr className="border-b bg-[hsl(240_5%_97%)] dark:bg-[hsl(240_21%_15%)]">
                      <th
                        className={cn(
                          'text-left font-medium text-muted-foreground whitespace-nowrap',
                          DENS_CAB,
                        )}
                      >
                        Evento
                      </th>
                      <th
                        className={cn(
                          'text-left font-medium text-muted-foreground whitespace-nowrap',
                          DENS_CAB,
                        )}
                      >
                        Data / Hora
                      </th>
                      <th
                        className={cn(
                          'text-left font-medium text-muted-foreground whitespace-nowrap',
                          DENS_CAB,
                        )}
                      >
                        Usuário
                      </th>
                      <th
                        className={cn(
                          'text-left font-medium text-muted-foreground whitespace-nowrap',
                          DENS_CAB,
                        )}
                      >
                        Campo Alterado
                      </th>
                      <th className={cn('text-left font-medium text-muted-foreground', DENS_CAB)}>
                        Valor Anterior
                      </th>
                      <th className={cn('text-left font-medium text-muted-foreground', DENS_CAB)}>
                        Novo Valor
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAuditRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-6 text-center text-xs text-muted-foreground"
                        >
                          Nenhum registro com os filtros aplicados.
                        </td>
                      </tr>
                    ) : (
                      filteredAuditRows.map((r) => (
                        <tr
                          key={r.key}
                          className="border-b last:border-0 hover:bg-muted/20 transition-colors align-top"
                        >
                          <td className={cn(DENS_CEL, 'whitespace-nowrap')}>
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className={cn(
                                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
                                  DOT_CLS[r.color],
                                )}
                              >
                                <r.Icon className="h-3 w-3" />
                              </span>
                              <span className="font-medium">{r.eventLabel}</span>
                            </span>
                          </td>
                          <td
                            className={cn(
                              DENS_CEL,
                              'text-muted-foreground tabular-nums whitespace-nowrap',
                            )}
                          >
                            {fmtAuditTs(r.ts)}
                          </td>
                          <td className={cn(DENS_CEL, 'text-muted-foreground whitespace-nowrap')}>
                            {r.user}
                          </td>
                          <td className={cn(DENS_CEL, 'font-medium whitespace-nowrap')}>
                            {r.label}
                          </td>
                          <td className={cn(DENS_CEL, 'text-muted-foreground line-through')}>
                            {r.before}
                          </td>
                          <td className={DENS_CEL}>
                            {r.after}
                            {r.motivo && (
                              <span className="block text-[11px] text-muted-foreground italic mt-0.5">
                                motivo: {r.motivo}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </DSection>
      </form>
      {arquivamento.dialogos}
    </div>
  )
}
