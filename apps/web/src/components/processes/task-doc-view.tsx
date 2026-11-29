'use client'

/* Documento de EXECUÇÃO de uma tarefa, aberto como ABA na área de trabalho global
   (MDI) — substitui o antigo drawer lateral de /tarefas. Standalone (o host o
   renderiza) porque Next.js proíbe exportar componentes de um page.tsx de rota. */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, ArrowRight, Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DynamicForm } from '@/components/modules/dynamic-form'
import { WorkflowScreenTask, type GravarTelas } from '@/components/processes/workflow-screen-task'
import { ProcessTrail } from '@/components/processes/process-trail'
import { ActivityHeader } from '@/components/processes/activity-header'
import { ReturnTaskButton, type ReturnTarget } from '@/components/processes/return-task-button'
import { DelegateTaskButton } from '@/components/processes/delegate-task-button'
import { apiFetch, apiJson } from '@/lib/http'
import { NoticeDialog } from '@/components/ui/confirm-dialog'
import { screenIdVar, screenEntityFromVars, screenBloqueio } from '@/lib/screen-task'
import { cn } from '@/lib/utils'
import {
  kindMeta,
  dueInfo,
  DUE_CHIP,
  proximaPeloDesenho,
  type Task,
  type TimelineTask,
  type InstanceContext,
} from '@/lib/tasks-ui'
import type { StepFormSchema } from '@nxt/types'

const FORM_ID = 'task-advance-form'

/** onDone: concluída/devolvida → o host fecha a aba e recarrega o board.
 *  onNotice: mensagem a exibir no board. O tom importa: a aba FECHA ao concluir, então
 *  esta é a única confirmação que a pessoa recebe — sem ela, o trabalho some da tela e
 *  resta abrir Processos para conferir se de fato avançou. */
