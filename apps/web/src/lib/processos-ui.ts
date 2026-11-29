/* Tipos e helpers de apresentação do Acompanhamento de processos — compartilhados
   pela lista (/processos) e pela aba de consulta de uma instância (process-instance-doc). */

import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  PlayCircle,
  Ban,
  CircleSlash,
  type LucideIcon,
} from 'lucide-react'

export interface Inst {
  id: string
  numero: number | null
  processName: string
  version: number
  /** ENDED_INCOMPLETE = encerrado sem conclusão: as atividades acabaram sem que
   *  nenhum caminho passasse pelo evento de fim. */
  status: 'RUNNING' | 'COMPLETED' | 'ERROR' | 'CANCELLED' | 'ENDED_INCOMPLETE'
  error: string | null
  stepName: string | null
  startedBy: string | null
  startedAt: string
  completedAt: string | null
  updatedAt: string
  currentStep: string | null
  currentDueAt: string | null
  currentOverdue: boolean
  totalSteps: number
  doneSteps: number
  hasSla: boolean
  onTime: boolean
  durationMs: number | null
  processDueAt: string | null
  processOverdue: boolean
  processOnTime: boolean | null
  returnCount: number
  /** cancelamento (nulos quando o processo não foi cancelado) */
  cancelReason?: string | null
  cancelledBy?: string | null
  cancelledAt?: string | null
  /** PARADO numa escolha sem caminho: alguém tentou concluir e foi recusado (PO, 04/10/2026) */
  bloqueio?: {
    mensagem: string
    escolha: string | null
    tarefa: string | null
    por: string
    em: string
  } | null
  /** a linha principal já passou pelo Fim: atividades das linhas paralelas ainda abertas */
  aguardando?: string[]
  /** sobre o que é o processo (contrato "número — título" ou parceiro) */
  assunto?: { tipo: 'CONTRATO' | 'PARCEIRO'; titulo: string; contraparte?: string } | null
  /** quem responde pela etapa atual; vazio = ninguém em particular (vale o papel) */
  currentWith?: string[]
  currentRole?: string | null
  /** tipo do workflow: CONTRATO | ADITIVO | DISTRATO (DISTRATO aparece como "Encerramento") */
  kind?: string | null
}

/** Rótulo do tipo do workflow no selo de "Relativo a". */
export const ROTULO_DO_TIPO: Record<string, string> = {
  CONTRATO: 'Contrato',
  ADITIVO: 'Aditivo',
  DISTRATO: 'Encerramento',
}

/** Coluna "Relativo a" (PO, 22/11/2026): o tipo do processo e o contrato. Sem contrato
 *  ainda (o processo que cria o contrato, no começo), diz isso e mostra o workflow. */
export function relativoA(
  i: Pick<Inst, 'assunto' | 'kind' | 'processName' | 'startedBy' | 'startedAt'>,
): {
  tipo: string
  titulo: string
  detalhe: string
  semContrato: boolean
} {
  const tipo = ROTULO_DO_TIPO[i.kind ?? ''] ?? 'Contrato'
  const a = assuntoDoProcesso(i)
  if (!a) {
    const quando = i.startedAt ? new Date(i.startedAt).toLocaleDateString('pt-BR') : ''
    const quem = [i.startedBy && `iniciado por ${i.startedBy}`, quando && `em ${quando}`]
      .filter(Boolean)
      .join(' ')
    return {
      tipo,
      titulo: 'Contrato ainda não cadastrado',
      detalhe: [i.processName, quem].filter(Boolean).join(' · '),
      semContrato: true,
    }
  }
  return {
    tipo,
    titulo: a.titulo,
    detalhe: [a.numero, a.contraparte].filter(Boolean).join(' · ') || i.processName,
    semContrato: false,
  }
}

/** Coluna "Contrato": título do assunto, separado do número ("CCT_1 — Título"). */
export function assuntoDoProcesso(
  i: Pick<Inst, 'assunto'>,
): { titulo: string; numero: string; contraparte: string } | null {
  const a = i.assunto
  if (!a) return null
  if (a.tipo === 'PARCEIRO') return { titulo: a.titulo, numero: '', contraparte: '' }
  const [numero, ...resto] = a.titulo.split(' — ')
  return resto.length
    ? { titulo: resto.join(' — '), numero, contraparte: a.contraparte ?? '' }
    : { titulo: a.titulo, numero: '', contraparte: a.contraparte ?? '' }
}

