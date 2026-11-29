'use client'

import { Fragment, useState, useMemo, useRef, useEffect } from 'react'
import {
  Zap,
  Trash2,
  User,
  Loader2,
  UserSquare,
  AlertTriangle,
  ChevronUp,
  Plus,
  ChevronDown,
  Check,
  Info,
  Lock,
  Link2,
  ClipboardCheck,
  Monitor,
  Clock,
  Undo2,
} from 'lucide-react'
import type { StepFormSchema } from '@nxt/types'
import { CONNECTORS, findConnector, isRetiredConnector, isCompensable } from '@nxt/types'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { EntitySelect, type EntityKind } from '@/components/ui/entity-select'
import type { ScreenSubject } from '@/lib/screen-types'
import { fieldValueKey } from '@/lib/screen-types'
import { herdaDaRaia } from '@/lib/editor-bizagi/raias'
import { REFERENCIA, ORIGEM, referenciaDoPapelEntry } from '@/lib/contract-roles'
import { apiFetch } from '@/lib/http'
import { ExecutorDaVariavel } from './executor-da-variavel'
import { EXECUTOR_CONTRATO_DO_PROCESSO, EXECUTOR_QUEM_INICIOU } from '@nxt/types'
import { GavetaLateral, ehEscDaGaveta } from './desenho-bpmn/gaveta'
import {
  CAMPO,
  CampoEscolha,
  CORPO_DA_GAVETA,
  Pergunta,
  ROTULO,
  RodapePadrao,
} from './desenho-bpmn/gaveta-padrao'
import { cn } from '@/lib/utils'
import {
  STEP_TONE,
  dueText,
  entityKindLabel,
  type EEdge,
  type ENode,
  type Papeis,
  type Screens,
} from './editor-comum'

/** Ids de todos os nós que chegam a `alvo` andando o grafo para trás (predecessoras
 *  transitivas). Guarda de visitados porque o grafo pode ter ciclo. */
function predecessorasDe(edges: EEdge[], alvo: string): Set<string> {
  const preds = new Set<string>()
  const seen = new Set<string>()
  let frontier = edges.filter((e) => e.to === alvo).map((e) => e.from)
  while (frontier.length) {
    const next: string[] = []
    for (const id of frontier) {
      if (seen.has(id)) continue
      seen.add(id)
      preds.add(id)
      for (const e of edges.filter((x) => x.to === id)) next.push(e.from)
    }
    frontier = next
  }
  return preds
}

/**
 * Configuração da atividade numa GAVETA lateral de 440 px: o desenho fica visível ao lado
 * enquanto se configura. Toda atividade é feita por uma pessoa (PO, 07/11/2026); a ação
 * automática só aparece em desenho antigo, com o aviso para trocá-la. Padrão dos cadastros (PO 07/11/2026, opção A): o resumo numa linha
 * no cabeçalho e SEÇÕES em sanfona — Identificação, Quem faz, Tela, Prazo e Devolução (ou
 * Ação automática). Abrem a Identificação e a primeira seção incompleta; o rodapé diz o que
 * falta.
 *
 * Cancelar RESTAURA o estado de quando a gaveta abriu (snapshot em `original`): o editor
 * aplica cada mudança ao vivo no grafo, então sem isso "Cancelar" seria só um "Fechar"
 * mentiroso. Fechar pelo X e o Esc também cancelam; só "Aplicar" mantém.
 */