export function TaskDocView({
  task,
  onDone,
  onNotice,
}: {
  task: Task
  onDone: () => void
  onNotice?: (msg: string, tom?: 'aviso' | 'sucesso') => void
}) {
  const [step, setStep] = useState<StepFormSchema | null>(null)
  const [timeline, setTimeline] = useState<TimelineTask[]>([])
  const [grafo, setGrafo] = useState<InstanceContext['graph']>(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /* Escolha sem caminho (PO, 04/10/2026): a conclusão foi RECUSADA — popup, não rodapé */
  const [semCaminho, setSemCaminho] = useState<string | null>(null)
  /* Campos obrigatórios da tela em branco (PO, 09/11/2026): a conclusão foi recusada */
  const [faltantes, setFaltantes] = useState<string[] | null>(null)
  const [returnTargets, setReturnTargets] = useState<ReturnTarget[] | null>(null)
  /* a recusa veio da ATIVAÇÃO ao concluir (a etapa ativa o contrato), não da tela */
  const [ativacao, setAtivacao] = useState(false)
  // id da entidade criada/editada por uma tarefa dirigida por Tela (para o "Avançar")
  const [entityId, setEntityIdState] = useState<string | null>(null)
  /* o Concluir lê o id logo depois de gravar (a criação pode acontecer nesse instante) */
  const entityIdRef = useRef<string | null>(null)
  const setEntityId = (id: string | null) => {
    entityIdRef.current = id
    setEntityIdState(id)
  }
  /* As telas gravam sozinhas (PO, 22/11/2026); o Concluir grava o que ainda estiver pendente
     antes de concluir, e uma recusa por obrigatório abre a tela com pendência. */
  const gravarTelas = useRef<GravarTelas | null>(null)
  const registrarGravacao = useCallback((g: GravarTelas) => {
    gravarTelas.current = g
  }, [])
  const [revelar, setRevelar] = useState(0)

  const isScreen = !!step?.screenRef
  const idVar = screenIdVar(step ?? {})

  useEffect(() => {
    let cancel = false
    setLoading(true)
    void (async () => {
      try {
        const ctx = await apiJson<InstanceContext>(`/api/instances/${task.instanceId}`)
        if (cancel) return
        const fs = ctx?.instance?.processDefinition?.formSchema
        const found = fs?.steps?.find((s) => s.stepId === task.nodeId)
        /* O que ESTA tarefa já gravou (contrato salvo e ainda não concluído) vale por
           cima das variáveis: sem isso, reabrir a aba mostrava o formulário vazio. */
        const salvo = ctx?.pendingTasks?.find((t) => t.id === task.id)?.data ?? {}
        const vars = { ...(ctx?.state?.variables ?? {}), ...salvo }
        setTimeline(ctx?.instance?.tasks ?? [])
        setGrafo(ctx?.graph ?? null)
        setStep(found ?? { stepId: task.nodeId, stepName: task.name || task.nodeId, fields: [] })
        /* Recupera o id da entidade-alvo da variável do processo → "Avançar" liberado
           (regra em screen-task.ts, compartilhada com o runner do "Novo processo"). */
        if (found?.screenRef) {
          const eid = screenEntityFromVars(found, vars)
          if (eid) setEntityId(eid)
        }
      } finally {
        if (!cancel) setLoading(false)
      }
    })()
    return () => {
      cancel = true
    }
  }, [task.id, task.instanceId, task.nodeId, task.name])

  // alvos de devolução (decide se o "Retroceder" aparece — item 4)
  useEffect(() => {
    let cancel = false
    void (async () => {
      const t = await apiJson<ReturnTarget[]>(
        `/api/instances/tasks/${task.id}/return-targets`,
      ).catch(() => [])
      if (!cancel) setReturnTargets(t ?? [])
    })()
    return () => {
      cancel = true
    }
  }, [task.id])

  /** Conclui a tarefa (Avançar) com os dados coletados. */
  const complete = async (data: Record<string, unknown>) => {
    setSubmitting(true)
    setError(null)
    try {
      const res = await apiFetch(`/api/instances/tasks/${task.id}/complete`, {
        method: 'PATCH',
        body: JSON.stringify({ data }),
      })
      if (!res.ok) {
        const e = await res.json().catch(() => null)
        if (e?.code === 'SEM_CAMINHO') {
          setSemCaminho(String(e.message))
          return
        }
        if (e?.code === 'CAMPOS_OBRIGATORIOS') {
          setFaltantes((e.campos as { campo: string }[]).map((c) => c.campo))
          setAtivacao(/ativar/i.test(String(e.message ?? '')))
          setRevelar((x) => x + 1)
          return
        }
        setError(e?.message || 'Não foi possível avançar a tarefa.')
        return
      }
      const result = await res.json().catch(() => null)
      if (result?.errored) {
        onNotice?.(
          `A etapa automática falhou e o processo foi interrompido: ${result.errored}`,
          'aviso',
        )
      } else {
        /* Diz o que ACONTECEU, não o que o desenho prevê: com frentes em paralelo, concluir
           pode só deixar o processo esperando as outras — "seguiu para" seria mentira. */
        const numero = task.instance?.numero != null ? `#${task.instance.numero}` : 'O processo'
        const pendentes: Array<{ name?: string | null }> = Array.isArray(result?.tasks)
          ? result.tasks
          : []
        onNotice?.(
          result?.completed
            ? `Tarefa concluída — ${numero} foi concluído.`
            : proxima && pendentes.some((t) => t.name === proxima)
              ? `Tarefa concluída — ${numero} seguiu para ${proxima}.`
              : pendentes.length
                ? `Tarefa concluída — ${numero} avançou e aguarda as outras frentes.`
                : `Tarefa concluída — ${numero} avançou.`,
          'sucesso',
        )
      }
      onDone()
    } finally {
      setSubmitting(false)
    }
  }

  // "Avançar" para tarefa dirigida por Tela: leva o id da entidade. Exige a entidade
  // salva (decisão do PO) — sem id, o processo seguiria sem referência à entidade.
  const advanceScreen = async () => {
    setSubmitting(true)
    setError(null)
    const gravou = await (gravarTelas.current?.() ?? Promise.resolve(true)).catch(() => false)
    setSubmitting(false)
    if (!gravou) {
      setError(
        `Não foi possível salvar o ${idVar === 'contratoId' ? 'contrato' : 'parceiro'} antes de concluir. Veja o aviso na tela e tente de novo.`,
      )
      return
    }
    const id = entityIdRef.current
    if (!id) {
      setError(screenBloqueio(step, null))
      return
    }
    void complete({ [idVar]: id })
  }

  /* A Tela gravou o registro: o vínculo vai para a tarefa no servidor na hora, para
     sobreviver a fechar a aba ou a uma conclusão recusada. Falha aqui não trava a
     pessoa — o id segue na memória e o "Concluir" o leva de qualquer jeito. */
  const vincularEntidade = (id: string) => {
    setEntityId(id)
    void apiFetch(`/api/instances/tasks/${task.id}/entity`, {
      method: 'PATCH',
      body: JSON.stringify({ entityId: id }),
    }).catch(() => null)
  }

  const km = kindMeta(task.instance?.processDefinition?.kind)
  const hasReturn = (returnTargets?.length ?? 0) > 0
  /* Na criação o Concluir fica ativo: ele grava (cria) e só então conclui. */
  const advanceDisabled = submitting || (isScreen && !entityId && step?.entityMode === 'VIEW')

  /* Bloqueio EXPLICADO, não só um botão apagado: antes o motivo vivia num `title`,
     invisível no toque e para quem não passa o mouse. (Texto em screen-task.ts.) */
  const bloqueio = screenBloqueio(step, entityId)

  const prazo = task.dueAt
    ? (() => {
        const info = dueInfo(task.dueAt)
        return { label: info.label, cls: DUE_CHIP[info.grp] }
      })()
    : null

  /* Próxima etapa pelo DESENHO (grafo congelado da instância), não pela lista de tarefas:
     com frentes em paralelo, a "seguinte da lista" era uma tarefa de outro caminho. É
     informação, não promessa — por isso "vai para"; numa bifurcação, nada é dito. */
  const proxima = proximaPeloDesenho(grafo, task.nodeId)

  return (
    /* A atividade vive dentro de um cartão com borda e fundo próprios, não solta sobre
       a Mesa de Vidro. Vir da caixa de Tarefas ou de "Novo processo" dá exatamente a
       mesma tela — este componente é o único executor de atividade do sistema.
       A coluna de altura cheia continua: é ela que mantém o rodapé de ações sempre
       visível enquanto o formulário rola por dentro. */
    <div className="mx-auto flex h-full max-w-3xl flex-col overflow-hidden rounded-xl border bg-card shadow-sm">
      {/* Identidade da atividade (ActivityHeader).
          As instruções entram AQUI (texto corrido sob o título), não numa caixa
          colorida no corpo: ver o comentário em ActivityHeader. O tipo do workflow
          continua legível pelo ÍCONE à esquerda, que já é colorido por tipo. */}
      <ActivityHeader
        className="px-4 bg-muted/40"
        icone={
          <span
            className={cn('flex h-11 w-11 items-center justify-center rounded-xl shrink-0', km.cls)}
          >
            <km.Icon className="h-5 w-5" />
          </span>
        }
        processo={task.instance?.processDefinition?.name}
        numero={task.instance?.numero ?? null}
        papel={task.role}
        titulo={task.name || task.nodeId}
        instrucoes={step?.instructions}
        executorNota={task.executorNota}
        semExecutor={task.semExecutor}
        /* O PRAZO fica onde a decisão acontece. Ele estava na lista e sumia justamente
           na tela em que a pessoa decide se faz agora ou depois. */
        direita={
          prazo ? (
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap',
                prazo.cls,
              )}
            >
              <Clock className="h-3.5 w-3.5" />
              {prazo.label}
            </span>
          ) : undefined
        }
      />

      {/* contexto: onde você está no processo — uma linha, expansível (ProcessTrail) */}
      <ProcessTrail timeline={timeline} currentTaskId={task.id} className="px-4" />

      <div className="flex-1 overflow-y-auto p-4">
        {error && <p className="text-[12px] text-destructive mb-2">{error}</p>}
        {loading || !step ? (
          <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin mr-2" /> Carregando formulário…
          </div>
        ) : (
          <>
            {/* O bloqueio era dito DUAS vezes — nesta caixa e, palavra por palavra, no
                rodapé. Ficou uma só, ao lado do botão que ele desliga: é ali que a
                pessoa descobre que não dá para concluir, e ali que precisa do motivo. */}
            {isScreen ? (
              <WorkflowScreenTask
                key={task.id}
                taskId={task.id}
                step={step}
                entityId={entityId}
                onEntity={vincularEntidade}
                onEntityGone={() => setEntityId(null)}
                onCancel={onDone}
                registrarGravacao={registrarGravacao}
                revelar={revelar}
                grafo={grafo as never}
                nodeId={task.nodeId}
              />
            ) : (
              // o botão "Avançar" (topo) submete este form via `form=FORM_ID`
              <DynamicForm
                key={task.id}
                step={step}
                stepIndex={0}
                totalSteps={1}
                submitting={submitting}
                onSubmit={complete}
                formId={FORM_ID}
                hideActions
              />
            )}
          </>
        )}
      </div>

      {/* AÇÃO onde o trabalho termina. Estava no topo: a pessoa preenchia descendo e
          precisava voltar ao começo para concluir. As secundárias continuam à mão,
          com menos peso — a ação que 90% vêm fazer não pode competir com elas. */}
      <div className="shrink-0 border-t bg-muted/40 px-4 py-2.5 flex items-center gap-2 flex-wrap">
        <div className="flex-1 min-w-[150px]">
          {bloqueio ? (
            <p className="text-[11.5px] text-amber-700 dark:text-amber-400">{bloqueio}</p>
          ) : proxima ? (
            /* Dizer para onde vai antes de ir: o sistema já mostra o custo antes do ato
               ao cancelar um processo; concluir merece o mesmo. */
            <p className="text-[11.5px] text-muted-foreground">
              Ao concluir, vai para <span className="font-semibold text-foreground">{proxima}</span>
            </p>
          ) : (
            <p className="text-[11.5px] text-muted-foreground">Ao concluir, o processo avança.</p>
          )}
        </div>
        <DelegateTaskButton taskId={task.id} onDelegated={onDone} />
        {hasReturn && (
          <ReturnTaskButton
            taskId={task.id}
            onReturned={onDone}
            label="Retroceder"
            targets={returnTargets ?? undefined}
          />
        )}
        <Button
          size="sm"
          onClick={isScreen ? () => void advanceScreen() : undefined}
          {...(!isScreen ? { type: 'submit' as const, form: FORM_ID } : {})}
          disabled={advanceDisabled}
          title={bloqueio ?? 'Concluir a tarefa e avançar o processo'}
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ArrowRight className="h-4 w-4" />
          )}
          Concluir tarefa
        </Button>
      </div>
      <NoticeDialog
        open={!!semCaminho}
        title="Esta atividade não pode ser concluída"
        onClose={() => setSemCaminho(null)}
        message={
          <>
            <span className="block">{semCaminho}</span>
            <span className="mt-2 block text-muted-foreground">
              O processo ficou{' '}
              <span className="font-semibold text-foreground">parado nesta atividade</span> — ela
              continua com você, e o acompanhamento do processo mostra o problema. Quando o
              administrador ajustar as condições (ou os dados do contrato forem corrigidos), tente
              concluir de novo.
            </span>
          </>
        }
      />
      <NoticeDialog
        open={!!faltantes}
        title="Faltam campos obrigatórios"
        onClose={() => setFaltantes(null)}
        message={
          <>
            <span className="block">
              {ativacao
                ? 'Esta atividade ativa o contrato ao concluir. Para ativar, preencha:'
                : 'Para concluir esta atividade, preencha:'}
            </span>
            <ul className="mt-2 list-disc pl-5 font-semibold text-foreground">
              {(faltantes ?? []).map((campo) => (
                <li key={campo}>{campo}</li>
              ))}
            </ul>
            <span className="mt-2 block text-muted-foreground">
              {ativacao
                ? 'Preencha na tela do contrato e clique em Concluir tarefa de novo.'
                : 'As telas com pendência foram abertas. Depois de preencher, clique em Concluir tarefa de novo.'}
            </span>
          </>
        }
      />
    </div>
  )
}