/** "com Laryssa" / "com Ana e Bruno" / "com Ana e mais 2" — vazio quando ninguém em particular. */
export function comQuem(nomes: string[] | undefined): string {
  const n = nomes ?? []
  if (n.length === 0) return ''
  if (n.length === 1) return `com ${n[0]}`
  if (n.length === 2) return `com ${n[0]} e ${n[1]}`
  return `com ${n[0]} e mais ${n.length - 1}`
}
export interface TaskRow {
  id: string
  nodeId: string
  name?: string | null
  role?: string | null
  assignee?: string | null
  status: string
  createdAt: string
  dueAt?: string | null
  completedAt?: string | null
  completedBy?: string | null
  slaBusinessDays?: number | null
  slaBusinessHours?: number | null
  slaBusinessMinutes?: number | null
  /** nomes dos responsáveis, resolvidos ao vivo pelo backend (o banco guarda ids) */
  assigneeNames?: string[]
}

/** Quem aparece na coluna "Executor": quem concluiu, senão quem é responsável hoje,
 *  senão o papel. Nunca um id — id é chave, não rótulo. */
export function taskExecutor(t: TaskRow): string {
  if (t.completedBy) return t.completedBy
  if (t.assigneeNames?.length) return t.assigneeNames.join(', ')
  return t.role || '—'
}

/** Prazo configurado da atividade em dias/horas/minutos ÚTEIS → texto humano. */
export function formatSla(
  t: Pick<TaskRow, 'slaBusinessDays' | 'slaBusinessHours' | 'slaBusinessMinutes'>,
): string {
  const plural = (n: number, s: string) =>
    `${n} ${s}${n === 1 ? '' : 's'} ${n === 1 ? 'útil' : 'úteis'}`
  if (t.slaBusinessDays != null) return plural(t.slaBusinessDays, 'dia')
  if (t.slaBusinessHours != null) return plural(t.slaBusinessHours, 'hora')
  if (t.slaBusinessMinutes != null) return plural(t.slaBusinessMinutes, 'minuto')
  return '—'
}

/** Rótulo humano da situação da tarefa + cor do ponto/pílula. */
export function taskStatusMeta(status: string): { label: string; dot: string; pill: string } {
  switch (status) {
    case 'DONE':
      return {
        label: 'Concluída',
        dot: 'bg-emerald-500',
        pill: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
      }
    case 'RETURNED':
      return {
        label: 'Retrocedida',
        dot: 'bg-amber-500',
        pill: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
      }
    case 'CANCELED':
      return {
        label: 'Cancelada',
        dot: 'bg-muted-foreground/40',
        pill: 'bg-muted text-muted-foreground',
      }
    default:
      return {
        label: 'Pendente',
        dot: 'bg-sky-500',
        pill: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
      }
  }
}
export interface ReturnRow {
  id: string
  fromNodeId?: string | null
  fromName?: string | null
  toName?: string | null
  reason: string
  user: string
  createdAt: string
}
/** Evento de processo que não é execução de etapa: delegação e cancelamento. */
export interface EventRow {
  id: string
  instanceId: string
  taskId?: string | null
  event: 'DELEGADO' | 'CANCELADO' | string
  detail?: string | null
  fromUser?: string | null
  toUser?: string | null
  toUserId?: string | null
  reason: string
  user: string
  createdAt: string
}

export const STATUS: Record<string, { label: string; icon: LucideIcon; cls: string }> = {
  RUNNING: {
    label: 'Em andamento',
    icon: PlayCircle,
    cls: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
  },
  COMPLETED: {
    label: 'Concluído',
    icon: CheckCircle2,
    cls: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
  ERROR: {
    label: 'Com erro',
    icon: AlertTriangle,
    cls: 'bg-red-500/10 text-red-600 dark:text-red-400',
  },
  CANCELLED: { label: 'Cancelado', icon: Ban, cls: 'bg-muted text-muted-foreground' },
  ENDED_INCOMPLETE: {
    label: 'Encerrado sem conclusão',
    icon: CircleSlash,
    cls: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  },
}
export const STATUS_FALLBACK_ICON = Activity
export const TASK_STATUS: Record<string, string> = {
  PENDING: 'Pendente',
  DONE: 'Concluída',
  CANCELED: 'Cancelada',
  RETURNED: 'Retrocedida',
}

export const fmt = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—'

export function humanDuration(ms: number | null): string {
  if (ms == null) return '—'
  const min = Math.round(ms / 60000)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60),
    m = min % 60
  if (h < 24) return m ? `${h}h ${m}min` : `${h}h`
  const d = Math.floor(h / 24),
    rh = h % 24
  return rh ? `${d}d ${rh}h` : `${d}d`
}