export function PerguntasDaEtapa({
  node,
  nodes,
  edges,
  screens,
  papeis,
  resolveEntidade,
  onPatchStep,
  onChangeType,
  onRemove,
  onClose,
  secaoInicial,
  vinculo,
  somenteLeitura,
  focarAoAbrir,
  retratoDaAbertura,
  raiaDaEtapa,
}: {
  /** a raia onde a etapa está desenhada e o executor padrão dela ("Quem faz?") */
  raiaDaEtapa?: { nome: string; executor?: StepFormSchema['executor']; rotuloExecutor?: string }
  node: ENode
  nodes: ENode[]
  edges: EEdge[]
  screens: Screens
  papeis: Papeis
  /** nome da entidade fixa do executor, para a frase do "Em resumo" */
  resolveEntidade: (kind: string | undefined, id: string | undefined) => string | undefined
  /** a mesma configuração vale em vários lugares do fluxo (atividade vinculada) */
  vinculo?: { lugares: number; ehCopia: boolean; desvincular: () => void }
  onPatchStep: (patch: Partial<StepFormSchema>) => void
  onChangeType: (t: 'userTask' | 'serviceTask') => void
  onRemove: () => void
  onClose: () => void
  /** Pergunta em que a gaveta abre (ex.: 'formulario', vindo do aviso da escolha). */
  secaoInicial?: string
  /** Workflow antigo aberto só para leitura: só o "Em resumo" e as respostas, sem campos. */
  somenteLeitura?: boolean
  /** false = a gaveta abre sem tirar o foco da forma (ver GavetaLateral) */
  focarAoAbrir?: boolean
  /** Estado de quando a etapa foi ABERTA, guardado pelo editor: se este componente remontar,
   *  o Cancelar continua desfazendo desde a abertura. */
  retratoDaAbertura?: { step: StepFormSchema; type: 'userTask' | 'serviceTask' }
}) {
  const step = node.step!
  const type = node.type as 'userTask' | 'serviceTask'
  const meta =
    type === 'serviceTask'
      ? { label: 'Ação automática', tone: STEP_TONE.serviceTask, Icon: Zap }
      : { label: 'Tarefa do usuário', tone: STEP_TONE.userTask, Icon: UserSquare }
  const entityWord = SUBJECT_ENTITY[step.screenSubject ?? ''] ?? 'entidade'

  // variáveis de etapas ANTERIORES (predecessoras topológicas simples)
  const availableVars = useMemo(() => {
    const preds = predecessorasDe(edges, node.id)
    const out: Array<{ name: string; label: string }> = []
    const s = new Set<string>()
    const add = (n: string, l: string) => {
      if (n && !s.has(n)) {
        s.add(n)
        out.push({ name: n, label: l })
      }
    }
    for (const p of nodes.filter((n) => preds.has(n.id) && n.step)) {
      const st = p.step!
      const m = findConnector(st.connector)
      if (m) for (const o of m.outputs) add(o, `${o} · saída de ${m.label}`)
      if (st.screenRef && st.entityMode === 'CREATE' && st.screenSubject)
        add(
          st.screenSubject === 'CONTRATO' ? 'contratoId' : 'partnerId',
          `criado em ${st.stepName || 'etapa'}`,
        )
    }
    return out
  }, [edges, nodes, node.id])

  /* Destinos possíveis de DEVOLUÇÃO: predecessoras que são tarefa de usuário. Só elas —
     devolver para uma ação automática a reexecutaria, e o motor recusa. Note que aqui
     a lista é a do DESENHO; em execução o motor ainda pode bloquear um destino que
     esteja atrás de uma ação automática já rodada. A tela avisa isso abaixo. */
  const destinosDevolucao = useMemo(() => {
    const preds = predecessorasDe(edges, node.id)
    /* linha paralela (não chega ao Fim) só devolve dentro dela: é a mesma regra do motor */
    const chegamAoFim = new Set(
      nodes.filter((n) => n.type === 'end').flatMap((n) => [...predecessorasDe(edges, n.id)]),
    )
    const naLinha = !chegamAoFim.has(node.id)
    return nodes
      .filter(
        (n) => preds.has(n.id) && n.type === 'userTask' && (!naLinha || !chegamAoFim.has(n.id)),
      )
      .map((n) => ({ id: n.id, nome: n.step?.stepName || 'Etapa sem nome' }))
  }, [edges, nodes, node.id])

  const retorno = step.returnPolicy ?? { mode: 'ANY' as const }
  const setRetornoMode = (mode: 'ANY' | 'SELECTED' | 'NONE') =>
    onPatchStep({
      returnPolicy:
        mode === 'ANY'
          ? undefined
          : { mode, nodeIds: mode === 'SELECTED' ? (retorno.nodeIds ?? []) : undefined },
    })
  const toggleDestino = (id: string) => {
    const atuais = new Set(retorno.nodeIds ?? [])
    if (atuais.has(id)) atuais.delete(id)
    else atuais.add(id)
    onPatchStep({ returnPolicy: { mode: 'SELECTED', nodeIds: [...atuais] } })
  }

  const entityScreens = screens.filter(
    (s) => s.subjectType === 'CONTRATO' || s.subjectType === 'FORNECEDOR',
  )
  const papeisPessoa = papeis.active.filter((p) => referenciaDoPapelEntry(p) === REFERENCIA.PESSOA)
  const executor = step.executor
  const papelSel = executor?.papelId
    ? papeis.entries.find((p) => p.id === executor.papelId)
    : undefined
  const execOrigem = papelSel?.origem
  /** executor "Quem iniciou o processo" (PO, 04/10/2026) */
  const porIniciador = executor?.papelId === EXECUTOR_QUEM_INICIOU
  /** a etapa segue o executor padrão da raia (e a raia tem um) */
  const herdando = herdaDaRaia(step) && !!raiaDaEtapa?.executor?.papelId
  const pickPapel = (papelId: string) => {
    if (!papelId) return
    const p = papeis.entries.find((pp) => pp.id === papelId)
    onPatchStep({
      executorDaRaia: false,
      executor: {
        papelId,
        entityType: p?.origem ?? 'CONTRATO',
        mode: 'FIXA',
        entityId: undefined,
        entityVar: undefined,
      },
    })
  }
  const setExec = (patch: Partial<NonNullable<StepFormSchema['executor']>>) =>
    executor && onPatchStep({ executor: { ...executor, ...patch } })
  /* Tela escolhida na atividade — a origem dos campos que esta etapa pode travar. */
  const telaSel = step.screenRef ? entityScreens.find((s) => s.id === step.screenRef) : undefined
  const travados = step.lockedFields ?? []
  /* Guarda a CHAVE do campo (fieldKey), não o id da linha: a chave é a mesma em todas as
     telas do tipo, então a etapa continua valendo se a tela for trocada por outra do mesmo
     subject — e o que já estava gravado bate, porque a chave nasceu igual ao id antigo. */
  const toggleTravado = (chave: string) =>
    onPatchStep({
      lockedFields: travados.includes(chave)
        ? travados.filter((x) => x !== chave)
        : [...travados, chave],
    })

  const pickScreen = (id: string) => {
    if (!id || id === 'none') {
      onPatchStep({
        screenRef: undefined,
        screenSubject: undefined,
        entityMode: undefined,
        entityVar: undefined,
        lockedFields: undefined,
        extraScreens: undefined,
      })
      return
    }
    const sc = entityScreens.find((s) => s.id === id)
    /* Trocar de tela DENTRO do mesmo tipo preserva os travados e as abas adicionais: eles
       valem para o tipo, não para aquela tela. Só mudar de subject invalida as listas. */
    const mesmoTipo =
      sc?.subjectType && telaSel?.subjectType && sc.subjectType === telaSel.subjectType
    const extrasMantidas = (step.extraScreens ?? []).filter((e) => e.screenRef !== id)
    onPatchStep({
      screenRef: id,
      screenSubject: sc?.subjectType as ScreenSubject as 'CONTRATO' | 'FORNECEDOR' | undefined,
      entityMode: step.entityMode ?? 'CREATE',
      lockedFields: mesmoTipo ? step.lockedFields : undefined,
      extraScreens: mesmoTipo && extrasMantidas.length ? extrasMantidas : undefined,
    })
  }

  /* Telas ADICIONAIS: o mesmo registro em outras abas na execução. Só telas do mesmo tipo
     da principal; tela somente consulta nasce (e fica) como "Consultar". */
  type ExtraScreen = NonNullable<StepFormSchema['extraScreens']>[number]
  const extras = step.extraScreens ?? []
  const telasDoTipo = telaSel
    ? entityScreens.filter((s) => s.subjectType === telaSel.subjectType && s.id !== telaSel.id)
    : []
  const usadas = new Set(extras.map((e) => e.screenRef))
  const livres = telasDoTipo.filter((s) => !usadas.has(s.id))
  const atividadeSoConsulta = (step.entityMode ?? 'CREATE') === 'VIEW'
  const gravarExtras = (lista: ExtraScreen[]) =>
    onPatchStep({ extraScreens: lista.length ? lista : undefined })
  const addExtra = () => {
    const t = livres[0]
    if (t) gravarExtras([...extras, { screenRef: t.id, mode: t.readOnly ? 'VIEW' : 'EDIT' }])
  }
  const setExtra = (i: number, patch: Partial<ExtraScreen>) =>
    gravarExtras(
      extras.map((e, j) => {
        if (j !== i) return e
        const novo = { ...e, ...patch }
        return entityScreens.find((s) => s.id === novo.screenRef)?.readOnly
          ? { ...novo, mode: 'VIEW' as const }
          : novo
      }),
    )
  /* TELAS DA TAREFA (PO, 22/11/2026): na execução elas aparecem uma embaixo da outra, na
     ordem desta lista, cada uma aberta ou fechada. A principal entra na lista como as outras;
     a posição dela é `posicaoDaPrincipal` e as adicionais seguem a ordem de `extraScreens`. */
  type ItemDaLista = { tipo: 'principal' } | { tipo: 'extra'; i: number }
  const posPrincipal = Math.max(0, Math.min(extras.length, step.posicaoDaPrincipal ?? 0))
  const itensDaLista: ItemDaLista[] = [
    ...extras.slice(0, posPrincipal).map((_, i) => ({ tipo: 'extra' as const, i })),
    { tipo: 'principal' as const },
    ...extras.slice(posPrincipal).map((_, k) => ({ tipo: 'extra' as const, i: posPrincipal + k })),
  ]
  const moverNaLista = (k: number, d: -1 | 1) => {
    const l = [...itensDaLista]
    const [x] = l.splice(k, 1)
    l.splice(k + d, 0, x)
    const novas = l.flatMap((it) => (it.tipo === 'extra' ? [extras[it.i]] : []))
    const pos = l.findIndex((it) => it.tipo === 'principal')
    onPatchStep({
      extraScreens: novas.length ? novas : undefined,
      posicaoDaPrincipal: pos > 0 ? pos : undefined,
    })
  }
  const removerExtra = (i: number) => {
    const pos = i < posPrincipal ? posPrincipal - 1 : posPrincipal
    onPatchStep({
      extraScreens: extras.length > 1 ? extras.filter((_, j) => j !== i) : undefined,
      posicaoDaPrincipal: pos > 0 ? pos : undefined,
    })
  }

  /* Campos que a atividade pode travar: os de TODAS as telas que editam (principal +
     abas "Editar"), cada campo listado uma vez — a trava é por chave do tipo. */
  const telasQueEditam = [
    telaSel,
    ...extras
      .filter((e) => e.mode === 'EDIT')
      .map((e) => entityScreens.find((s) => s.id === e.screenRef)),
  ].filter((t): t is NonNullable<typeof telaSel> => !!t && !t.readOnly)
  const chavesListadas = new Set<string>()
  const camposPorTela = telasQueEditam
    .map((tela) => ({
      tela,
      secoes: [...tela.sections]
        .sort((a, b) => a.order - b.order)
        .map((sec2) => {
          const fs = tela.fields
            .filter(
              (f) =>
                f.sectionId === sec2.id &&
                f.visible !== false &&
                !chavesListadas.has(fieldValueKey(f)),
            )
            .sort((a, b) => a.order - b.order)
          fs.forEach((f) => chavesListadas.add(fieldValueKey(f)))
          return { sec2, fs }
        })
        .filter((x) => x.fs.length > 0),
    }))
    .filter((x) => x.secoes.length > 0)

  // Prazo ÚNICO + unidade (dias/horas/minutos úteis): guarda em apenas UM dos três
  // campos slaBusiness* (os outros ficam undefined) — "de acordo com a unidade, um só campo".
  const slaUnit: 'DAYS' | 'HOURS' | 'MINUTES' =
    step.slaBusinessDays != null
      ? 'DAYS'
      : step.slaBusinessHours != null
        ? 'HOURS'
        : step.slaBusinessMinutes != null
          ? 'MINUTES'
          : 'DAYS'
  const slaValue = step.slaBusinessDays ?? step.slaBusinessHours ?? step.slaBusinessMinutes ?? ''
  const setSla = (unit: 'DAYS' | 'HOURS' | 'MINUTES', value: string | number) => {
    const v = value === '' ? undefined : Math.max(0, Number(value))
    onPatchStep({
      slaBusinessDays: unit === 'DAYS' ? v : undefined,
      slaBusinessHours: unit === 'HOURS' ? v : undefined,
      slaBusinessMinutes: unit === 'MINUTES' ? v : undefined,
    })
  }

  /* ── Snapshot para o Cancelar ──────────────────────────────────────────────
     Guardado uma única vez, na abertura. Restaurar precisa da UNIÃO das chaves:
     um campo criado durante a edição (entityVar, por exemplo) não existe no
     snapshot, e um merge simples o deixaria para trás. */
  const original = useRef<{ step: StepFormSchema; type: 'userTask' | 'serviceTask' }>(
    retratoDaAbertura ?? { step: { ...step }, type },
  )
  const corpoRef = useRef<HTMLDivElement>(null)

  const cancelar = () => {
    const antes = original.current
    const restauro: Record<string, unknown> = {}
    for (const k of new Set([...Object.keys(antes.step), ...Object.keys(step)])) {
      restauro[k] = (antes.step as unknown as Record<string, unknown>)[k]
    }
    if (antes.type !== node.type) onChangeType(antes.type)
    onPatchStep(restauro as Partial<StepFormSchema>)
    onClose()
  }

  /* Esc fecha cancelando — mas só o Esc DENTRO da gaveta e sem uma camada (lista, balão,
     diálogo) aberta por cima: essa fecha sozinha. Fora disso, nem para a propagação. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ehEscDaGaveta(e)) {
        e.stopPropagation()
        cancelar()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  /* ── Seções ─────────────────────────────────────────────────────────────────
     Na ordem em que a pessoa pensa a etapa. `falta` é como o rodapé nomeia a seção
     incompleta ("Falta: prazo"). */
  const faltaNome = !step.stepName?.trim()
  const faltaQuem =
    type === 'userTask' &&
    !porIniciador &&
    !herdando &&
    (!executor?.papelId ||
      (!!execOrigem &&
        execOrigem !== ORIGEM.ORG &&
        (executor.mode === 'FIXA'
          ? !executor.entityId
          : !(executor.stakeholder || executor.entityVar))))
  const faltaPrazo = type === 'userTask' && !dueText(step)
  const faltaDevolucao =
    type === 'userTask' && retorno.mode === 'SELECTED' && !(retorno.nodeIds ?? []).length
  const perguntas =
    type === 'userTask'
      ? [
          { id: 'identificacao', falta: 'nome', ok: !faltaNome },
          { id: 'executor', falta: 'quem faz', ok: !faltaQuem },
          { id: 'formulario', falta: 'tela', ok: true },
          { id: 'prazo', falta: 'prazo', ok: !faltaPrazo },
          { id: 'devolucao', falta: 'devolução', ok: !faltaDevolucao },
        ]
      : [
          { id: 'identificacao', falta: 'nome', ok: !faltaNome },
          { id: 'acao', falta: 'ação', ok: !!step.connector },
        ]
  const faltam = perguntas.filter((p) => !p.ok).map((p) => p.falta)
  /* Abertas na chegada: a Identificação, a seção pedida (aviso da escolha) e a primeira
     incompleta. Fixado na abertura — depois, quem abre e fecha é a pessoa. */
  const [abertasNaChegada] = useState(
    () =>
      new Set(['identificacao', secaoInicial, perguntas.find((p) => !p.ok)?.id].filter(Boolean)),
  )
  /* Seção que surge DEPOIS (transformar uma ação automática antiga em tarefa faz nascer
     Quem faz, Prazo…) abre sozinha se estiver incompleta: é ela que falta preencher agora. */
  const montada = useRef(false)
  useEffect(() => {
    montada.current = true
  }, [])
  const abre = (id: string) =>
    montada.current ? !perguntas.find((p) => p.id === id)?.ok : abertasNaChegada.has(id)

  const [mostrarInstrucoes, setMostrarInstrucoes] = useState(!!step.instructions?.trim())
  const [maisDaTela, setMaisDaTela] = useState(extras.length > 0 || travados.length > 0)

  /* "Quem recebe hoje": só quando a resposta não depende do processo (papel global ou
     entidade fixa). undefined = procurando; null = depende do processo / não se aplica. */
  const [pessoasHoje, setPessoasHoje] = useState<string[] | null | undefined>(null)
  const exPapel = executor?.papelId,
    exTipo = executor?.entityType,
    exModo = executor?.mode,
    exEntidade = executor?.entityId
  useEffect(() => {
    if (
      type !== 'userTask' ||
      !exPapel ||
      exPapel === EXECUTOR_QUEM_INICIOU ||
      exModo === 'VARIAVEL' ||
      (exTipo !== ORIGEM.ORG && !exEntidade)
    ) {
      setPessoasHoje(null)
      return
    }
    let vivo = true
    setPessoasHoje(undefined)
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch('/api/instances/executor-pessoas', {
          method: 'POST',
          body: JSON.stringify({
            executor: { papelId: exPapel, entityType: exTipo, mode: exModo, entityId: exEntidade },
          }),
        })
        const corpo = res.ok ? ((await res.json()) as { pessoas: string[] | null }) : null
        if (vivo) setPessoasHoje(corpo?.pessoas ?? null)
      } catch {
        if (vivo) setPessoasHoje(null)
      }
    }, 250)
    return () => {
      vivo = false
      clearTimeout(t)
    }
  }, [type, exPapel, exTipo, exModo, exEntidade])

  /* Abre já na pergunta pedida (ex.: 'formulario', vindo do aviso da escolha). Rola SÓ o
     corpo da gaveta: `scrollIntoView` rolaria também os contêineres `overflow-hidden` do
     editor e deslocaria o desenho. */
  useEffect(() => {
    if (!secaoInicial) return
    const alvo = document.getElementById(`pergunta-${secaoInicial}`)
    const caixa = corpoRef.current?.parentElement
    if (!alvo || !caixa) return
    caixa.scrollTop += alvo.getBoundingClientRect().top - caixa.getBoundingClientRect().top - 12
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /* ── O resumo do cabeçalho: a etapa numa linha ── */
  const quem = herdando
    ? (raiaDaEtapa?.rotuloExecutor ?? null)
    : porIniciador
      ? 'Quem iniciou o processo'
      : papelSel
        ? (() => {
            if (!executor || !execOrigem || execOrigem === ORIGEM.ORG) return papelSel.label
            if (executor.mode === 'FIXA') {
              const nome = resolveEntidade(executor.entityType, executor.entityId)
              return nome ? `${papelSel.label} de ${nome}` : papelSel.label
            }
            if (executor.stakeholder === EXECUTOR_CONTRATO_DO_PROCESSO)
              return `${papelSel.label} do contrato do processo`
            if (executor.stakeholder) {
              const parte = papeis.entries.find((p) => p.id === executor.stakeholder)?.label
              return `${papelSel.label} da parte “${parte ?? 'escolhida'}” do contrato`
            }
            return papelSel.label
          })()
        : null
  const due = dueText(step)
  const nomesDevolucao = (retorno.nodeIds ?? [])
    .map((id) => destinosDevolucao.find((d) => d.id === id)?.nome)
    .filter((x): x is string => !!x)
  const textoDevolucao =
    retorno.mode === 'NONE'
      ? 'Não pode devolver'
      : retorno.mode === 'SELECTED'
        ? nomesDevolucao.length
          ? `Só para ${listaPt(nomesDevolucao)}`
          : 'Só para algumas'
        : 'Qualquer etapa anterior'
  const rotuloDaAcao = step.connector
    ? (findConnector(step.connector)?.label ?? step.connector)
    : undefined
  const resumo =
    type === 'userTask'
      ? [
          quem ?? 'Falta quem faz',
          telaSel ? `Tela ${telaSel.name}` : 'Sem tela',
          due ?? 'Sem prazo',
        ].join(' · ')
      : `O sistema faz: ${rotuloDaAcao ?? 'falta escolher a ação'}`

  if (somenteLeitura) {
    const respostas: Array<{ rotulo: string; valor: string }> =
      type === 'userTask'
        ? [
            { rotulo: 'Quem faz', valor: quem ?? '— sem executor' },
            {
              rotulo: 'Tela',
              valor: telaSel
                ? `${ENTITY_MODE_LABEL[step.entityMode ?? 'CREATE']} ${entityWord} · ${telaSel.name}`
                : '— sem tela',
            },
            { rotulo: 'Prazo', valor: due ?? '— sem prazo' },
            {
              rotulo: 'Devolução',
              valor:
                retorno.mode === 'NONE'
                  ? 'Não devolve'
                  : retorno.mode === 'SELECTED'
                    ? nomesDevolucao.length
                      ? listaPt(nomesDevolucao)
                      : '— nenhuma etapa marcada'
                    : 'Qualquer etapa anterior',
            },
          ]
        : [
            {
              rotulo: 'Ação',
              valor: findConnector(step.connector)?.label ?? step.connector ?? '— nenhuma',
            },
            { rotulo: 'Se devolvido', valor: FRASE_RETORNO[step.onReturn ?? 'BLOCK'] },
          ]
    return (
      <GavetaLateral
        rotulo={`${meta.label} · só leitura`}
        rotuloTom={meta.tone}
        rotuloIcone={<meta.Icon className="h-3 w-3" />}
        titulo={step.stepName?.trim() || 'Etapa sem nome'}
        onFechar={onClose}
        resumo={resumo}
      >
        <div className="flex flex-col gap-4 px-4 py-4">
          <dl className="divide-y rounded-xl border bg-card">
            {respostas.map((r) => (
              <div key={r.rotulo} className="flex items-baseline justify-between gap-3 px-3 py-2">
                <dt className="shrink-0 text-xs text-muted-foreground">{r.rotulo}</dt>
                <dd className="min-w-0 text-right text-xs font-medium">{r.valor}</dd>
              </div>
            ))}
          </dl>
          {step.instructions?.trim() && (
            <div>
              <p className="text-xs font-semibold">Instruções para quem executa</p>
              <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">
                {step.instructions}
              </p>
            </div>
          )}
          <p className="text-[11px] leading-snug text-muted-foreground">
            Workflow do editor antigo: aberto só para leitura.
          </p>
        </div>
      </GavetaLateral>
    )
  }

  const rodape = (
    <RodapePadrao
      pendentes={faltam.length}
      faltam={faltam}
      remover={{ rotulo: 'Remover', nomeAcessivel: 'Remover atividade', aoRemover: onRemove }}
      onCancelar={cancelar}
      onAplicar={onClose}
    />
  )

  const corpo = (
    <div ref={corpoRef} className="flex flex-col">
      {vinculo && (
        <div className="flex items-center gap-2 border-b bg-primary/5 px-4 py-2 text-xs">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            Configuração{' '}
            <span className="font-semibold">compartilhada em {vinculo.lugares} lugares</span> do
            fluxo — o que você mudar aqui vale para todos.
          </span>
          {vinculo.ehCopia && (
            <button
              type="button"
              onClick={vinculo.desvincular}
              className="shrink-0 rounded-md border bg-card px-2 py-1 text-[11.5px] font-semibold hover:bg-muted"
            >
              Tornar independente
            </button>
          )}
        </div>
      )}

      <div className={CORPO_DA_GAVETA}>
        {/* Toda atividade é feita por uma pessoa (PO, 07/11/2026): a ação automática saiu da
              paleta e do "Executada por". A de um desenho antigo continua executando; o aviso
              oferece a troca, que é como aditivo e encerramento se registram agora (Tela do
              contrato, no modo Editar). */}
        {type === 'serviceTask' && (
          <div
            role="note"
            className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs leading-snug text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
              <span>
                A ação automática foi aposentada: no Nxt, toda atividade é feita por uma pessoa.
                Esta continua funcionando até ser trocada. Para registrar aditivo ou encerramento,
                use uma tarefa com a Tela do contrato, no modo Editar.
              </span>
            </p>
            <button
              type="button"
              onClick={() => onChangeType('userTask')}
              className="inline-flex items-center gap-1.5 self-start rounded-md border border-amber-400/70 bg-card px-2.5 py-1 font-semibold text-foreground hover:bg-muted"
            >
              <UserSquare className="h-3.5 w-3.5" />
              Transformar em tarefa de pessoa
            </button>
          </div>
        )}
        <Pergunta
          id="identificacao"
          titulo="Identificação"
          ok={!faltaNome}
          icone={<ClipboardCheck />}
          abertaInicial={abre('identificacao')}
          valor={step.stepName}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="cfg-nome" className={ROTULO}>
              Nome da etapa
            </label>
            <Input
              id="cfg-nome"
              className={CAMPO}
              value={step.stepName}
              placeholder={
                type === 'serviceTask'
                  ? 'Ex.: Cadastrar o contrato'
                  : 'Ex.: Analisar os dados cadastrais'
              }
              onChange={(e) => onPatchStep({ stepName: e.target.value })}
            />
            <p className="text-[11px] leading-snug text-muted-foreground">
              {type === 'userTask'
                ? 'Aparece no fluxo e na caixa de tarefas de quem executa.'
                : 'Aparece no fluxo e no histórico do processo.'}
            </p>
          </div>
          {type === 'userTask' &&
            (mostrarInstrucoes ? (
              <div className="flex flex-col gap-1">
                <label htmlFor="cfg-instrucoes" className={ROTULO}>
                  Instruções para quem executa
                </label>
                <Textarea
                  id="cfg-instrucoes"
                  className="min-h-[80px] text-[length:var(--campo-fonte)]"
                  placeholder="Ex.: confira se as certidões estão em dia antes de aprovar."
                  value={step.instructions ?? ''}
                  onChange={(e) => onPatchStep({ instructions: e.target.value })}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setMostrarInstrucoes(true)}
                className="inline-flex items-center gap-1 self-start text-xs font-semibold text-primary hover:underline"
              >
                <Plus className="h-3 w-3" />
                Escrever instruções para quem executa
              </button>
            ))}
        </Pergunta>

        {type === 'userTask' && (
          <Pergunta
            id="executor"
            titulo="Quem faz"
            ok={!faltaQuem}
            icone={<User />}
            abertaInicial={abre('executor')}
            valor={quem}
          >
            <CampoEscolha
              rotulo="A tarefa vai para"
              valor={herdando ? 'raia' : porIniciador ? 'iniciador' : 'papel'}
              onMudar={(v) => {
                if (v === 'raia') {
                  if (!herdando)
                    onPatchStep({
                      executorDaRaia: true,
                      executor: raiaDaEtapa?.executor ? { ...raiaDaEtapa.executor } : undefined,
                    })
                } else if (v === 'papel') {
                  if (herdando) onPatchStep({ executorDaRaia: false })
                  else if (porIniciador) onPatchStep({ executorDaRaia: false, executor: undefined })
                } else
                  onPatchStep({
                    executorDaRaia: false,
                    executor: { papelId: EXECUTOR_QUEM_INICIOU, entityType: 'ORG', mode: 'FIXA' },
                  })
              }}
              opcoes={[
                {
                  v: 'raia',
                  disabled: !raiaDaEtapa?.executor?.papelId,
                  titulo: raiaDaEtapa?.executor?.papelId
                    ? `O padrão da raia: ${raiaDaEtapa.rotuloExecutor ?? 'Responsável'}`
                    : 'O padrão da raia (a raia não tem)',
                  descricao: `Herdado da raia “${raiaDaEtapa?.nome ?? ''}”: mudou a raia, muda junto. Para escolher outra pessoa só para esta tarefa, use outra opção.`,
                },
                {
                  v: 'papel',
                  titulo: 'Quem ocupa um papel',
                  descricao:
                    'Ex.: o Analista da Central de Contratos. Vai para quem ocupar o papel na hora em que a tarefa nascer.',
                },
                {
                  v: 'iniciador',
                  titulo: 'Quem iniciou o processo',
                  descricao:
                    'Na primeira etapa, a tarefa abre na hora, como aba; mais adiante, cai na caixa de tarefas dessa pessoa. Se ela estiver inativa, vai para os administradores, com aviso.',
                },
              ]}
            />
            {herdando || porIniciador ? null : (
              <>
                <div className="flex flex-col gap-1">
                  <label htmlFor="cfg-papel" className={ROTULO}>
                    Papel
                  </label>
                  <Select value={executor?.papelId ?? ''} onValueChange={pickPapel}>
                    <SelectTrigger id="cfg-papel" className={CAMPO}>
                      <SelectValue placeholder="Escolha o papel" />
                    </SelectTrigger>
                    <SelectContent>
                      {papeisPessoa.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {papeisPessoa.length === 0 && (
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      Nenhum papel de pessoa cadastrado. Crie em Configurações → Papéis (referência
                      “Pessoa”).
                    </p>
                  )}
                </div>
                {executor &&
                  execOrigem &&
                  execOrigem !== ORIGEM.ORG &&
                  (() => {
                    const tipo = entityKindLabel(execOrigem)
                    const masc = execOrigem === ORIGEM.PARCEIRO || execOrigem === 'CONTRATO'
                    return (
                      <>
                        <CampoEscolha
                          rotulo={`${papelSel?.label ?? 'O papel'} de qual ${tipo}`}
                          valor={executor.mode}
                          onMudar={(mode) => setExec({ mode })}
                          opcoes={[
                            {
                              v: 'FIXA',
                              titulo: `Sempre ${masc ? 'o mesmo' : 'a mesma'}`,
                              descricao: `Você escolhe agora qual ${tipo}.`,
                            },
                            {
                              v: 'VARIAVEL',
                              titulo:
                                execOrigem === ORIGEM.PARCEIRO
                                  ? 'Depende do processo'
                                  : 'A do contrato do processo',
                              descricao: 'Muda conforme o contrato que passa pelo processo.',
                            },
                          ]}
                        />
                        <div>
                          {executor.mode === 'FIXA' ? (
                            <EntitySelect
                              entityType={execOrigem as EntityKind}
                              value={executor.entityId}
                              onChange={(id) =>
                                setExec({
                                  entityId: id,
                                  entityVar: undefined,
                                  stakeholder: undefined,
                                })
                              }
                              placeholder={`Escolha ${masc ? 'o' : 'a'} ${tipo}…`}
                            />
                          ) : (
                            <ExecutorDaVariavel
                              executor={executor}
                              papelLabel={papelSel?.label ?? 'o papel'}
                              papeis={papeis.entries}
                              variaveisTecnicas={availableVars}
                              onChange={setExec}
                            />
                          )}
                        </div>
                      </>
                    )
                  })()}
                <PessoasHoje pessoas={pessoasHoje} />
              </>
            )}
          </Pergunta>
        )}

        {type === 'userTask' && (
          <Pergunta
            id="formulario"
            titulo="Tela"
            ok
            icone={<Monitor />}
            abertaInicial={abre('formulario')}
            valor={
              telaSel
                ? `${telaSel.name} · ${ENTITY_MODE_LABEL[step.entityMode ?? 'CREATE']}`
                : 'Sem tela'
            }
            ajuda="O que a pessoa vê e preenche. Opcional: sem tela, ela só conclui ou devolve — bom para aprovações e ciência."
          >
            <div className="flex flex-col gap-1">
              <label htmlFor="cfg-tela" className={ROTULO}>
                Tela
              </label>
              <Select value={step.screenRef || 'none'} onValueChange={pickScreen}>
                <SelectTrigger
                  id="cfg-tela"
                  className={cn(CAMPO, '[&>span]:min-w-0 [&>span]:flex-1 [&>span]:text-left')}
                >
                  <SelectValue placeholder="Sem tela" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem tela — só concluir ou devolver</SelectItem>
                  {/* Workflow não trata de parceiro (PO, 07/11/2026): só telas de contrato são
                      oferecidas. Uma tela de parceiro já escolhida neste passo continua listada. */}
                  {entityScreens
                    .filter((s) => s.subjectType === 'CONTRATO' || s.id === step.screenRef)
                    .map((s) => (
                      <SelectItem
                        key={s.id}
                        value={s.id}
                        className="text-xs [&>span:last-child]:flex-1"
                      >
                        <ItemDaTela
                          tela={s}
                          tipo={
                            s.subjectType !== 'CONTRATO'
                              ? (SUBJECT_LABEL[s.subjectType] ?? s.subjectType)
                              : undefined
                          }
                        />
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            {step.screenRef && (
              <CampoEscolha
                rotulo={`O que faz com o ${entityWord}`}
                valor={step.entityMode ?? 'CREATE'}
                onMudar={(m) =>
                  onPatchStep({
                    entityMode: m,
                    entityVar: undefined,
                    ...(m === 'CREATE' ? { lockedFields: undefined } : {}),
                  })
                }
                opcoes={(['CREATE', 'EDIT', 'VIEW'] as const).map((m) => ({
                  v: m,
                  titulo: `${ENTITY_MODE_LABEL[m]} ${entityWord}`,
                  descricao: ENTITY_MODE_CURTO[m],
                }))}
              />
            )}
            {/* Tela de consulta numa atividade que cria ou edita (PO, 23/11/2026): avisa na hora,
                  sem travar. O "Antes de ativar" continua recusando a combinação. */}
            {telaSel?.readOnly && (step.entityMode ?? 'CREATE') !== 'VIEW' && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                <span>
                  A tela {telaSel.code ?? telaSel.name} é de consulta: ninguém conseguiria{' '}
                  {(step.entityMode ?? 'CREATE') === 'CREATE' ? 'criar' : 'editar'} o {entityWord}{' '}
                  por ela. Escolha uma tela de edição, ou troque para “{ENTITY_MODE_LABEL.VIEW}{' '}
                  {entityWord}”.
                </span>
              </p>
            )}
            {step.screenSubject === 'CONTRATO' && (step.entityMode ?? 'CREATE') !== 'VIEW' && (
              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
                  checked={!!step.ativaContratoAoConcluir}
                  onChange={(ev) =>
                    onPatchStep({ ativaContratoAoConcluir: ev.target.checked || undefined })
                  }
                />
                <span>
                  <span className="font-semibold">Ao concluir, ativa o contrato</span>
                  <span className="block text-muted-foreground">
                    O Concluir confere o que a ativação exige e leva o contrato para Vigente. Sem a
                    marca, ele segue em cadastro.
                  </span>
                </span>
              </label>
            )}
            {telaSel && (
              <div className="rounded-lg border bg-muted/20">
                <button
                  type="button"
                  aria-expanded={maisDaTela}
                  onClick={() => setMaisDaTela((v) => !v)}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-muted/40"
                >
                  <ChevronDown
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 transition-transform',
                      !maisDaTela && '-rotate-90',
                    )}
                  />
                  Mais opções da tela
                  <span className="truncate font-normal text-muted-foreground">
                    ·{' '}
                    {extras.length
                      ? `${extras.length + 1} telas na tarefa`
                      : 'outras telas e ordem'}
                    {step.entityMode === 'EDIT'
                      ? `, ${travados.length} campo${travados.length === 1 ? '' : 's'} travado${travados.length === 1 ? '' : 's'}`
                      : ''}
                  </span>
                </button>
                {maisDaTela && (
                  <div className="flex flex-col gap-4 border-t px-3 py-3">
                    <GField
                      label="Telas da tarefa, nesta ordem"
                      wide
                      hint={`Na execução, as telas aparecem uma embaixo da outra, nesta ordem, todas mostrando o mesmo ${entityWord}. “Fechada” começa recolhida e a pessoa abre quando quiser; uma tela de editar fechada com obrigatório pendente mostra o que falta e abre sozinha ao concluir.${(step.entityMode ?? 'CREATE') === 'CREATE' ? ` As outras telas liberam depois que o ${entityWord} começar a ser salvo na principal.` : ''}${atividadeSoConsulta ? ' Nesta atividade de consulta, todas abrem em leitura.' : ''}`}
                    >
                      <div className="space-y-1.5">
                        {itensDaLista.map((it, k) => {
                          const e = it.tipo === 'extra' ? extras[it.i] : null
                          const telaDaLinha = e
                            ? entityScreens.find((s) => s.id === e.screenRef)
                            : telaSel
                          const modoEfetivo =
                            atividadeSoConsulta || telaDaLinha?.readOnly
                              ? 'VIEW'
                              : e
                                ? e.mode
                                : 'EDIT'
                          const fechada = e ? !!e.fechada : !!step.principalFechada
                          const opcoes = e
                            ? telasDoTipo.filter((s) => s.id === e.screenRef || !usadas.has(s.id))
                            : []
                          return (
                            <div
                              key={e ? `${e.screenRef}-${k}` : 'principal'}
                              className="flex items-start gap-1.5 rounded-md border bg-card px-1.5 py-1.5"
                            >
                              <span className="mt-1.5 w-5 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                                {k + 1}.
                              </span>
                              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                {!e ? (
                                  <p
                                    className="min-w-0 truncate pt-1 text-xs font-semibold"
                                    title={telaSel.name}
                                  >
                                    {telaSel.name}{' '}
                                    <span className="font-normal text-muted-foreground">
                                      · principal,{' '}
                                      {ENTITY_MODE_LABEL[step.entityMode ?? 'CREATE'].toLowerCase()}
                                    </span>
                                  </p>
                                ) : (
                                  <Select
                                    value={e.screenRef}
                                    onValueChange={(v) =>
                                      it.tipo === 'extra' && setExtra(it.i, { screenRef: v })
                                    }
                                  >
                                    <SelectTrigger
                                      className={cn(
                                        CAMPO,
                                        'min-w-0 [&>span]:min-w-0 [&>span]:flex-1 [&>span]:text-left',
                                      )}
                                      title={telaDaLinha?.name}
                                    >
                                      <SelectValue placeholder="Tela removida" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {opcoes.map((s) => (
                                        <SelectItem
                                          key={s.id}
                                          value={s.id}
                                          className="text-xs [&>span:last-child]:flex-1"
                                        >
                                          <ItemDaTela tela={s} />
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                )}
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {it.tipo === 'extra' && (
                                    <div
                                      className="flex shrink-0 overflow-hidden rounded-md border text-xs"
                                      role="group"
                                      aria-label="O que esta tela faz"
                                    >
                                      {(['EDIT', 'VIEW'] as const).map((m) => (
                                        <button
                                          key={m}
                                          type="button"
                                          aria-pressed={modoEfetivo === m}
                                          disabled={
                                            atividadeSoConsulta ||
                                            (m === 'EDIT' && !!telaDaLinha?.readOnly)
                                          }
                                          title={
                                            m === 'EDIT' && telaDaLinha?.readOnly
                                              ? 'Esta tela é somente consulta'
                                              : undefined
                                          }
                                          onClick={() => setExtra(it.i, { mode: m })}
                                          className={cn(
                                            'px-2 py-1.5 transition-colors disabled:cursor-not-allowed',
                                            modoEfetivo === m
                                              ? 'bg-primary font-semibold text-primary-foreground'
                                              : 'text-muted-foreground hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent',
                                          )}
                                        >
                                          {m === 'EDIT' ? 'Editar' : 'Consultar'}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                  <div
                                    className="flex shrink-0 overflow-hidden rounded-md border text-xs"
                                    role="group"
                                    aria-label="Como esta tela começa na tarefa"
                                  >
                                    {([false, true] as const).map((f) => (
                                      <button
                                        key={String(f)}
                                        type="button"
                                        aria-pressed={fechada === f}
                                        onClick={() =>
                                          it.tipo === 'extra'
                                            ? setExtra(it.i, { fechada: f || undefined })
                                            : onPatchStep({ principalFechada: f || undefined })
                                        }
                                        className={cn(
                                          'px-2 py-1.5 transition-colors',
                                          fechada === f
                                            ? 'bg-secondary font-semibold text-foreground ring-1 ring-inset ring-border'
                                            : 'text-muted-foreground hover:bg-muted',
                                        )}
                                      >
                                        {f ? 'Fechada' : 'Aberta'}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="ml-auto flex shrink-0 items-center">
                                    <button
                                      type="button"
                                      title="Mostrar esta tela antes"
                                      aria-label="Subir tela"
                                      disabled={k === 0}
                                      onClick={() => moverNaLista(k, -1)}
                                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
                                    >
                                      <ChevronUp className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      title="Mostrar esta tela depois"
                                      aria-label="Descer tela"
                                      disabled={k === itensDaLista.length - 1}
                                      onClick={() => moverNaLista(k, 1)}
                                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
                                    >
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    </button>
                                    {it.tipo === 'extra' && (
                                      <button
                                        type="button"
                                        title="Remover esta tela"
                                        aria-label="Remover tela adicional"
                                        onClick={() => removerExtra(it.i)}
                                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          )
                        })}
                        <button
                          type="button"
                          disabled={livres.length === 0}
                          onClick={addExtra}
                          className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
                        >
                          <Plus className="h-3 w-3" />
                          {livres.length === 0
                            ? `Não há outra tela de ${entityWord} para adicionar`
                            : 'Adicionar tela'}
                        </button>
                      </div>
                    </GField>

                    {/* A atividade APERTA a trava da tela — só na etapa que EDITA. Ao CRIAR
                          vale a configuração da própria tela; na CONSULTA tudo já está travado. */}
                    {step.entityMode === 'EDIT' && (
                      <GField
                        label="Campos travados nesta etapa"
                        wide
                        hint={
                          camposPorTela.length === 0
                            ? 'As telas que esta atividade edita são SOMENTE CONSULTA: todos os campos já estão travados nelas.'
                            : `A trava da tela vale sempre; aqui você aperta mais. O que marcar não poderá ser alterado NESTA etapa — em outras, continua editável.${camposPorTela.length > 1 ? ' Vale para todas as abas desta atividade.' : ''}`
                        }
                      >
                        {camposPorTela.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            Nada a marcar: a tela{' '}
                            <b className="font-semibold text-foreground">{telaSel.name}</b> está em
                            somente consulta.
                          </p>
                        ) : (
                          <div className="max-h-64 divide-y overflow-y-auto rounded-md border bg-card">
                            {camposPorTela.map(({ tela, secoes }) => (
                              <Fragment key={tela.id}>
                                {camposPorTela.length > 1 && (
                                  <p className="bg-muted/40 px-2.5 py-1 text-[11px] font-semibold">
                                    {tela.name}
                                  </p>
                                )}
                                {secoes.map(({ sec2, fs }) => (
                                  <div key={sec2.id} className="p-1.5">
                                    <p className="px-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                      {sec2.label}
                                      {sec2.locked && (
                                        <span className="ml-1.5 normal-case tracking-normal text-amber-600 dark:text-amber-400">
                                          · somente consulta
                                        </span>
                                      )}
                                    </p>
                                    <div className="grid grid-cols-2 gap-x-2">
                                      {fs.map((f) => {
                                        // já travado pela TELA (campo ou seção inteira): a atividade não afrouxa
                                        const naTela = !!f.locked || !!sec2.locked
                                        const marcado =
                                          naTela || travados.includes(fieldValueKey(f))
                                        return (
                                          <label
                                            key={f.id}
                                            title={
                                              naTela
                                                ? 'Travado na tela — a atividade não pode liberar'
                                                : undefined
                                            }
                                            className={cn(
                                              'flex items-center gap-1.5 rounded px-1 py-0.5 text-xs',
                                              naTela
                                                ? 'cursor-not-allowed text-muted-foreground'
                                                : 'cursor-pointer hover:bg-muted',
                                            )}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={marcado}
                                              disabled={naTela}
                                              onChange={() => toggleTravado(fieldValueKey(f))}
                                              className="h-3.5 w-3.5 shrink-0 accent-primary disabled:opacity-60"
                                            />
                                            <span className="truncate">{f.label}</span>
                                            {naTela && <Lock className="h-2.5 w-2.5 shrink-0" />}
                                          </label>
                                        )
                                      })}
                                    </div>
                                  </div>
                                ))}
                              </Fragment>
                            ))}
                          </div>
                        )}
                      </GField>
                    )}
                  </div>
                )}
              </div>
            )}
          </Pergunta>
        )}

        {type === 'userTask' && (
          <Pergunta
            id="prazo"
            titulo="Prazo"
            ok={!faltaPrazo}
            icone={<Clock />}
            abertaInicial={abre('prazo')}
            valor={due}
            ajuda="Em quanto tempo a tarefa deve ser concluída. Conta só o expediente: pula fins de semana e feriados."
          >
            {/* Só o número e a unidade: os atalhos (4 horas, 1 dia…) saíram (PO, 07/11/2026) —
                  na gaveta estreita eles quebravam de linha e pareciam um campo solto. */}
            <div className="flex items-center gap-2">
              <Input
                className={cn(CAMPO, 'w-20 text-center font-mono')}
                type="number"
                min={0}
                placeholder="0"
                aria-label="Prazo"
                value={slaValue}
                onChange={(e) => setSla(slaUnit, e.target.value)}
              />
              <Select
                value={slaUnit}
                onValueChange={(u) => setSla(u as 'DAYS' | 'HOURS' | 'MINUTES', slaValue)}
              >
                <SelectTrigger aria-label="Unidade do prazo" className={cn(CAMPO, 'w-40')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DAYS">dias úteis</SelectItem>
                  <SelectItem value="HOURS">horas úteis</SelectItem>
                  <SelectItem value="MINUTES">minutos úteis</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </Pergunta>
        )}

        {type === 'userTask' && (
          <Pergunta
            id="devolucao"
            titulo="Devolução"
            ok={!faltaDevolucao}
            icone={<Undo2 />}
            abertaInicial={abre('devolucao')}
            valor={textoDevolucao}
          >
            <CampoEscolha
              rotulo="Pode devolver para"
              valor={retorno.mode}
              onMudar={setRetornoMode}
              opcoes={[
                {
                  v: 'ANY',
                  titulo: 'Qualquer etapa anterior',
                  descricao: 'O padrão: quem executa escolhe para onde, com o botão Retroceder.',
                },
                {
                  v: 'SELECTED',
                  titulo: 'Só para algumas',
                  descricao: 'Você marca as etapas permitidas.',
                },
                {
                  v: 'NONE',
                  titulo: 'Não pode devolver',
                  descricao: 'O botão Retroceder não aparece.',
                },
              ]}
            />
            {retorno.mode === 'SELECTED' &&
              (destinosDevolucao.length === 0 ? (
                <p className="rounded-md border border-dashed p-3 text-[11.5px] text-muted-foreground">
                  Nada a marcar: não há tarefa de pessoa antes desta no fluxo.
                </p>
              ) : (
                <div className="grid gap-1 sm:grid-cols-2">
                  {destinosDevolucao.map((d) => {
                    const marcado = (retorno.nodeIds ?? []).includes(d.id)
                    return (
                      <button
                        key={d.id}
                        type="button"
                        role="checkbox"
                        aria-checked={marcado}
                        onClick={() => toggleDestino(d.id)}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors',
                          marcado
                            ? 'border-primary bg-primary/5 font-medium'
                            : 'text-muted-foreground hover:bg-muted',
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border',
                            marcado
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-muted-foreground/40',
                          )}
                        >
                          {marcado && <Check className="h-2.5 w-2.5" />}
                        </span>
                        <span className="truncate">{d.nome}</span>
                      </button>
                    )
                  })}
                </div>
              ))}
            {/* Dizer isto AQUI evita a conclusão errada de que a marcação garante o
                  destino — o bloqueio por ação automática continua valendo por cima. */}
            {retorno.mode !== 'NONE' && (
              <p className="flex gap-1.5 text-[11.5px] leading-snug text-muted-foreground">
                <Info className="mt-px h-3.5 w-3.5 shrink-0" />
                Uma etapa permitida ainda pode ficar bloqueada se estiver antes de uma ação
                automática já executada — quem decide o que é seguro refazer é o sistema.
              </p>
            )}
          </Pergunta>
        )}

        {type === 'serviceTask' && (
          <Pergunta
            id="acao"
            titulo="Ação automática"
            ok={!!step.connector}
            icone={<Zap />}
            abertaInicial={abre('acao')}
            valor={rotuloDaAcao}
            ajuda="O sistema executa esta ação sozinho e grava o registro de verdade."
          >
            <div className="flex flex-col gap-1">
              <label htmlFor="cfg-acao" className={ROTULO}>
                O que o sistema faz
              </label>
              <Select
                value={step.connector || 'none'}
                onValueChange={(v) => onPatchStep({ connector: v && v !== 'none' ? v : undefined })}
              >
                <SelectTrigger id="cfg-acao" className={CAMPO}>
                  <SelectValue placeholder="Escolha a ação" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Nenhuma (só passa)</SelectItem>
                  {CONNECTORS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                  {/* Conector aposentado só aparece quando ESTE passo já o usa: some da
                      vitrine para desenhos novos sem sumir da tela de quem já o escolheu. */}
                  {isRetiredConnector(step.connector) && (
                    <SelectItem value={step.connector as string}>
                      {findConnector(step.connector)?.label}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            {isRetiredConnector(step.connector) && (
              <p className="max-w-xl text-[11.5px] leading-snug text-amber-700 dark:text-amber-400">
                {step.connector === 'partners.activate' ? (
                  <>
                    Esta ação foi aposentada: workflow não trata mais de parceiro. O processo
                    continua funcionando; retire-a quando for revisá-lo.
                  </>
                ) : (
                  <>
                    Esta ação foi aposentada: criar{' '}
                    {step.connector === 'contracts.create' ? 'contrato' : 'parceiro'} agora se faz
                    por uma <span className="font-medium">tela</span> numa tarefa de pessoa, que
                    valida e mostra o cadastro inteiro. O processo continua funcionando; troque
                    quando for revisá-lo.
                  </>
                )}
              </p>
            )}
            {step.connector &&
              (() => {
                const compensable = isCompensable(step.connector)
                return (
                  <CampoEscolha
                    rotulo="Se alguém devolver o processo para antes daqui"
                    valor={step.onReturn ?? 'BLOCK'}
                    onMudar={(onReturn) => onPatchStep({ onReturn })}
                    opcoes={[
                      {
                        v: 'BLOCK',
                        titulo: 'Não deixar devolver',
                        descricao: compensable
                          ? 'O padrão, e o mais seguro.'
                          : 'Esta ação não tem como ser desfeita.',
                      },
                      {
                        v: 'IDEMPOTENT',
                        titulo: 'Deixar e refazer',
                        descricao: 'Refazer a ação não causa dano.',
                      },
                      ...(compensable
                        ? [
                            {
                              v: 'COMPENSATE' as const,
                              titulo: 'Deixar e desfazer',
                              descricao: 'Ao voltar, a ação é desfeita.',
                            },
                          ]
                        : []),
                    ]}
                  />
                )
              })()}
          </Pergunta>
        )}
      </div>
    </div>
  )

  return (
    <GavetaLateral
      rotulo={meta.label}
      rotuloTom={meta.tone}
      rotuloIcone={<meta.Icon className="h-3 w-3" />}
      rotuloFechar="Fechar sem aplicar"
      titulo={step.stepName?.trim() || 'Etapa sem nome'}
      onFechar={cancelar}
      rodape={rodape}
      focarAoAbrir={focarAoAbrir}
      resumo={resumo}
    >
      {corpo}
    </GavetaLateral>
  )
}

/* ─── Peças das perguntas da etapa ────────────────────────────────────────── */

const ENTITY_MODE_CURTO: Record<string, string> = {
  CREATE: 'Cadastra um novo, do zero.',
  EDIT: 'Altera o que uma etapa anterior criou.',
  VIEW: 'Só lê, sem alterar nada. Para análise e ciência.',
}
const FRASE_RETORNO: Record<string, string> = {
  BLOCK: 'Se alguém devolver o processo para antes daqui, a devolução fica bloqueada.',
  IDEMPOTENT: 'Se alguém devolver o processo para antes daqui, ela é refeita.',
  COMPENSATE: 'Se alguém devolver o processo para antes daqui, ela é desfeita.',
}
const listaPt = (xs: string[]) =>
  xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`

/** "Quem recebe hoje": a consequência do papel escolhido, em nomes de gente. */
function PessoasHoje({ pessoas }: { pessoas: string[] | null | undefined }) {
  if (pessoas === null) return null
  if (pessoas === undefined)
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Vendo quem recebe esta tarefa hoje…
      </p>
    )
  if (pessoas.length === 0)
    return (
      <p className="flex max-w-xl items-start gap-1.5 rounded-md bg-amber-500/10 px-2.5 py-2 text-xs leading-snug text-amber-900 dark:text-amber-200">
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
        Hoje ninguém ocupa este papel. Atribua alguém em Estrutura organizacional antes de ativar.
      </p>
    )
  const mostra = pessoas.slice(0, 4)
  const resto = pessoas.length - mostra.length
  return (
    <p className="flex max-w-xl items-start gap-1.5 rounded-md bg-primary/[0.07] px-2.5 py-2 text-xs leading-snug">
      <User className="mt-px h-3.5 w-3.5 shrink-0 text-primary" />
      <span>
        Hoje {pessoas.length === 1 ? 'recebe' : 'recebem'} esta tarefa:{' '}
        <b className="font-semibold">
          {listaPt(resto > 0 ? [...mostra, `mais ${resto}`] : mostra)}
        </b>
        .
      </span>
    </p>
  )
}

/** Rótulos e explicações do que a atividade faz com a entidade. VIEW é a etapa de
 *  análise: mostra o cadastro inteiro, não deixa alterar nada. */
export const ENTITY_MODE_LABEL: Record<string, string> = {
  CREATE: 'Criar',
  EDIT: 'Editar',
  VIEW: 'Consultar',
}

const SUBJECT_ENTITY: Record<string, string> = { CONTRATO: 'contrato', FORNECEDOR: 'parceiro' }
const SUBJECT_LABEL: Record<string, string> = { CONTRATO: 'Contrato', FORNECEDOR: 'Parceiro' }

/** Item do seletor de tela (PO, 23/11/2026): o código primeiro, alinhado (é ele que distingue
 *  telas de mesmo nome), o nome e o modo, como na coluna "Modo" da lista de Telas. `tipo` só
 *  aparece numa tela de outro tipo que já estava escolhida. */
function ItemDaTela({
  tela,
  tipo,
}: {
  tela: { name: string; code?: string; readOnly?: boolean }
  tipo?: string
}) {
  return (
    <span className="flex w-full min-w-0 items-center gap-2">
      <span className="w-[88px] shrink-0 font-mono text-[10.5px] text-muted-foreground">
        {tela.code ?? '—'}
      </span>
      <span className="min-w-0 flex-1 truncate">
        {tipo ? `${tipo} · ` : ''}
        {tela.name}
      </span>
      {tela.readOnly ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-px text-[10px] font-semibold text-amber-700 bg-amber-500/10 dark:text-amber-400">
          <Lock className="h-2.5 w-2.5" />
          Consulta
        </span>
      ) : (
        <span className="shrink-0 text-[10px] text-muted-foreground">Edição</span>
      )}
    </span>
  )
}

/** Campo em GRID: `wide` ocupa a linha inteira (título, texto longo, seletor comprido);
 *  os curtos ficam pareados. Mesma hierarquia dos formulários do sistema. */
function GField({
  label,
  required,
  hint,
  wide,
  children,
}: {
  label: string
  required?: boolean
  hint?: string
  wide?: boolean
  children: React.ReactNode
}) {
  return (
    <div className={cn('min-w-0', wide && 'sm:col-span-2')}>
      <label className="text-xs font-medium mb-1.5 flex items-center gap-1">
        {label}
        {required && <span className="text-destructive">*</span>}
      </label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{hint}</p>}
    </div>
  )
}
