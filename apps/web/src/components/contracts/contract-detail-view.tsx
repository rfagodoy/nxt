'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import {
  FileText,
  Users,
  Calendar,
  Banknote,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  Paperclip,
  FilePlus2,
  Clock,
  Eye,
  ChevronDown,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { apiFetch, motivoDoErro, cabecalhosDaTarefa, type OrigemDaTarefa } from '@/lib/http'
import {
  faltantesContrato,
  nativosFaltantes,
  personalizadosFaltantes,
  camposDaSecao,
  rotuloDeSecao,
  SECOES_CONTRATO,
  type AcaoSalvar,
  type CampoFaltante,
} from '@/lib/campos-obrigatorios'
import { AvisoCamposFaltantes } from '@/components/forms/aviso-campos-faltantes'
import { CamposComErroContexto } from '@/components/forms/campo'
import { camposComErro, focarDepoisDeAbrir } from '@/lib/foco-no-erro'
import { CONTRACTS_CHANGED_EVENT } from '@/lib/contract-events'
import { useScreens, getScreenValues } from '@/hooks/use-screens'
import { pickDefaultScreen, resolveContractSections } from '@/lib/screen-contract-layout'
import { renovacaoLiberada } from '@nxt/screens-core'
import { IniciarDoContrato } from '@/components/processes/iniciar-do-contrato'
import { reconcileNative } from '@/lib/screen-native-structure'
import type { Screen } from '@/lib/screen-types'
import {
  ContractSectionNative,
  ContractCustomFields,
} from '@/components/contracts/contract-screen-body'
import {
  useContractForm,
  IdentificacaoFields,
  VigenciaFields,
  ValoresFields,
  ReajustesFields,
  PartesFields,
  DocumentosFields,
  LancamentosFields,
  AditivosFields,
} from '@/components/contracts/contract-fields'
import {
  newCParte,
  emptyContractForm,
  contractFromApi,
  contractToPayload,
  effectiveSituacao,
  normalizeSituacao,
  temPagamentos,
  temRecebimentos,
  terminoVigente,
  validateContract,
  validateLancamentos,
  TIPOS_KEY,
  INIT_TIPOS,
  type CAditivo,
} from '@/lib/contract-options'
import { useLookupTable } from '@/hooks/use-lookup-table'
import { PAPEIS_KEY, INIT_PAPEIS, validatePartes } from '@/lib/contract-roles'
import { EntitySearchModal, type EntityRef } from '@/components/contracts/entity-search-modal'
import { NewPartnerPanel } from '@/components/contracts/new-partner-panel'
import { ContractHistory } from '@/components/contracts/contract-history'
import { getLogUser } from '@/hooks/use-partner-logs'
import { SaveStatus } from '@/components/save-status'
import {
  useArquivamento,
  estadoDeArquivo,
  type EstadoDeArquivo,
} from '@/components/forms/arquivamento'
import { FloatingMenu } from '@/components/ui/floating-menu'
import { resumoDoContrato } from '@/lib/resumo-do-contrato'
import { todayISO } from '@nxt/contracts-core'

/* ─── linha da listagem (espelha o toRow() do backend) — compartilhada com a página ─── */
export interface Row {
  id: string
  numero: string
  titulo: string
  tipo: string
  parte_principal: string
  inicio: string
  termino: string | null
  valor_total: number
  situacao: string
  documento: string
  papel: string
  data_assinatura: string
  moeda: string
  valor_parcela: number
  condicao_pagamento: string
  objeto?: string[]
  contratante_nome?: string
  contratante_doc?: string
  contratada_nome?: string
  contratada_doc?: string
}

export const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const fmtDate = (d: string | null) =>
  d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR') : '—'

/* Rótulos e cores das situações moram em lib/contract-situacao (puro, testável sem
   React). Importados aqui para uso próprio e reexportados porque várias telas já os
   pegam deste módulo. */
import { SIT_CLS, SIT_LABEL, SIT_DOT_CLS } from '@/lib/contract-situacao'
export { SIT_CLS, SIT_LABEL, SIT_DOT_CLS }

/* painel de aba: só renderiza quando a aba está ativa */
export function DSection({ active, children }: { active: boolean; children: React.ReactNode }) {
  if (!active) return null
  return (
    <div className="rounded-xl border bg-card p-[var(--secao-pad)] space-y-[var(--form-gap)] shadow-sm">
      {children}
    </div>
  )
}

/** Estado da gravação automática de uma tela dentro da tarefa. */
export interface EstadoDaGravacao {
  salvando: boolean
  salvoEm: Date | null
  erro: string | null
  pendente: boolean
}

/**
 * O contrato DENTRO de uma tarefa de workflow (PO, 22/11/2026): as telas aparecem uma
 * embaixo da outra, sem cabeçalho próprio, sem abas e sem Salvar/Ativar/Fechar. Grava
 * sozinho enquanto a pessoa preenche, e cada tela grava SÓ o que mudou nela — por cima do
 * contrato relido na hora, para não desfazer o que outra tela da mesma tarefa gravou.
 */
export interface ContratoNaTarefa {
  onEstado?: (e: EstadoDaGravacao) => void
  /** obrigatórios desta tela ainda em branco (a mesma regra do Concluir) */
  onFaltantes?: (campos: CampoFaltante[]) => void
  /** registra a função que grava o que estiver pendente — o Concluir chama antes de concluir.
   *  Devolve a função que desfaz o registro. */
  registrarGravacao?: (gravar: () => Promise<boolean>) => () => void
  /** muda quando o Concluir esbarra em obrigatório: abre as seções com pendência */
  revelar?: number
}

