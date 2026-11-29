'use client'

import { useEffect, useState, useCallback, useMemo, useRef, type ReactNode } from 'react'
import {
  Loader2,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Settings2,
  ChevronsUpDown,
  ArrowUp,
  ArrowDown,
  Undo2,
  Ban,
  CircleSlash,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StartProcessButton } from '@/components/processes/start-process-button'
import { CancelInstanceButton } from '@/components/processes/cancel-instance-button'
import { UncancelInstanceButton } from '@/components/processes/uncancel-instance-button'
import { cn } from '@/lib/utils'
import { SELO } from '@/components/list/selo'
import { apiJson } from '@/lib/http'
import { useAoVivo } from '@/lib/realtime'
import { useViews } from '@/hooks/use-views'
import { useWorkspace } from '@/contexts/workspace-context'
import { exportExcel } from '@/lib/export-excel'
import { TablePagination } from '@/components/ui/table-pagination'
import { ListToolbar } from '@/components/list/list-toolbar'
import { DENS_CEL, DENS_CAB, DENS_TABELA } from '@/lib/densidade'
import { Indicadores } from '@/components/list/indicadores'
import {
  useFiltroColuna,
  BotaoFiltroColuna,
  LinhaFiltroColuna,
} from '@/components/list/filtro-coluna'
import { LoadErrorRow } from '@/components/list/load-error'
import { type FilterRow, matchOp, norm, colunaContem } from '@/lib/list-filter'
import {
  STATUS,
  fmt,
  humanDuration,
  pontualidadeDoProcesso,
  comQuem,
  relativoA,
  encerradoEm,
  type Inst,
} from '@/lib/processos-ui'
import { MenuDeAcoes } from '@/components/list/menu-de-acoes'

interface SortState {
  col: string
  dir: 'asc' | 'desc'
}

interface Col {
  key: string
  label: string
  align?: 'right'
  text: (i: Inst) => string
  sortVal?: (i: Inst) => string | number
  node: (i: Inst) => ReactNode
}
/* Linhas de altura fixa (PO, 22/11/2026): toda célula de duas partes usa o mesmo
   molde, sem quebra de texto. Na densidade alta são duas linhas; nas outras, uma só,
   com a segunda parte depois de um "·". O que não cabe termina em "…" e aparece
   inteiro ao passar o mouse. */
function Duas({ l1, l2, titulo }: { l1: ReactNode; l2: ReactNode; titulo?: string }) {
  return (
    <div className="celula-2l celula-fixa max-w-[28rem]" title={titulo}>
      <p className="truncate">{l1}</p>
      <p className="truncate text-[11px] text-muted-foreground">{l2}</p>
    </div>
  )
}

const COR_DO_TIPO: Record<string, string> = {
  CONTRATO: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  ADITIVO: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  DISTRATO: 'bg-orange-500/10 text-orange-700 dark:text-orange-300',
}

const TOM_DA_PONTUALIDADE: Record<'ok' | 'atencao' | 'atraso' | 'neutro', string> = {
  ok: 'text-emerald-700 dark:text-emerald-400',
  atencao: 'font-semibold text-amber-700 dark:text-amber-400',
  atraso: 'font-semibold text-red-600 dark:text-red-400',
  neutro: 'text-muted-foreground',
}

/** Coluna "Atividade atual" (PO, 22/11/2026): onde o processo está e com quem. Só
 *  existe enquanto ele corre; encerrado, devolve null e a célula mostra "—" (o
 *  desfecho está na Situação, e a data em "Encerrado em"). Sem "etapa N de M": o total
 *  conta as atividades já criadas, então dava sempre "N de N". */