/** Rótulo da Pontualidade do processo.
 *  "sem prazo" agora significa UMA coisa só: workflow sem SLA configurado. Antes o
 *  mesmo texto cobria também cancelado e em erro — a linha exibia "Data prevista"
 *  preenchida e "sem prazo" ao lado, contradizendo a si mesma.
 *  Cancelado tem rótulo próprio: não houve entrega para julgar pontualidade. */
/** Pontualidade do PROCESSO na lista (PO, 22/11/2026): só o estado, sem data. O mesmo
 *  critério do indicador "Atrasados" do topo (prazo do processo, não da etapa), mais
 *  o aviso de véspera para não chegar ao atraso sem ver. */
export function pontualidadeDoProcesso(
  i: Pick<Inst, 'status' | 'processDueAt' | 'processOverdue' | 'processOnTime'>,
  agora: Date = new Date(),
): { texto: string; tom: 'ok' | 'atencao' | 'atraso' | 'neutro' } {
  if (i.status === 'CANCELLED') return { texto: 'cancelado', tom: 'neutro' }
  if (i.status === 'ENDED_INCOMPLETE') return { texto: 'sem conclusão', tom: 'neutro' }
  if (i.status === 'COMPLETED') {
    if (i.processOnTime == null) return { texto: 'sem prazo', tom: 'neutro' }
    return i.processOnTime
      ? { texto: 'no prazo', tom: 'ok' }
      : { texto: 'concluído com atraso', tom: 'atraso' }
  }
  if (!i.processDueAt) return { texto: 'sem prazo', tom: 'neutro' }
  const diaLocal = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const prazo = new Date(i.processDueAt)
  const dias = Math.round((diaLocal(prazo) - diaLocal(agora)) / 86_400_000)
  if (i.processOverdue || prazo.getTime() < agora.getTime()) {
    const atraso = Math.max(1, -dias)
    return { texto: `atrasado ${atraso} dia${atraso === 1 ? '' : 's'}`, tom: 'atraso' }
  }
  if (dias <= 0) return { texto: 'vence hoje', tom: 'atencao' }
  if (dias === 1) return { texto: 'vence amanhã', tom: 'atencao' }
  return { texto: 'no prazo', tom: 'ok' }
}

export function pontualidadeLabel(i: Inst): string {
  if (i.status === 'CANCELLED') return 'cancelado'
  // Encerrado sem conclusão: o processo parou sem passar pelo fim — não houve entrega
  // para julgar, do mesmo jeito que no cancelado.
  if (i.status === 'ENDED_INCOMPLETE') return 'sem conclusão'
  return i.processOnTime == null ? 'sem prazo' : i.processOnTime ? 'no prazo' : 'atrasado'
}

/** Um registro do HISTÓRICO do processo (trilha cronológica de eventos). Carrega a
 *  TAREFA da atividade (para as colunas Início/Prazo/Data prevista/Pontualidade/Executor). */
export interface HistoryEvent {
  key: string
  ts: string
  kind: 'done' | 'return' | 'delegate' | 'cancel' | 'reopen' | 'blocked'
  /** a atividade envolvida; ausente no cancelamento, que é da INSTÂNCIA, não de uma etapa */
  task?: TaskRow
  /** retrocesso: para onde voltou; delegação: para quem foi */
  to?: string
  /** delegação: de quem saiu */
  from?: string
  reason?: string
  /** quem executou a AÇÃO (devolveu/delegou/cancelou) */
  by?: string
  /** rótulo quando não há tarefa (cancelamento) */
  label?: string
}