/* ══════════════════════════════════════════════════════════════ */
export function ContractDetailView({
  row,
  onSaved,
  onDirtyChange,
  screen,
  readOnly: readOnlyProp,
  lockedFields,
  origem,
  naTarefa,
}: {
  row: Row
  onClose: () => void
  onSaved?: () => void
  onDirtyChange?: (dirty: boolean) => void
  screen?: Screen
  readOnly?: boolean
  /** campos travados pela ATIVIDADE do workflow (só apertam) */ lockedFields?: string[]
  /** gravação de dentro de uma tarefa (a API aplica a tela da etapa) */ origem?: OrigemDaTarefa
  naTarefa?: ContratoNaTarefa
}) {
  const form = useContractForm({
    ...emptyContractForm(),
    numero: row.numero,
    titulo: row.titulo,
    tipo: row.tipo,
    situacao: normalizeSituacao(row.situacao),
    valorTotal: String(row.valor_total ?? ''),
    objeto: row.objeto ?? [],
  })
  const v = form.values
  const [empresas, setEmpresas] = useState<{ id: string; nome: string; documento: string }[]>([])
  const [searchModal, setSearchModal] = useState<{
    parteId: string
    origem: string
    excludeIds: string[]
  } | null>(null)
  /* cadastro de parceiro SOBRE o contrato: `parteId` = parte que espera a entidade;
     `cessao` = cessão de aditivo que a espera (a mesma tela serve aos dois). */
  const [newPartner, setNewPartner] = useState<{
    parteId?: string
    cessao?: { aditivoId: string; cessaoId: string }
  } | null>(null)
  const [cessaoSearch, setCessaoSearch] = useState<{
    aditivoId: string
    cessaoId: string
    origem: string
  } | null>(null)

  /** Liga o parceiro recém-criado a quem pediu o cadastro: a cessão do aditivo, a
   *  parte que abriu a busca, ou a primeira parte ainda sem entidade (rodapé da seção). */
  const attachPartner = (e: EntityRef) => {
    if (newPartner?.cessao) {
      form.patchCessao(newPartner.cessao.aditivoId, newPartner.cessao.cessaoId, {
        ref_tipo: e.ref_tipo,
        ref_id: e.ref_id,
        nome: e.nome,
        documento: e.documento,
      })
    } else {
      const alvo = newPartner?.parteId || form.values.partes.find((p) => !p.ref_id)?.id
      if (alvo) form.setParteEntity(alvo, e)
      else form.set('partes', [...form.values.partes, { ...newCParte(''), ...e }])
    }
    setNewPartner(null)
  }

  /* Falha ao carregar as empresas do grupo NÃO pode virar lista vazia em silêncio: a
     busca de parte mostraria só parceiros, como se o grupo não tivesse empresas (Q-03). */
  const [falhaEmpresas, setFalhaEmpresas] = useState(false)
  const carregarEmpresas = useCallback(async () => {
    setFalhaEmpresas(false)
    try {
      const res = await apiFetch(`/api/group-companies`)
      if (!res.ok) {
        setFalhaEmpresas(true)
        return
      }
      const data = (await res.json()) as {
        rows: {
          id: string
          razaoSocial: string
          nomeFantasia?: string | null
          cnpj?: string | null
        }[]
      }
      setEmpresas(
        (data.rows ?? []).map((c) => ({
          id: c.id,
          nome: c.nomeFantasia || c.razaoSocial,
          documento: c.cnpj ?? '',
        })),
      )
    } catch {
      setFalhaEmpresas(true)
    }
  }, [])
  useEffect(() => {
    void carregarEmpresas()
  }, [carregarEmpresas])

  /* Seção que a última ação pediu para mostrar ("Ir para", aviso de campo faltando):
     é aberta e rolada até a vista. Não há mais aba ativa — as seções ficam empilhadas. */
  const [foco, setFoco] = useState<{ chave: string; vez: number } | null>(null)
  const [showMotivo, setShowMotivo] = useState(false)
  const [motivoAction, setMotivoAction] = useState('')
  const [motivo, setMotivo] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  /* versão lida (updatedAt): vai no PATCH; outra gravação no meio = 409 (B-16) */
  const versaoRef = useRef<string | null>(null)
  const [arquivo, setArquivo] = useState<EstadoDeArquivo>({ arquivadoEm: null, arquivadoPor: null }) // L-04
  const [staleAviso, setStaleAviso] = useState(false) // motor alterou o contrato e há edição não salva
  const [dirty, setDirtyLocal] = useState(false) // há edição não salva (para o selo de estado)
  const [justSaved, setJustSaved] = useState(false) // "Salvo" verde por instantes após salvar
  const [auditVersion, setAuditVersion] = useState(0) // muda a cada save → recarrega a aba Histórico
  const cleanRef = useRef('') // snapshot "limpo" para detectar edição não salva

  /* R3 — a tela padrão (isDefault/ACTIVE) dirige as abas/seções e captura campos
     personalizados persistidos (via /api/screen-values). Sem tela → abas nativas (fallback). */
  const { screens } = useScreens('CONTRATO')
  const defaultScreen = useMemo(
    () => (screen ? reconcileNative(screen) : pickDefaultScreen(screens)),
    [screen, screens],
  )
  const screenDriven = !!defaultScreen
  /* Consulta pode vir da ETAPA (entityMode=VIEW) ou da própria TELA (somente consulta).
     As duas produzem o mesmo efeito: campos travados e nenhuma ação que grave. */
  const readOnly = readOnlyProp || !!defaultScreen?.readOnly || !!arquivo.arquivadoEm // arquivado não se altera: restaura-se antes (L-04)
  /* Campos travados por ESTA atividade do workflow (camada 2). Só apertam: o que a Tela
     já travou segue travado, e um id daqui nunca destrava nada. */
  const stepLocked = useMemo(() => new Set(lockedFields ?? []), [lockedFields])
  const screenSections = useMemo(
    () =>
      defaultScreen
        ? resolveContractSections(defaultScreen, v.natureza, 'detail', {
            stepLocked,
            screenReadOnly: readOnlyProp || undefined,
          })
        : [],
    [defaultScreen, v.natureza, stepLocked, readOnlyProp],
  )
  const [screenValues, setScreenValues] = useState<Record<string, string>>({})
  const [screenClean, setScreenClean] = useState('{}')
  const screenDirty = JSON.stringify(screenValues) !== screenClean
  const onScreenChange = (fieldId: string, value: string) =>
    setScreenValues((p) => ({ ...p, [fieldId]: value }))
  /* carrega os valores personalizados ligados a este contrato */
  useEffect(() => {
    void (async () => {
      const vals = await getScreenValues('CONTRACT', row.id)
      const map: Record<string, string> = {}
      vals.forEach((x) => {
        map[x.fieldId] = x.value
      })
      setScreenValues(map)
      setScreenClean(JSON.stringify(map))
    })()
  }, [row.id])

  /* carrega o registro completo (a Row da listagem é só um resumo) */
  const recarregar = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/contracts/${row.id}`)
      if (!res.ok) return
      const c = (await res.json()) as Record<string, unknown>
      setArquivo(estadoDeArquivo(c))
      versaoRef.current = (c.updatedAt as string | undefined) ?? null
      const full = contractFromApi(c)
      form.setValues(full)
      cleanRef.current = JSON.stringify(full)
      setStaleAviso(false)
    } catch {
      /* mantém o fallback vindo da Row */
    }
  }, [row.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void recarregar()
  }, [recarregar])
  const arquivamento = useArquivamento('contracts', row.id, arquivo, () => {
    void recarregar()
    onSaved?.()
  })

  /* o motor de datas roda no servidor e pode renovar/encerrar este contrato.
     Sem edição pendente, recarrega em silêncio; com edição, avisa — nunca descarta. */
  useEffect(() => {
    const handler = () => {
      const sujo = cleanRef.current !== '' && JSON.stringify(form.values) !== cleanRef.current
      if (sujo) setStaleAviso(true)
      else void recarregar()
    }
    window.addEventListener(CONTRACTS_CHANGED_EVENT, handler)
    return () => window.removeEventListener(CONTRACTS_CHANGED_EVENT, handler)
  }) // sem deps: o handler precisa enxergar o form.values do render atual

  /* reporta "não salvo" comparando o estado atual com o snapshot limpo — para a aba (workspace)
     e para o selo de estado no cabeçalho */
  useEffect(() => {
    const d = (cleanRef.current !== '' && JSON.stringify(v) !== cleanRef.current) || screenDirty
    setDirtyLocal(d)
    onDirtyChange?.(d)
  }, [v, onDirtyChange, screenDirty])
  useEffect(() => {
    if (!justSaved) return
    const t = setTimeout(() => setJustSaved(false), 2000)
    return () => clearTimeout(t)
  }, [justSaved])

  /* estado persistido (EM_CADASTRO | VIGENTE | ENCERRADO | RESCINDIDO) e situação exibida (resolve VENCIDO) */
  const stored = normalizeSituacao(v.situacao)
  /* situação considera o término VIGENTE (com aditivos): prorrogou → não fica "Vencido" */
  const sit = effectiveSituacao(v.situacao, v.prazoIndeterminado ? '' : terminoVigente(v))
  /* `readOnly` é a CONSULTA (atividade de workflow com entityMode=VIEW): trava os campos
     como o contrato travado já faz, e além disso esconde toda ação que grava — inclusive
     as que o travado permite (Salvar, Ativar, Encerrar…). Consultar não é editar pouco. */
  const locked = readOnly || stored !== 'EM_CADASTRO'

  /* o contrato guarda o ID do tipo (resolução ao vivo); exibir o RÓTULO, não o id */
  const tipos = useLookupTable(TIPOS_KEY, INIT_TIPOS)
  const tipoLabel = tipos.entries.find((t) => t.id === v.tipo)?.label ?? v.tipo
  const papeis = useLookupTable(PAPEIS_KEY, INIT_PAPEIS)
  const resumo = useMemo(() => resumoDoContrato(v, papeis.entries, todayISO()), [v, papeis.entries])
  const [maisAberto, setMaisAberto] = useState(false)
  const maisRef = useRef<HTMLButtonElement>(null)

  /* Contagem por aba. São dez abas — bem acima do que a memória de trabalho segura —
     e sem o número a única forma de saber se este contrato TEM aditivo é abrir a aba
     de aditivos. O contador responde antes de abrir; a aba vazia continua acessível,
     só deixa de competir pela atenção. */
  const contagem: Record<string, number> = {
    partes: v.partes?.length ?? 0,
    pagamentos: v.pagamentos?.length ?? 0,
    recebimentos: v.recebimentos?.length ?? 0,
    reajuste: v.reajustes?.length ?? 0,
    aditivos: v.aditivos?.length ?? 0,
    documentos: v.documentos?.length ?? 0,
  }

  const sectionTabs = [
    { id: 'dados_gerais', label: 'Dados Gerais', icon: FileText },
    { id: 'partes', label: 'Partes envolvidas', icon: Users },
    { id: 'vigencia', label: 'Vigência', icon: Calendar },
    { id: 'valor', label: 'Valor e Pagamento', icon: Banknote },
    ...(temPagamentos(v.natureza)
      ? [{ id: 'pagamentos', label: 'Pagamentos', icon: TrendingDown }]
      : []),
    ...(temRecebimentos(v.natureza)
      ? [{ id: 'recebimentos', label: 'Recebimentos', icon: TrendingUp }]
      : []),
    { id: 'reajuste', label: 'Reajuste', icon: RefreshCw },
    { id: 'aditivos', label: 'Aditivos', icon: FilePlus2 },
    { id: 'documentos', label: 'Documentos', icon: Paperclip },
    { id: 'historico', label: 'Histórico', icon: Clock },
  ]
  /* abas: a tela padrão manda (ordem/rótulos/quais aparecem); sem tela → abas nativas.
     "Responsáveis" (pessoas por papel) é aba fixa, fora da tela customizável. */
  const tabs = screenDriven
    ? screenSections.map((s) => ({ id: s.key, label: s.label, icon: s.icon }))
    : sectionTabs

  /* Campos obrigatórios: a MESMA regra do cadastro novo. Antes, o Ativar daqui só conferia
     os campos personalizados — faltando Tipo ou Início, o aviso não dizia nada útil. A lista
     é recalculada a cada render: conforme a pessoa preenche, o aviso encolhe e some. */
  const [tentativa, setTentativa] = useState<AcaoSalvar | null>(null)
  const calcFaltantes = (acao: AcaoSalvar) =>
    faltantesContrato(v, {
      acao,
      secoes: screenDriven ? screenSections : null,
      valores: screenValues,
    })
  const faltantes = tentativa ? calcFaltantes(tentativa) : []
  const rotuloSecao = rotuloDeSecao(SECOES_CONTRATO, screenDriven ? screenSections : null)

  const handleSave = async (
    statusOverride?: string,
    motivoTexto?: string,
    aditivosOverride?: CAditivo[],
  ): Promise<boolean> => {
    /* A obrigatoriedade da data de assinatura é validada na ATIVAÇÃO de cada aditivo
       (validarAtivacao em AditivosFields). Não bloqueamos o save/transição do contrato:
       um rascunho pode ficar incompleto, e um aditivo ATIVO sem data só existe por legado. */
    const isAditivoOp = aditivosOverride !== undefined
    const isPlainSave = statusOverride === undefined
    const isActivation = statusOverride === 'VIGENTE'
    /* obrigatórios só ao ativar ou salvar um contrato destravado — transições (revisão,
       encerrar) e operações de aditivo não podem ficar presas num campo do cadastro */
    const acaoObrig: AcaoSalvar | null = isAditivoOp
      ? null
      : isActivation
        ? 'ativar'
        : isPlainSave && !locked
          ? 'rascunho'
          : null
    if (acaoObrig) {
      const itens = calcFaltantes(acaoObrig)
      if (itens.length > 0) {
        setTentativa(acaoObrig)
        setSaveError(null)
        setTab(itens[0].secao)
        focarDepoisDeAbrir(() => formRef.current) // F-02: o foco vai ao 1º campo que falta
        return false
      }
    }
    setTentativa(null)
    /* Lançamentos exigem Data/Valor/Forma sempre que persistem — inclusive no save do
       contrato travado, que é justamente quando se registram pagamentos/recebimentos. */
    if (!isAditivoOp && (isPlainSave || isActivation)) {
      const lErr = validateLancamentos(v)
      if (lErr) {
        setSaveError(lErr.msg)
        setTab(lErr.field)
        return false
      }
    }
    /* Validações de negócio (vigência, reajustes, partes) só ao ativar ou salvar um
       contrato destravado — NÃO em transições (revisão/encerrar) nem em operações de
       aditivo, para não travar a reabertura/correção. */
    if (!isAditivoOp && (isActivation || (isPlainSave && !locked))) {
      const pErr = validatePartes(v.partes, papeis.active)
      if (pErr) {
        setSaveError(pErr)
        setTab('partes')
        return false
      }
      const bizErr = validateContract(v)
      if (bizErr) {
        setSaveError(bizErr)
        return false
      }
    }
    setSaving(true)
    setSaveError(null)
    const nextSit = statusOverride ?? v.situacao
    const vals = {
      ...v,
      situacao: nextSit,
      ...(aditivosOverride ? { aditivos: aditivosOverride } : {}),
    }
    const customEnviado = screenValues
    try {
      /* Na tarefa, outra tela pode ter gravado o mesmo contrato há pouco: esta envia SÓ o que
         mudou nela, por cima do contrato relido agora (a API confere cada tela pelo que muda). */
      let corpoVals: typeof vals = vals
      let corpoCustom: Record<string, string> | undefined = screenDriven ? screenValues : undefined
      if (naTarefa) {
        const limpo = JSON.parse(cleanRef.current || '{}') as Record<string, unknown>
        const meu = vals as unknown as Record<string, unknown>
        const mudou = Object.fromEntries(
          Object.keys(meu)
            .filter((k) => JSON.stringify(meu[k]) !== JSON.stringify(limpo[k]))
            .map((k) => [k, meu[k]]),
        )
        const atual = await apiFetch(`/api/contracts/${row.id}`)
        if (atual.ok) {
          const relido = (await atual.json()) as Record<string, unknown>
          versaoRef.current = (relido.updatedAt as string | undefined) ?? versaoRef.current
          corpoVals = { ...contractFromApi(relido), ...mudou } as typeof vals
        }
        const customLimpo = JSON.parse(screenClean) as Record<string, string>
        corpoCustom = Object.fromEntries(
          Object.entries(screenValues).filter(([k, x]) => customLimpo[k] !== x),
        )
      }
      const res = await apiFetch(`/api/contracts/${row.id}`, {
        method: 'PATCH',
        headers: cabecalhosDaTarefa(origem),
        /* personalizados vão NO MESMO pedido: a API confere travas e obrigatórios do conjunto
           antes de gravar qualquer coisa — nunca mais "o contrato salvou, os campos não" */
        body: JSON.stringify(
          contractToPayload(corpoVals, {
            user: getLogUser(),
            motivo: motivoTexto,
            ...(corpoCustom ? { valoresPersonalizados: corpoCustom } : {}),
            ...(versaoRef.current ? { versao: versaoRef.current } : {}),
          }),
        ),
      })
      if (res.ok) {
        const salvo = (await res.json().catch(() => null)) as { updatedAt?: string } | null
        if (salvo?.updatedAt) versaoRef.current = salvo.updatedAt
        if (screenDriven) setScreenClean(JSON.stringify(customEnviado))
        if (statusOverride) form.set('situacao', statusOverride)
        cleanRef.current = JSON.stringify(vals)
        setDirtyLocal(false)
        setJustSaved(true)
        setSalvoEm(new Date())
        setAuditVersion((x) => x + 1)
        onDirtyChange?.(false)
        onSaved?.()
        return true
      }
      /* 409 de edição simultânea: a frase diz quem alterou; a faixa oferece recarregar */
      if (res.status === 409) setStaleAviso(true)
      setSaveError(await motivoDoErro(res, 'Não foi possível salvar o contrato'))
      return false
    } catch {
      setSaveError('Não foi possível conectar ao servidor.')
      return false
    } finally {
      setSaving(false)
    }
  }

  /* ── Na tarefa: grava sozinho, conta o que falta e abre a seção pendente ── */
  const [salvoEm, setSalvoEm] = useState<Date | null>(null)
  useEffect(() => {
    if (!naTarefa || readOnly || !dirty || saving || cleanRef.current === '') return
    const t = setTimeout(() => {
      void handleSave()
    }, 1200)
    return () => clearTimeout(t)
  }, [naTarefa, readOnly, dirty, saving, v, screenValues]) // eslint-disable-line react-hooks/exhaustive-deps
  const onEstado = naTarefa?.onEstado
  useEffect(() => {
    onEstado?.({ salvando: saving, salvoEm, erro: saveError, pendente: dirty })
  }, [onEstado, saving, salvoEm, saveError, dirty])
  const gravarAgora = useRef<() => Promise<boolean>>(async () => true)
  gravarAgora.current = async () => (!readOnly && dirty ? handleSave() : !saveError)
  const registrarGravacao = naTarefa?.registrarGravacao
  useEffect(() => registrarGravacao?.(() => gravarAgora.current()), [registrarGravacao])
  const faltantesDaTela: CampoFaltante[] =
    naTarefa && !readOnly && screenDriven
      ? [
          ...nativosFaltantes(screenSections, v),
          ...personalizadosFaltantes(screenSections, screenValues),
        ]
      : []
  const chaveFaltantes = JSON.stringify(faltantesDaTela)
  const onFaltantes = naTarefa?.onFaltantes
  useEffect(() => {
    onFaltantes?.(JSON.parse(chaveFaltantes) as CampoFaltante[])
  }, [onFaltantes, chaveFaltantes])
  const [secoesAbertas, setSecoesAbertas] = useState<Set<string> | null>(null)
  useEffect(() => {
    if (secoesAbertas) return
    if (screenDriven) {
      if (!screenSections.length) return
      const iniciais = screenSections.filter((s) => s.defaultOpen).map((s) => s.key)
      setSecoesAbertas(new Set(iniciais.length ? iniciais : [screenSections[0].key]))
    } else setSecoesAbertas(new Set(['dados_gerais']))
  }, [secoesAbertas, screenSections, screenDriven])
  /** Abre a seção e a traz para a vista (o efeito abaixo rola depois de ela renderizar). */
  const setTab = (k: string) => {
    setSecoesAbertas((prev) => new Set([...(prev ?? []), k]))
    setFoco((f) => ({ chave: k, vez: (f?.vez ?? 0) + 1 }))
  }
  useEffect(() => {
    if (!foco) return
    const el = document.getElementById(`secao-contrato-${row.id}-${foco.chave}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [foco, row.id])
  const revelar = naTarefa?.revelar ?? 0
  /* F-02: campos marcados com erro — os do último salvar e, na tarefa, os que faltam depois
     que o Concluir esbarrou neles (a tarefa leva o foco ao primeiro). */
  const comErro = camposComErro(revelar ? [...faltantes, ...faltantesDaTela] : faltantes)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!revelar) return
    const pendentes = (JSON.parse(chaveFaltantes) as CampoFaltante[]).map((f) => f.secao)
    if (pendentes.length) setSecoesAbertas((prev) => new Set([...(prev ?? []), ...pendentes]))
  }, [revelar]) // eslint-disable-line react-hooks/exhaustive-deps
  const alternarSecao = (k: string) =>
    setSecoesAbertas((prev) => {
      const n = new Set(prev ?? [])
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })

  /* ativar/abrir-para-revisão de um aditivo: muda situação e persiste imediatamente (override evita estado obsoleto) */
  const activateAditivo = (id: string) => {
    const novos = v.aditivos.map((x) => (x.id === id ? { ...x, situacao: 'ATIVO' } : x))
    form.set('aditivos', novos)
    void handleSave(undefined, undefined, novos)
  }
  const reviseAditivo = (id: string) => {
    const novos = v.aditivos.map((x) => (x.id === id ? { ...x, situacao: 'RASCUNHO' } : x))
    form.set('aditivos', novos)
    void handleSave(undefined, undefined, novos)
  }

  const confirmAction = () => {
    const map: Record<string, string> = {
      revisao: 'EM_CADASTRO',
      encerrar: 'ENCERRADO',
      rescindir: 'RESCINDIDO',
    }
    const newStatus = map[motivoAction]
    const motivoTexto = motivo.trim()
    setShowMotivo(false)
    setMotivo('')
    setMotivoAction('')
    if (newStatus) void handleSave(newStatus, motivoTexto)
  }

  const motivoLabels: Record<string, string> = {
    revisao: 'Motivo da abertura para revisão',
    encerrar: 'Motivo do encerramento',
    rescindir: 'Motivo da rescisão',
  }

  /* Corpo de cada seção quando não há tela configurada (as seções nativas de sempre). */
  const secaoNativa = (k: string): React.ReactNode => {
    switch (k) {
      case 'dados_gerais':
        return <IdentificacaoFields form={form} ro={locked} />
      case 'partes':
        return (
          <PartesFields
            form={form}
            ro={locked}
            contractId={row.id}
            onOpenSearch={(parteId, origem, excludeIds) =>
              setSearchModal({ parteId, origem, excludeIds })
            }
            onNewPartner={() => setNewPartner({})}
          />
        )
      case 'vigencia':
        return <VigenciaFields form={form} ro={locked} />
      case 'valor':
        return <ValoresFields form={form} ro={locked} />
      case 'pagamentos':
        return (
          <LancamentosFields form={form} field="pagamentos" moedaCode={v.moeda} travado={locked} />
        )
      case 'recebimentos':
        return (
          <LancamentosFields
            form={form}
            field="recebimentos"
            moedaCode={v.moeda}
            travado={locked}
          />
        )
      case 'reajuste':
        return <ReajustesFields form={form} ro={locked} />
      case 'aditivos':
        return (
          <AditivosFields
            form={form}
            onOpenCessaoSearch={(aditivoId, cessaoId, origem) =>
              setCessaoSearch({ aditivoId, cessaoId, origem })
            }
            onActivate={activateAditivo}
            onRevise={reviseAditivo}
          />
        )
      case 'documentos':
        return <DocumentosFields form={form} ro={locked} />
      case 'historico':
        return <ContractHistory contractId={row.id} reloadKey={auditVersion} />
      default:
        return null
    }
  }

  const modais = (
    <>
      {searchModal && (
        <EntitySearchModal
          origem={searchModal.origem}
          empresas={empresas}
          falhaEmpresas={
            falhaEmpresas
              ? () => {
                  void carregarEmpresas()
                }
              : undefined
          }
          excludeIds={searchModal.excludeIds}
          onSelect={(e) => {
            form.setParteEntity(searchModal.parteId, e)
            setSearchModal(null)
          }}
          onClose={() => setSearchModal(null)}
          onNewPartner={() => {
            const parteId = searchModal.parteId
            setSearchModal(null)
            setNewPartner({ parteId })
          }}
        />
      )}

      {newPartner && (
        <NewPartnerPanel onCreated={attachPartner} onClose={() => setNewPartner(null)} />
      )}

      {cessaoSearch && (
        <EntitySearchModal
          origem={cessaoSearch.origem}
          empresas={empresas}
          falhaEmpresas={
            falhaEmpresas
              ? () => {
                  void carregarEmpresas()
                }
              : undefined
          }
          onSelect={(e) => {
            form.patchCessao(cessaoSearch.aditivoId, cessaoSearch.cessaoId, {
              ref_tipo: e.ref_tipo,
              ref_id: e.ref_id,
              nome: e.nome,
              documento: e.documento,
            })
            setCessaoSearch(null)
          }}
          onClose={() => setCessaoSearch(null)}
          onNewPartner={() => {
            const c = cessaoSearch
            setCessaoSearch(null)
            setNewPartner({ cessao: { aditivoId: c.aditivoId, cessaoId: c.cessaoId } })
          }}
        />
      )}
    </>
  )

  if (naTarefa && screenDriven)
    return (
      <div className="space-y-2">
        {staleAviso && (
          <div className="flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
            <span>
              O contrato mudou no servidor enquanto você editava. O que você digitou ainda está aqui
              e será gravado por cima.
            </span>
            <button
              type="button"
              onClick={() => void recarregar()}
              className="shrink-0 rounded border border-amber-300 px-2 py-1 font-medium hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900/40"
            >
              Descartar e recarregar
            </button>
          </div>
        )}
        {saveError && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400"
          >
            {saveError}
          </div>
        )}
        <form ref={formRef} className="space-y-2" onSubmit={(e) => e.preventDefault()}>
          <CamposComErroContexto.Provider value={comErro}>
            {screenSections.map((s) => {
              const aberta = secoesAbertas?.has(s.key) ?? false
              const falta = camposDaSecao(faltantesDaTela, s.key)
              return (
                <div
                  key={s.id}
                  className={cn(
                    'rounded-lg border bg-card',
                    falta.length > 0 && 'border-amber-300 dark:border-amber-800',
                  )}
                >
                  <button
                    type="button"
                    aria-expanded={aberta}
                    onClick={() => alternarSecao(s.key)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-semibold hover:bg-muted/40',
                      falta.length > 0 && 'bg-amber-50/70 dark:bg-amber-950/30',
                    )}
                  >
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 shrink-0 transition-transform',
                        !aberta && '-rotate-90',
                      )}
                    />
                    <s.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{s.label}</span>
                    {falta.length > 0 && (
                      <span className="shrink-0 text-[11.5px] font-semibold text-amber-800 dark:text-amber-300">
                        falta {falta.length}
                      </span>
                    )}
                  </button>
                  {aberta && (
                    <div className="space-y-[var(--form-gap)] border-t p-[var(--secao-pad)]">
                      <ContractSectionNative
                        section={s}
                        ctx={{
                          form,
                          ro: locked,
                          moedaCode: v.moeda,
                          contractId: row.id,
                          reloadKey: auditVersion,
                          onOpenSearch: (parteId, origem, excludeIds) =>
                            setSearchModal({ parteId, origem, excludeIds }),
                          onNewPartner: () => setNewPartner({}),
                          onOpenCessaoSearch: (aditivoId, cessaoId, origem) =>
                            setCessaoSearch({ aditivoId, cessaoId, origem }),
                          onActivate: activateAditivo,
                          onRevise: reviseAditivo,
                          renovacaoLiberada: renovacaoLiberada(defaultScreen, {
                            stepLocked,
                            screenReadOnly: readOnly || undefined,
                          }),
                        }}
                      />
                      <ContractCustomFields
                        fields={s.customFields}
                        screenValues={screenValues}
                        onScreenChange={onScreenChange}
                        ro={locked}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </CamposComErroContexto.Provider>
        </form>
        {modais}
      </div>
    )

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* cabeçalho fixo: identidade + ações + abas (padrão do sistema) */}
      <div className="shrink-0 space-y-3">
        {/* cabeçalho de identidade */}
        <div className="rounded-xl border bg-card px-4 py-3 flex items-start justify-between gap-4 shadow-sm">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold truncate max-w-[460px]">
                {v.titulo || row.titulo || 'Sem título'}
              </h2>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
                  SIT_CLS[sit],
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    SIT_DOT_CLS[sit] ?? 'bg-muted-foreground/50',
                  )}
                />
                {SIT_LABEL[sit]}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
              <span className="font-mono">{v.numero}</span>
              <span className="text-muted-foreground/40">·</span>
              <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground/70">
                {tipoLabel}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            {!naTarefa && arquivamento.botao}
            {!readOnly && !showMotivo && (
              <SaveStatus dirty={dirty} saving={saving} justSaved={justSaved} className="mr-1" />
            )}
            {readOnly && (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                <Eye className="h-3 w-3" />
                Somente consulta
              </span>
            )}

            {/* Aditivo/Encerramento a partir DESTE contrato — fora de tarefa (lá o processo já existe) */}
            {!readOnly && !origem && stored === 'VIGENTE' && !showMotivo && (
              <IniciarDoContrato contratoId={row.id} />
            )}

            {/* Salvar só quando há o que salvar: o selo ao lado já diz "Salvo". Continua
              valendo com o contrato travado, para baixar pagamentos e recebimentos. */}
            {!readOnly && !showMotivo && (dirty || saving) && (
              <button
                type="button"
                onClick={() => {
                  void handleSave()
                }}
                disabled={saving}
                className="inline-flex items-center h-7 rounded-md border px-3 text-xs font-medium hover:bg-muted disabled:opacity-40 transition-colors"
              >
                {saving ? 'Salvando...' : 'Salvar'}
              </button>
            )}

            {/* Uma ação principal por situação (auditoria de UX, 22/11/2026): em cadastro,
              Ativar; vigente, Iniciar processo; encerrado ou rescindido, Abrir para revisão.
              O resto vai para "Mais ações", com Encerrar e Rescindir num grupo à parte. */}
            {!readOnly && stored === 'EM_CADASTRO' && !showMotivo && (
              <button
                type="button"
                onClick={() => {
                  void handleSave('VIGENTE')
                }}
                disabled={saving}
                className="inline-flex items-center h-7 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40 transition-colors"
              >
                {saving ? 'Salvando...' : 'Ativar'}
              </button>
            )}

            {!readOnly && (stored === 'ENCERRADO' || stored === 'RESCINDIDO') && !showMotivo && (
              <button
                type="button"
                onClick={() => {
                  setMotivoAction('revisao')
                  setShowMotivo(true)
                }}
                className="inline-flex items-center h-7 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Abrir para revisão
              </button>
            )}

            {!readOnly && stored === 'VIGENTE' && !showMotivo && (
              <>
                <button
                  ref={maisRef}
                  type="button"
                  onClick={() => setMaisAberto((a) => !a)}
                  aria-haspopup="menu"
                  aria-expanded={maisAberto}
                  className="inline-flex items-center gap-1 h-7 rounded-md border px-3 text-xs font-medium hover:bg-muted transition-colors"
                >
                  Mais ações
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                </button>
                {maisAberto && (
                  <FloatingMenu
                    anchor={maisRef}
                    onClose={() => setMaisAberto(false)}
                    align="end"
                    role="menu"
                    aria-label="Mais ações do contrato"
                    className="glass z-50 min-w-[13rem] rounded-xl p-1 text-popover-foreground text-xs"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMaisAberto(false)
                        setMotivoAction('revisao')
                        setShowMotivo(true)
                      }}
                      className="flex w-full items-center rounded-md px-2.5 py-2 text-left hover:bg-muted"
                    >
                      Abrir para revisão
                    </button>
                    <div className="my-1 border-t" role="separator" />
                    <p className="px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Encerrar o contrato
                    </p>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMaisAberto(false)
                        setMotivoAction('encerrar')
                        setShowMotivo(true)
                      }}
                      className="flex w-full items-center rounded-md px-2.5 py-2 text-left hover:bg-muted"
                    >
                      Encerrar…{' '}
                      <span className="ml-auto pl-3 text-[10px] text-muted-foreground">
                        pede o motivo
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMaisAberto(false)
                        setMotivoAction('rescindir')
                        setShowMotivo(true)
                      }}
                      className="flex w-full items-center rounded-md px-2.5 py-2 text-left text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      Rescindir…{' '}
                      <span className="ml-auto pl-3 text-[10px] text-muted-foreground">
                        pede o motivo
                      </span>
                    </button>
                  </FloatingMenu>
                )}
              </>
            )}
          </div>
        </div>

        {resumo && (resumo.contratada || resumo.vigencia || resumo.valor) && (
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border shadow-sm lg:grid-cols-4">
            {[
              { rotulo: 'Contratada', valor: resumo.contratada || '—', extra: '' },
              { rotulo: 'Vigência', valor: resumo.vigencia || '—', extra: '' },
              { rotulo: 'Valor total', valor: resumo.valor || '—', extra: resumo.parcelas },
              { rotulo: 'Saldo', valor: resumo.saldo || '—', extra: resumo.vencido },
            ].map((c) => (
              <div key={c.rotulo} className="min-w-0 bg-card px-3 py-2">
                <dt className="text-[10.5px] text-muted-foreground">{c.rotulo}</dt>
                <dd className="truncate text-xs font-semibold tabular-nums" title={c.valor}>
                  {c.valor}
                </dd>
                {c.extra && (
                  <dd
                    className={cn(
                      'truncate text-[10.5px] tabular-nums',
                      c.rotulo === 'Saldo'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-muted-foreground',
                    )}
                  >
                    {c.extra}
                  </dd>
                )}
              </div>
            ))}
          </dl>
        )}

        {arquivamento.faixa}

        {staleAviso && (
          <div className="flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
            <span>
              O motor de datas alterou este contrato no servidor. Suas alterações não salvas ainda
              estão aqui — salve-as, ou recarregue para ver o estado atual.
            </span>
            <button
              type="button"
              onClick={() => void recarregar()}
              className="shrink-0 rounded border border-amber-300 px-2 py-1 font-medium hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900/40"
            >
              Descartar e recarregar
            </button>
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
        {saveError && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400"
          >
            {saveError}
          </div>
        )}

        {showMotivo && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 p-3 space-y-2">
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
              {motivoLabels[motivoAction]}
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
                disabled={!motivo.trim()}
                className="inline-flex items-center h-7 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Confirmar
              </button>
            </div>
          </div>
        )}

        {/* "Ir para" no lugar das abas (auditoria de UX, 22/11/2026): o detalhe usa o mesmo
          corpo do cadastro e da tarefa — seções em sanfona, uma embaixo da outra. */}
        <nav
          aria-label="Ir para a seção"
          className="flex items-center gap-1 flex-wrap border-b pb-2"
        >
          <span className="mr-1 text-[11px] text-muted-foreground">Ir para:</span>
          {tabs.map((t) => {
            const n = contagem[t.id]
            const falta = camposDaSecao(faltantes, t.id).length
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors text-muted-foreground hover:text-foreground hover:bg-muted',
                  n === 0 && 'opacity-55',
                  falta > 0 && 'text-amber-800 dark:text-amber-300 opacity-100',
                )}
              >
                <t.icon className="h-3.5 w-3.5" />
                {t.label}
                {falta > 0 ? (
                  <span className="text-[10.5px] font-semibold">· falta {falta}</span>
                ) : (
                  n != null &&
                  n > 0 && (
                    <span className="ml-0.5 rounded bg-muted px-1 text-[10px] font-bold tabular-nums text-foreground/70">
                      {n}
                    </span>
                  )
                )}
              </button>
            )
          })}
        </nav>
      </div>
      {/* fim do cabeçalho fixo */}

      <form
        ref={formRef}
        className="flex-1 min-h-0 overflow-y-auto space-y-2 pt-3"
        onSubmit={(e) => e.preventDefault()}
      >
        <CamposComErroContexto.Provider value={comErro}>
          {tabs.map((t) => {
            const aberta = secoesAbertas?.has(t.id) ?? false
            const falta = camposDaSecao(faltantes, t.id).length
            const n = contagem[t.id]
            const sec = screenDriven ? screenSections.find((x) => x.key === t.id) : undefined
            return (
              <div
                key={t.id}
                id={`secao-contrato-${row.id}-${t.id}`}
                className={cn(
                  'scroll-mt-2 rounded-xl border bg-card shadow-sm',
                  falta > 0 && 'border-amber-300 dark:border-amber-800',
                )}
              >
                <button
                  type="button"
                  aria-expanded={aberta}
                  onClick={() => alternarSecao(t.id)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-semibold hover:bg-muted/40',
                    falta > 0 && 'bg-amber-50/70 dark:bg-amber-950/30',
                  )}
                >
                  <ChevronDown
                    className={cn('h-4 w-4 shrink-0 transition-transform', !aberta && '-rotate-90')}
                  />
                  <t.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{t.label}</span>
                  {falta > 0 ? (
                    <span className="shrink-0 text-[11.5px] font-semibold text-amber-800 dark:text-amber-300">
                      falta {falta}
                    </span>
                  ) : (
                    n != null &&
                    n > 0 && (
                      <span className="shrink-0 rounded bg-muted px-1.5 text-[10.5px] font-bold tabular-nums text-foreground/70">
                        {n}
                      </span>
                    )
                  )}
                </button>
                {aberta && (
                  <div className="space-y-[var(--form-gap)] border-t p-[var(--secao-pad)]">
                    {sec ? (
                      <>
                        <ContractSectionNative
                          section={sec}
                          ctx={{
                            form,
                            ro: locked,
                            moedaCode: v.moeda,
                            contractId: row.id,
                            reloadKey: auditVersion,
                            onOpenSearch: (parteId, origem, excludeIds) =>
                              setSearchModal({ parteId, origem, excludeIds }),
                            onNewPartner: () => setNewPartner({}),
                            onOpenCessaoSearch: (aditivoId, cessaoId, origem) =>
                              setCessaoSearch({ aditivoId, cessaoId, origem }),
                            onActivate: activateAditivo,
                            onRevise: reviseAditivo,
                            renovacaoLiberada: renovacaoLiberada(defaultScreen, {
                              stepLocked,
                              screenReadOnly: readOnly || undefined,
                            }),
                          }}
                        />
                        <ContractCustomFields
                          fields={sec.customFields}
                          screenValues={screenValues}
                          onScreenChange={onScreenChange}
                          ro={locked}
                        />
                      </>
                    ) : (
                      secaoNativa(t.id)
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </CamposComErroContexto.Provider>
      </form>

      {modais}
      {arquivamento.dialogos}
    </div>
  )
}