function atividadeAtual(
  i: Inst,
): { l1: string; l2: string; cls?: string; icone?: ReactNode; dica?: string } | null {
  if (i.status === 'RUNNING' && i.bloqueio)
    return {
      l1: `Parado em ${i.currentStep || '—'}`,
      l2: 'nenhum caminho da escolha serviu — procure um administrador',
      cls: 'font-semibold text-amber-700 dark:text-amber-300',
      icone: <AlertTriangle className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />,
      dica: i.bloqueio.mensagem,
    }
  if (i.status === 'RUNNING' && i.aguardando?.length)
    return {
      l1:
        i.aguardando.length === 1
          ? '1 atividade em paralelo'
          : `${i.aguardando.length} atividades em paralelo`,
      l2: i.aguardando.join(' · '),
      dica: i.aguardando.join(' · '),
    }
  if (i.status === 'RUNNING')
    return {
      l1: i.currentStep || '—',
      l2:
        comQuem(i.currentWith) ||
        (i.currentRole ? `com o papel ${i.currentRole}` : 'aberta a quem pode executar'),
    }
  if (i.status === 'ERROR')
    return {
      l1: 'Erro numa etapa automática',
      l2: i.error || i.stepName || 'erro',
      cls: 'font-semibold text-red-700 dark:text-red-300',
      icone: <AlertTriangle className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />,
      dica: i.error ?? undefined,
    }
  return null
}

/** Dica do selo da Situação: o motivo do cancelamento mora aqui (e no Histórico). */
function dicaDaSituacao(i: Inst): string | undefined {
  if (i.status === 'CANCELLED')
    return [
      i.cancelledBy && `Cancelado por ${i.cancelledBy}`,
      `Motivo: ${i.cancelReason || 'não registrado'}`,
    ]
      .filter(Boolean)
      .join(' · ')
  if (i.status === 'COMPLETED') return `Durou ${humanDuration(i.durationMs)}`
  if (i.status === 'ENDED_INCOMPLETE') return 'As atividades acabaram sem passar pelo Fim'
  return undefined
}