/** Monta o histórico: cada atividade CONCLUÍDA (DONE) ou RETROCEDIDA (RETURNED) vira um
 *  evento, carregando a tarefa (colunas de atividade). No retrocesso, casa o WorkflowReturn
 *  pelo nó de origem (mais próximo no tempo) para o destino + motivo. As delegações e o
 *  cancelamento (WorkflowEvent) entram na MESMA trilha — quem consulta quer a história do
 *  processo, não uma aba por tipo de registro. Mais recente primeiro. */
export function buildHistory(
  tasks: TaskRow[],
  returns: ReturnRow[],
  events: EventRow[] = [],
): HistoryEvent[] {
  const evs: HistoryEvent[] = []
  for (const t of tasks) {
    if (!t.completedAt) continue
    if (t.status === 'DONE') {
      evs.push({ key: `d:${t.id}`, ts: t.completedAt, kind: 'done', task: t })
    } else if (t.status === 'RETURNED') {
      const cands = returns.filter((r) => r.fromNodeId === t.nodeId)
      const ret = cands.sort(
        (a, b) =>
          Math.abs(+new Date(a.createdAt) - +new Date(t.completedAt!)) -
          Math.abs(+new Date(b.createdAt) - +new Date(t.completedAt!)),
      )[0]
      evs.push({
        key: `r:${t.id}`,
        ts: t.completedAt,
        kind: 'return',
        task: t,
        to: ret?.toName ?? '',
        reason: ret?.reason ?? '',
        by: ret?.user,
      })
    }
  }
  const byId = new Map(tasks.map((t) => [t.id, t]))
  for (const e of events) {
    if (e.event === 'DELEGADO') {
      evs.push({
        key: `g:${e.id}`,
        ts: e.createdAt,
        kind: 'delegate',
        task: e.taskId ? byId.get(e.taskId) : undefined,
        label: e.detail ?? undefined,
        from: e.fromUser ?? '',
        to: e.toUser ?? '',
        reason: e.reason,
        by: e.user,
      })
    } else if (e.event === 'CANCELADO') {
      evs.push({
        key: `c:${e.id}`,
        ts: e.createdAt,
        kind: 'cancel',
        label: e.detail ?? undefined,
        reason: e.reason,
        by: e.user,
      })
    } else if (e.event === 'SEM_CAMINHO') {
      // conclusão recusada: nenhum caminho da escolha à frente serviu
      evs.push({
        key: `b:${e.id}`,
        ts: e.createdAt,
        kind: 'blocked',
        task: e.taskId ? byId.get(e.taskId) : undefined,
        label: e.detail ?? undefined,
        reason: e.reason,
        by: e.user,
      })
    } else if (e.event === 'REATIVADO') {
      evs.push({
        key: `u:${e.id}`,
        ts: e.createdAt,
        kind: 'reopen',
        label: e.detail ?? undefined,
        reason: e.reason,
        by: e.user,
      })
    }
  }
  return evs.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))
}

export function taskPunctuality(t: TaskRow): { label: string; cls: string } {
  const now = Date.now()
  // tarefa cancelada (o processo foi cancelado ou o ramo descartado) não entregou nem
  // deixou de entregar — cobrá-la de pontualidade seria culpar alguém por um trabalho
  // que o próprio sistema tirou da frente dela.
  if (t.status === 'CANCELED') return { label: 'cancelada', cls: 'text-muted-foreground' }
  if (!t.dueAt) return { label: 'sem prazo', cls: 'text-muted-foreground' }
  const due = new Date(t.dueAt).getTime()
  if (t.completedAt)
    return new Date(t.completedAt).getTime() <= due
      ? { label: 'no prazo', cls: 'text-emerald-600 dark:text-emerald-400' }
      : { label: 'atrasada', cls: 'text-red-600 dark:text-red-400' }
  return due < now
    ? { label: 'atrasada', cls: 'text-red-600 dark:text-red-400' }
    : { label: 'no prazo', cls: 'text-muted-foreground' }
}

/** Coluna "Encerrado em" (PO, 22/11/2026): quando o processo acabou, seja concluído,
 *  encerrado sem conclusão ou cancelado. Em andamento não tem data. */
export function encerradoEm(
  i: Pick<Inst, 'status' | 'completedAt' | 'cancelledAt'>,
): string | null {
  if (i.status === 'CANCELLED') return i.cancelledAt ?? i.completedAt ?? null
  if (i.status === 'COMPLETED' || i.status === 'ENDED_INCOMPLETE') return i.completedAt ?? null
  return null
}
