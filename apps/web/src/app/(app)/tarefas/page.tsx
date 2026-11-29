'use client'

import { useEffect, useState, useCallback, useMemo } from 'react'
import { Loader2, RefreshCw, AlertTriangle, X, CheckCircle2, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadErrorBlock } from '@/components/list/load-error'
import { apiJson } from '@/lib/http'
import { useAoVivo } from '@/lib/realtime'
import { Indicadores } from '@/components/list/indicadores'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/contexts/workspace-context'
import {
  dueInfo,
  kindMeta,
  COLUMNS,
  DUE_CHIP,
  type Task,
  type Grp,
  valorCurto,
} from '@/lib/tasks-ui'

export default function TarefasPage() {
  const ws = useWorkspace()
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [notice, setNotice] = useState<{ msg: string; tom: 'aviso' | 'sucesso' } | null>(null)

  /* Falha de carga ≠ caixa vazia — sem isto, API fora do ar viraria "Nenhuma tarefa aguardando você",
     o pior falso-negativo possível numa caixa de trabalho (load-error.tsx). */
  const [erroCarga, setErroCarga] = useState(false)
  const load = useCallback(async () => {
    const data = await apiJson<Task[]>('/api/instances/tasks')
    if (data) {
      setTasks(data)
      setErroCarga(false)
    } else {
      setErroCarga(true)
      setTasks((atual) => atual ?? [])
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  /* Tempo real: a execução acontece numa ABA e, ao concluir ou devolver, o host dispara
     'nxt:workspace:refresh' — o useAoVivo escuta esse evento E as gravações de outras
     pessoas, então uma tarefa nova atribuída a mim aparece na caixa sem recarregar. */
  useAoVivo(() => {
    void load()
  })

  // Um erro da etapa automática seguinte chega por 'nxt:tasks:notice'.
  useEffect(() => {
    const onNotice = (e: Event) => {
      const d = (e as CustomEvent<{ msg: string; tom: 'aviso' | 'sucesso' } | string>).detail
      if (!d) return setNotice(null)
      setNotice(typeof d === 'string' ? { msg: d, tom: 'aviso' } : d)
      /* Confirmação de sucesso se recolhe sozinha: ela fecha o ciclo e sai de cena.
         Aviso de FALHA fica até a pessoa dispensar — quem precisa agir não pode
         perder a mensagem por não estar olhando. */
      if (typeof d !== 'string' && d.tom === 'sucesso') setTimeout(() => setNotice(null), 6000)
    }
    window.addEventListener('nxt:tasks:notice', onNotice as EventListener)
    return () => window.removeEventListener('nxt:tasks:notice', onNotice as EventListener)
  }, [])

  /** Abre a tarefa como documento na área de trabalho (padrão MDI da casa). */
  const openTask = (t: Task) =>
    ws.open({
      id: `task:${t.id}`,
      kind: 'task',
      mode: 'detail',
      label: t.name || t.nodeId,
      data: t,
    })

  const stats = useMemo(() => {
    const r = tasks ?? []
    let crit = 0,
      warn = 0
    r.forEach((t) => {
      const g = dueInfo(t.dueAt).grp
      if (g === 'crit') crit++
      else if (g === 'warn') warn++
    })
    return { total: r.length, crit, warn }
  }, [tasks])

  const [grupoFiltro, setGrupoFiltro] = useState<string | null>(null)
  const colunasVisiveis = COLUMNS.filter((c) => !grupoFiltro || c.key === grupoFiltro)

  const byGroup = useMemo(() => {
    const g: Record<Grp, Task[]> = { crit: [], warn: [], week: [] }
    ;(tasks ?? []).forEach((t) => g[dueInfo(t.dueAt).grp].push(t))
    return g
  }, [tasks])

  return (
    <div className="flex h-full flex-col gap-3">
      {/* header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold tracking-tight">Tarefas</h1>
          <p className="text-[11px] text-muted-foreground">Suas tarefas, priorizadas por prazo</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} title="Recarregar">
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* cards de resumo (padrão das listas) */}
      {/* clicar num indicador mostra só a coluna dele no quadro */}
      <Indicadores
        className="grid-cols-2 sm:grid-cols-4"
        ativo={grupoFiltro}
        onSelect={setGrupoFiltro}
        itens={[
          { label: 'Total', valor: stats.total, cls: 'text-foreground', filtro: null },
          {
            label: 'Atrasadas',
            valor: stats.crit,
            cls: 'text-red-600 dark:text-red-400',
            filtro: 'crit',
          },
          {
            label: 'Vencem hoje',
            valor: stats.warn,
            cls: 'text-amber-600 dark:text-amber-400',
            filtro: 'warn',
          },
          { label: 'Próximas', valor: byGroup.week.length, cls: 'text-primary', filtro: 'week' },
        ]}
      />

      {notice && (
        <div
          className={cn(
            'flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px]',
            notice.tom === 'sucesso'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
          )}
        >
          {notice.tom === 'sucesso' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span className="flex-1">{notice.msg}</span>
          <button
            onClick={() => setNotice(null)}
            className="shrink-0 hover:opacity-70"
            title="Dispensar"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* board */}
      {tasks === null ? (
        <div className="flex items-center justify-center py-16 text-xs text-muted-foreground xl:flex-1">
          <Loader2 className="h-4 w-4 animate-spin mr-2" /> Carregando…
        </div>
      ) : tasks.length === 0 ? (
        <div
          className={cn(
            'rounded-xl border bg-card shadow-sm xl:flex-1 xl:min-h-0',
            erroCarga && 'flex items-center justify-center',
          )}
        >
          {erroCarga ? (
            <LoadErrorBlock onRetry={() => void load()} />
          ) : (
            <p className="px-3 py-8 text-center text-xs text-muted-foreground">
              Nenhuma tarefa aguardando você.
            </p>
          )}
        </div>
      ) : (
        <div
          className={cn(
            'grid grid-cols-1 gap-3 items-start xl:grid-rows-1 xl:items-stretch xl:flex-1 xl:min-h-0',
            colunasVisiveis.length > 1 && 'sm:grid-cols-2 xl:grid-cols-3',
          )}
        >
          {colunasVisiveis.map((col) => {
            const items = byGroup[col.key]
            return (
              <div
                key={col.key}
                className="rounded-xl border bg-muted/30 p-2.5 flex flex-col gap-2 min-h-[120px] xl:min-h-0"
              >
                <div className="flex items-center gap-2 px-1 pt-1 pb-0.5 shrink-0">
                  <span className={cn('h-2 w-2 rounded-full', col.dot)} />
                  <span className="text-sm font-semibold">{col.label}</span>
                  <span className="ml-auto text-[11px] text-muted-foreground bg-card border rounded-md px-1.5 py-0.5 tabular-nums">
                    {items.length}
                  </span>
                </div>
                {/* Rola em qualquer largura — não só em telas grandes — e com a barra
                    VISÍVEL: sem ela o último cartão fica cortado na borda e nada indica
                    que há mais tarefas embaixo. */}
                <div className="rolagem-visivel flex max-h-[60vh] flex-col gap-[var(--cartao-gap)] overflow-y-auto pr-1.5 xl:max-h-none xl:flex-1 xl:min-h-0">
                  {items.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground/60 text-center py-3">vazio</p>
                  ) : (
                    items.map((t) => {
                      const info = dueInfo(t.dueAt)
                      const m = kindMeta(t.instance?.processDefinition?.kind)
                      return (
                        <button
                          key={t.id}
                          onClick={() => openTask(t)}
                          /* `shrink-0` é o que faz a coluna ROLAR em vez de espremer: num
                         contêiner flex-column, o item encolhe por padrão (flex-shrink:1),
                         e o cartão vinha sendo esmagado de 90px para 29px — com o texto
                         cortado e o rodapé fora da caixa. Nenhum ajuste de fonte ou de
                         clamp resolveria: o problema nunca esteve no texto. */
                          /* Densidade: o corte é no AR, nunca no texto. O cartão tinha 39%
                         da altura em espaçamento, e a linha do título media 24px só
                         porque o ícone media 24px — o texto ocupa 16. Reduzir fonte
                         economizaria pouco e custaria legibilidade numa tela de uso
                         diário; reduzir folga economiza o mesmo e não custa nada. */
                          className="group relative shrink-0 text-left w-full bg-card border rounded-lg p-[var(--cartao-pad)] pl-[calc(var(--cartao-pad)+0.125rem)] shadow-sm overflow-hidden transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md hover:border-primary/30"
                        >
                          <span
                            className={cn(
                              'absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full',
                              col.rail,
                            )}
                          />
                          {/* `items-start` + quebra livre: o nome da tarefa é o dado
                          principal do cartão e não pode ser o primeiro a ser cortado.
                          O cartão cresce; a coluna é que rola. */}
                          <div className="flex items-start gap-2 mb-1">
                            <span
                              className={cn(
                                'flex h-5 w-5 items-center justify-center rounded-md shrink-0',
                                m.cls,
                              )}
                            >
                              <m.Icon className="h-3 w-3" />
                            </span>
                            <span className="text-[12.5px] font-medium leading-snug break-words min-w-0">
                              {t.name || t.nodeId}
                            </span>
                          </div>
                          {/* Sobre o que é a tarefa: sem isto, duas tarefas do mesmo prazo
                          chegam com o mesmo peso — a de R$ 4 mil e a de R$ 400 mil. */}
                          {t.assunto && (
                            /* Sempre o mesmo formato: "número — título", e a contraparte externa
                           depois, quando houver (antes alternava entre um e outro). */
                            <p
                              className="mb-1 text-[10.5px] leading-snug text-foreground/80 break-words"
                              title={t.assunto.titulo}
                            >
                              {t.assunto.titulo}
                              {t.assunto.contraparte &&
                                t.assunto.contraparte !== t.assunto.titulo && (
                                  <span className="text-muted-foreground">
                                    {' '}
                                    · {t.assunto.contraparte}
                                  </span>
                                )}
                              {valorCurto(t.assunto.valor, t.assunto.moeda) && (
                                <span className="ml-1.5 font-semibold tabular-nums">
                                  {valorCurto(t.assunto.valor, t.assunto.moeda)}
                                </span>
                              )}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span
                              className={cn(
                                'text-[10px] font-semibold px-1.5 py-0.5 rounded-md whitespace-nowrap tabular-nums',
                                DUE_CHIP[info.grp],
                              )}
                            >
                              {info.label}
                            </span>
                            {/* caiu com os administradores porque ninguém ocupa o papel no contrato */}
                            {t.semExecutor && (
                              <span
                                title={t.executorNota ?? undefined}
                                className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-md whitespace-nowrap border border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300"
                              >
                                <AlertTriangle className="h-2.5 w-2.5" aria-hidden />
                                Sem executor
                              </span>
                            )}
                            {t.instance?.numero != null && (
                              <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                                #{t.instance.numero}
                              </span>
                            )}
                            <span className="text-[10.5px] text-muted-foreground break-words min-w-0 flex-1">
                              {t.instance?.processDefinition?.name || 'Processo'}
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/40 shrink-0 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
                          </div>
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* rodapé: contagem (a densidade fica no menu do usuário) */}
      {tasks !== null && tasks.length > 0 && (
        <div className="flex items-center gap-3 shrink-0 text-[11px] text-muted-foreground">
          <span className="font-semibold text-foreground tabular-nums">
            {tasks.length} {tasks.length === 1 ? 'tarefa' : 'tarefas'}
          </span>
        </div>
      )}
    </div>
  )
}