const COLUNAS: Col[] = [
  {
    key: 'numero',
    label: 'Nº',
    text: (i) => (i.numero != null ? String(i.numero) : ''),
    sortVal: (i) => i.numero ?? 0,
    node: (i) => (
      <span className="font-mono text-xs tabular-nums text-muted-foreground">
        {i.numero != null ? `#${i.numero}` : '—'}
      </span>
    ),
  },
  {
    /* "Relativo a" (PO, 22/11/2026): o tipo do processo (Contrato, Aditivo,
       Encerramento) e o contrato. O tipo entra no texto da coluna, então o filtro da
       coluna também filtra por ele. */
    key: 'processo',
    label: 'Relativo a',
    text: (i) => {
      const r = relativoA(i)
      return [r.tipo, r.titulo, r.detalhe, i.processName].join(' · ')
    },
    sortVal: (i) => norm(relativoA(i).titulo),
    node: (i) => {
      const r = relativoA(i)
      return (
        <Duas
          titulo={`${r.tipo}: ${r.titulo} · ${r.detalhe}`}
          l1={
            <>
              <span
                className={cn(
                  'mr-1.5 rounded px-1.5 py-px text-[10.5px] font-bold',
                  COR_DO_TIPO[i.kind ?? 'CONTRATO'] ?? COR_DO_TIPO.CONTRATO,
                )}
              >
                {r.tipo}
              </span>
              <span className={r.semContrato ? 'text-muted-foreground' : 'font-medium'}>
                {r.titulo}
              </span>
            </>
          }
          l2={r.detalhe}
        />
      )
    },
  },
  {
    key: 'inicio',
    label: 'Início',
    text: (i) => fmt(i.startedAt),
    sortVal: (i) => new Date(i.startedAt).getTime(),
    node: (i) => (
      <span className="text-muted-foreground whitespace-nowrap">{fmt(i.startedAt)}</span>
    ),
  },
  {
    // prazo do PROCESSO (soma das atividades). Opcional: a Pontualidade já diz se está em dia.
    key: 'prevista',
    label: 'Data prevista',
    text: (i) => fmt(i.processDueAt),
    sortVal: (i) => (i.processDueAt ? new Date(i.processDueAt).getTime() : 0),
    node: (i) => (
      <span className="text-muted-foreground whitespace-nowrap">{fmt(i.processDueAt)}</span>
    ),
  },
  {
    key: 'etapa',
    label: 'Atividade atual',
    text: (i) => {
      const a = atividadeAtual(i)
      return a ? `${a.l1} · ${a.l2}` : ''
    },
    node: (i) => {
      const a = atividadeAtual(i)
      if (!a)
        return (
          <span
            className="text-muted-foreground"
            title="Processo encerrado: não há atividade em andamento"
          >
            —
          </span>
        )
      return (
        <Duas
          titulo={a.dica}
          l1={
            <span className={a.cls}>
              {a.icone}
              {a.l1}
            </span>
          }
          l2={a.l2}
        />
      )
    },
  },
  {
    // quando acabou: concluído, encerrado sem conclusão ou cancelado
    key: 'encerrado',
    label: 'Encerrado em',
    text: (i) => {
      const d = encerradoEm(i)
      return d ? fmt(d) : ''
    },
    sortVal: (i) => {
      const d = encerradoEm(i)
      return d ? new Date(d).getTime() : 0
    },
    node: (i) => {
      const d = encerradoEm(i)
      return <span className="text-muted-foreground whitespace-nowrap">{d ? fmt(d) : '—'}</span>
    },
  },
  {
    /* Só o estado, sem data (PO, 22/11/2026): a lista responde "está em dia?". A data
       fica na coluna opcional "Data prevista"; o vencimento da etapa, na caixa de Tarefas. */
    key: 'pontualidade',
    label: 'Pontualidade',
    text: (i) =>
      pontualidadeDoProcesso(i).texto + (i.returnCount > 0 ? ` · devolvido ${i.returnCount}×` : ''),
    sortVal: (i) => (i.processDueAt ? new Date(i.processDueAt).getTime() : Number.MAX_SAFE_INTEGER),
    node: (i) => {
      const p = pontualidadeDoProcesso(i)
      const Icone =
        p.tom === 'ok'
          ? CheckCircle2
          : p.tom === 'atraso'
            ? AlertTriangle
            : p.tom === 'atencao'
              ? Clock
              : i.status === 'CANCELLED'
                ? Ban
                : CircleSlash
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className={cn('inline-flex items-center gap-1', TOM_DA_PONTUALIDADE[p.tom])}>
            <Icone className="h-3 w-3" aria-hidden />
            {p.texto}
          </span>
          {/* prazo derivado NÃO conta devoluções → é otimista; o selo ressalva o número */}
          {i.returnCount > 0 && (
            <span
              title="Processo devolvido — o prazo derivado não conta as reaberturas"
              className="inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300"
            >
              <Undo2 className="h-2.5 w-2.5" />
              {i.returnCount}×
            </span>
          )}
        </span>
      )
    },
  },
  {
    key: 'iniciadoPor',
    label: 'Iniciado por',
    text: (i) => i.startedBy || '—',
    node: (i) => <span className="text-muted-foreground">{i.startedBy || '—'}</span>,
  },
  {
    /* "Parado" mora AQUI: a coluna de etapa vem escondida por padrão, e ali o processo
       parado numa escolha sem caminho ficava igual a um "Em andamento" qualquer. */
    key: 'situacao',
    label: 'Situação',
    text: (i) =>
      i.status === 'RUNNING' && i.bloqueio ? 'Parado' : (STATUS[i.status]?.label ?? i.status),
    node: (i) =>
      i.status === 'RUNNING' && i.bloqueio ? (
        <span
          title={i.bloqueio.mensagem}
          className={cn(
            SELO,
            'whitespace-nowrap bg-amber-500/10 text-amber-700 dark:text-amber-300',
          )}
        >
          <AlertTriangle className="h-3 w-3" />
          Parado
        </span>
      ) : (
        (() => {
          const st = STATUS[i.status] ?? STATUS.RUNNING
          return (
            <span title={dicaDaSituacao(i)} className={cn(SELO, 'whitespace-nowrap', st.cls)}>
              <st.icon className="h-3 w-3" />
              {st.label}
            </span>
          )
        })()
      ),
  },
]
/* Ordem da tabela: o que se procura (contrato) e onde está (atividade atual) primeiro.
   Cada coluna responde uma pergunta: onde está, está em dia, em que estado, quando acabou. */
const ORDEM = [
  'numero',
  'processo',
  'etapa',
  'pontualidade',
  'situacao',
  'encerrado',
  'prevista',
  'inicio',
  'iniciadoPor',
]
const COLS: Col[] = ORDEM.map((k) => COLUNAS.find((c) => c.key === k)).filter((c): c is Col => !!c)

/* v2: a disposição padrão das colunas mudou (Nº · Processo · Início · Data prevista ·
   Pontualidade · Iniciado por · Situação). A chave é versionada porque a preferência
   antiga guardada no navegador venceria o novo padrão — e o usuário veria a tela
   velha sem saber por quê. */
const HIDDEN_KEY = 'nxt:cols:processos:hidden:v6'
/* "Etapa atual / conclusão" sai da visão padrão (ordem de colunas definida pelo PO),
   mas continua disponível em Configurações — é onde aparecem o vencimento da etapa
   corrente, a causa do erro e o motivo do cancelamento. */
/* v3 (auditoria de UX, 22/11/2026): a atividade atual (etapa e com quem) volta à visão
   padrão, e "Início" e "Iniciado por" passam para Configurações da lista.
   v6: "Agora" vira "Atividade atual" e entra "Encerrado em", visível por padrão. */
const HIDDEN_DEFAULT = ['inicio', 'iniciadoPor', 'prevista']

export default function ProcessosPage() {
  const ws = useWorkspace()
  const { views, saveView, deleteView } = useViews('processos')
  const [rows, setRows] = useState<Inst[] | null>(null)

  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortState | null>({ col: 'inicio', dir: 'desc' })
  const [filters, setFilters] = useState<FilterRow[]>([])
  const [logic, setLogic] = useState<'AND' | 'OR'>('AND')
  const [activeViewId, setActiveViewId] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [hidden, setHidden] = useState<Set<string>>(new Set(HIDDEN_DEFAULT))
  const [showConfig, setShowConfig] = useState(false)
  const configRef = useRef<HTMLDivElement>(null)
  const mounted = useRef(false)

  /* Falha de carga ≠ lista vazia (ver components/list/load-error.tsx). Num refresh
     que falha, as linhas já carregadas ficam de pé — dado velho é melhor que sumiço. */
  const [erroCarga, setErroCarga] = useState(false)
  /** janela de cancelar/reabrir aberta pelo menu "⋯" de uma linha */
  const [dialogo, setDialogo] = useState<{ tipo: 'cancelar' | 'reabrir'; inst: Inst } | null>(null)
  const load = useCallback(async () => {
    const insts = await apiJson<Inst[]>('/api/instances')
    if (insts) {
      setRows(insts)
      setErroCarga(false)
    } else {
      setErroCarga(true)
      setRows((atual) => atual ?? [])
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])
  /* Tempo real: esta lista não recarregava com nada — processo iniciado, concluído ou
     cancelado (por qualquer pessoa) só aparecia ao reabrir a tela. */
  useAoVivo(() => {
    void load()
  })

  useEffect(() => {
    mounted.current = true
    try {
      const raw = localStorage.getItem(HIDDEN_KEY)
      if (raw) setHidden(new Set(JSON.parse(raw)))
    } catch {
      /* localStorage indisponível (navegação privada, cota cheia): segue sem a preferência */
    }
  }, [])
  useEffect(() => {
    if (mounted.current)
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden]))
      } catch {
        /* localStorage indisponível (navegação privada, cota cheia): segue sem a preferência */
      }
  }, [hidden])
  useEffect(() => {
    setPage(1)
  }, [search, filters, sort, logic, pageSize])
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (configRef.current && !configRef.current.contains(e.target as Node)) setShowConfig(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  /** Abre a instância como ABA na área de trabalho (padrão MDI da casa). */
  const openDetail = (inst: Inst) =>
    ws.open({
      id: `process-instance:${inst.id}`,
      kind: 'process-instance',
      mode: 'detail',
      label: inst.numero != null ? `Processo #${inst.numero}` : 'Processo',
      data: inst,
    })

  const visibleCols = useMemo(() => COLS.filter((c) => !hidden.has(c.key)), [hidden])
  /* Filtro rápido por situação, acionado pelos cards de resumo. Separado dos
     `filters` avançados de propósito: é um atalho de um clique, não uma regra salva. */
  const [statusFiltro, setStatusFiltro] = useState<string | null>(null)
  const filtroCol = useFiltroColuna('processos')
  useEffect(() => {
    setPage(1)
  }, [statusFiltro, filtroCol.ativos])
  const all = useMemo(() => rows ?? [], [rows])
  const stats = useMemo(
    () => ({
      total: all.length,
      running: all.filter((i) => i.status === 'RUNNING').length,
      completed: all.filter((i) => i.status === 'COMPLETED').length,
      overdue: all.filter((i) => i.processOverdue).length,
      /* Processo parado numa etapa automática. A linha já mostrava o estado, mas não
       havia contagem — e sem contagem ninguém repara: o processo trava e a primeira
       notícia é alguém perguntando "cadê meu contrato?". */
      errored: all.filter((i) => i.status === 'ERROR').length,
      /* Encerrados SEM passar pelo fim: sem card, some no meio do total e ninguém
       descobre que o desenho do processo tem um ramo que não termina. */
      semConclusao: all.filter((i) => i.status === 'ENDED_INCOMPLETE').length,
    }),
    [all],
  )

  const filtered = useMemo(() => {
    const q = norm(search)
    const active = filters.filter((f) => f.value.trim())
    return all.filter((i) => {
      /* "ATRASADO" não é status: é o processo vencido no prazo (qualquer situação) */
      if (
        statusFiltro === 'ATRASADO' ? !i.processOverdue : statusFiltro && i.status !== statusFiltro
      )
        return false
      if (
        filtroCol.ativos.length &&
        !filtroCol.ativos.every((f) => {
          const c = COLS.find((x) => x.key === f.col)
          return c ? colunaContem(c.text(i), f.value) : true
        })
      )
        return false
      if (q && !COLS.some((c) => norm(c.text(i)).includes(q))) return false
      if (!active.length) return true
      const res = active.map((f) => {
        const col = COLS.find((c) => c.key === f.col)
        return col ? matchOp(col.text(i), f.op, f.value) : true
      })
      return logic === 'AND' ? res.every(Boolean) : res.some(Boolean)
    })
  }, [all, search, filters, logic, statusFiltro, filtroCol.ativos])

  const sorted = useMemo(() => {
    if (!sort) return filtered
    const col = COLS.find((c) => c.key === sort.col)
    if (!col) return filtered
    const val = (i: Inst) => (col.sortVal ? col.sortVal(i) : norm(col.text(i)))
    return [...filtered].sort((a, b) => {
      const va = val(a),
        vb = val(b)
      const cmp =
        typeof va === 'number' && typeof vb === 'number'
          ? va - vb
          : String(va).localeCompare(String(vb), 'pt-BR')
      return sort.dir === 'asc' ? cmp : -cmp
    })
  }, [filtered, sort])

  const pageRows = sorted.slice(
    (Math.min(page, Math.max(1, Math.ceil(sorted.length / pageSize))) - 1) * pageSize,
    Math.min(page, Math.max(1, Math.ceil(sorted.length / pageSize))) * pageSize,
  )
  const handleSort = (col: string) =>
    setSort((p) =>
      !p || p.col !== col ? { col, dir: 'asc' } : p.dir === 'asc' ? { col, dir: 'desc' } : null,
    )

  const selectView = (id: string | null) => {
    setActiveViewId(id)
    if (!id) {
      setSort({ col: 'inicio', dir: 'desc' })
      setFilters([])
      setLogic('AND')
    } else {
      const v = views.find((v) => v.id === id)
      if (!v) return
      setSort(v.sort)
      setFilters(v.filters)
      setLogic(v.logic)
    }
  }
  const onSaveView = (name: string) => {
    const v = saveView(name, { sort, filters: filters.filter((f) => f.value.trim()), logic })
    setActiveViewId(v.id)
  }
  const onDeleteView = (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    deleteView(id)
    if (activeViewId === id) selectView(null)
  }

  const handleExport = async () => {
    await exportExcel({
      fileName: 'processos',
      sheet: 'Processos',
      title: `Acompanhamento de processos — ${views.find((v) => v.id === activeViewId)?.name ?? 'Todos'}`,
      columns: visibleCols.map((c) => ({ header: c.label, align: c.align })),
      rows: sorted.map((i) => visibleCols.map((c) => c.text(i))),
    })
  }

  const configSlot = (
    <>
      <BotaoFiltroColuna ligado={filtroCol.ligado} onClick={filtroCol.alternar} />
      <div ref={configRef} className="relative">
        <button
          onClick={() => setShowConfig((v) => !v)}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        >
          <Settings2 className="h-3.5 w-3.5" />
          Configurações
        </button>
        {showConfig && (
          <div className="glass absolute right-0 top-full mt-1.5 z-50 w-56 rounded-xl p-1.5">
            <p className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
              Colunas visíveis
            </p>
            {COLS.map((c) => (
              <label
                key={c.key}
                className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-muted cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={!hidden.has(c.key)}
                  onChange={(e) =>
                    setHidden((prev) => {
                      const n = new Set(prev)
                      if (e.target.checked) n.delete(c.key)
                      else n.add(c.key)
                      return n
                    })
                  }
                  className="h-3.5 w-3.5 accent-primary"
                />
                <span className="text-xs">{c.label}</span>
              </label>
            ))}
            {hidden.size > 0 && (
              <button
                onClick={() => setHidden(new Set())}
                className="mt-1 w-full text-left px-2 py-1.5 text-[11px] text-primary hover:bg-muted rounded-md"
              >
                Mostrar todas
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-semibold tracking-tight">Processos</h1>
          <p className="text-[11px] text-muted-foreground">
            Acompanhamento das execuções — em andamento e concluídas
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StartProcessButton />
          <Button variant="outline" size="sm" onClick={load} title="Recarregar">
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Clicar filtra: o card responde "quantos?" e a próxima pergunta é sempre "quais?". */}
      <Indicadores
        className="grid-cols-2 sm:grid-cols-6"
        ativo={statusFiltro}
        onSelect={setStatusFiltro}
        itens={[
          { label: 'Total', valor: stats.total, cls: 'text-foreground', filtro: null },
          {
            label: 'Em andamento',
            valor: stats.running,
            cls: 'text-sky-600 dark:text-sky-400',
            filtro: 'RUNNING',
          },
          {
            label: 'Concluídos',
            valor: stats.completed,
            cls: 'text-emerald-600 dark:text-emerald-400',
            filtro: 'COMPLETED',
          },
          {
            label: 'Atrasados',
            valor: stats.overdue,
            cls: 'text-amber-600 dark:text-amber-400',
            filtro: 'ATRASADO',
          },
          {
            label: 'Com erro',
            valor: stats.errored,
            cls: 'text-red-600 dark:text-red-400',
            filtro: 'ERROR',
            alerta: stats.errored > 0,
          },
          {
            label: 'Sem conclusão',
            valor: stats.semConclusao,
            cls: 'text-amber-600 dark:text-amber-400',
            filtro: 'ENDED_INCOMPLETE',
          },
        ]}
      />

      <ListToolbar
        search={search}
        onSearch={setSearch}
        columns={COLS.map((c) => ({ key: c.key, label: c.label }))}
        filters={filters}
        onFiltersChange={setFilters}
        logic={logic}
        onLogicChange={setLogic}
        views={views}
        activeViewId={activeViewId}
        onSelectView={selectView}
        onSaveView={onSaveView}
        onDeleteView={onDeleteView}
        onExport={() => {
          void handleExport()
        }}
        exportDisabled={sorted.length === 0}
        configSlot={configSlot}
        filteredCount={sorted.length}
        totalCount={all.length}
      />

      <div className="rounded-xl border bg-card shadow-sm flex-1 min-h-0 flex flex-col overflow-clip">
        <div className="overflow-auto rolagem-visivel flex-1 min-h-0">
          <table className={cn('min-w-full', DENS_TABELA)}>
            <thead className="sticky top-0 z-20">
              <tr className="border-b">
                {visibleCols.map((col) => (
                  <th
                    key={col.key}
                    className={cn(
                      'text-left ' +
                        DENS_CAB +
                        ' font-medium text-muted-foreground select-none whitespace-nowrap bg-muted',
                      col.align === 'right' && 'text-right',
                    )}
                  >
                    <button
                      onClick={() => handleSort(col.key)}
                      className="group inline-flex items-center hover:text-foreground transition-colors"
                    >
                      {col.label}
                      {!sort || sort.col !== col.key ? (
                        <ChevronsUpDown className="h-3 w-3 ml-1 opacity-30 group-hover:opacity-70 transition-opacity" />
                      ) : sort.dir === 'asc' ? (
                        <ArrowUp className="h-3 w-3 ml-1 text-primary" />
                      ) : (
                        <ArrowDown className="h-3 w-3 ml-1 text-primary" />
                      )}
                    </button>
                  </th>
                ))}
                {/* Ações fica FORA do sistema de colunas: não é dado (não filtra, não
                    ordena, não exporta) e não deve aparecer em "Colunas visíveis". */}
                <th
                  className={cn(
                    'sticky right-0 z-10 w-0 bg-muted text-right font-medium text-muted-foreground',
                    DENS_CAB,
                  )}
                >
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
              {filtroCol.ligado && (
                <LinhaFiltroColuna
                  colunas={visibleCols}
                  valores={filtroCol.valores}
                  onChange={filtroCol.mudar}
                  sobra={1}
                />
              )}
            </thead>
            <tbody>
              {rows === null ? (
                <tr>
                  <td
                    colSpan={visibleCols.length}
                    className="px-3 py-10 text-center text-xs text-muted-foreground"
                  >
                    <Loader2 className="h-4 w-4 animate-spin inline mr-2" />
                    Carregando…
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                erroCarga ? (
                  <LoadErrorRow colSpan={visibleCols.length} onRetry={() => void load()} />
                ) : (
                  <tr>
                    <td
                      colSpan={visibleCols.length}
                      className="px-3 py-8 text-center text-xs text-muted-foreground"
                    >
                      {all.length === 0
                        ? 'Nenhum processo iniciado.'
                        : 'Nenhum processo encontrado com os filtros aplicados.'}
                    </td>
                  </tr>
                )
              ) : (
                pageRows.map((i) => (
                  <tr
                    key={i.id}
                    className="border-b last:border-0 hover:bg-muted/30 transition-colors cursor-pointer"
                    onClick={() => openDetail(i)}
                  >
                    {visibleCols.map((col) => (
                      <td
                        key={col.key}
                        className={cn(
                          DENS_CEL,
                          'align-middle',
                          col.align === 'right' && 'text-right',
                        )}
                      >
                        {col.node(i)}
                      </td>
                    ))}
                    {/* Ações fixas à direita (PO, 22/11/2026): a tabela rola por baixo e o menu
                      continua à vista em qualquer largura, com ou sem o menu lateral. */}
                    <td
                      className={cn(
                        DENS_CEL,
                        'sticky right-0 z-10 align-middle whitespace-nowrap bg-card text-right shadow-[-6px_0_8px_-6px_rgb(0_0_0/0.15)]',
                      )}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(i.status === 'RUNNING' ||
                        i.status === 'ERROR' ||
                        i.status === 'CANCELLED') && (
                        <MenuDeAcoes
                          rotulo={`Ações do processo #${i.numero ?? ''}`}
                          acoes={
                            i.status === 'CANCELLED'
                              ? /* cancelar por engano acontece; sem isto, a saída seria recomeçar o processo do zero */
                                [
                                  {
                                    rotulo: 'Desfazer cancelamento…',
                                    onClick: () => setDialogo({ tipo: 'reabrir', inst: i }),
                                  },
                                ]
                              : [
                                  {
                                    rotulo: 'Cancelar processo…',
                                    onClick: () => setDialogo({ tipo: 'cancelar', inst: i }),
                                    perigo: true,
                                  },
                                ]
                          }
                        />
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={page}
          pageSize={pageSize}
          total={sorted.length}
          onPage={setPage}
          onPageSize={setPageSize}
          rotulo={['processo', 'processos']}
        />
        {dialogo?.tipo === 'cancelar' && (
          <CancelInstanceButton
            instanceId={dialogo.inst.id}
            processName={dialogo.inst.processName}
            onCancelled={() => {
              setDialogo(null)
              void load()
            }}
            controle={{ aberto: true, fechar: () => setDialogo(null) }}
          />
        )}
        {dialogo?.tipo === 'reabrir' && (
          <UncancelInstanceButton
            instanceId={dialogo.inst.id}
            processName={dialogo.inst.processName}
            onDone={() => {
              setDialogo(null)
              void load()
            }}
            controle={{ aberto: true, fechar: () => setDialogo(null) }}
          />
        )}
      </div>
    </div>
  )
}
