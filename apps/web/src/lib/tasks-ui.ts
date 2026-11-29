/* Helpers de apresentação da caixa de Tarefas — compartilhados pelo board (página)
   e pelo documento de execução em aba (task-doc-view). */

import { FileText, Users, GitBranch, type LucideIcon } from 'lucide-react'
import type { ProcessFormSchema } from '@nxt/types'

/** Sobre o que a tarefa é. Vem do backend, resolvido a partir das variáveis do
 *  processo — é o que permite priorizar por consequência, e não só por relógio. */
export interface AssuntoTarefa {
  tipo: 'CONTRATO' | 'PARCEIRO'
  titulo: string
  valor?: number
  moeda?: string
  contraparte?: string
}

export interface Task {
  id: string
  instanceId: string
  nodeId: string
  name?: string | null
  role?: string | null
  dueAt?: string | null
  createdAt: string
  instance?: { numero?: number | null; processDefinition?: { name?: string; kind?: string | null } }
  assunto?: AssuntoTarefa
  /** POR QUE a tarefa foi para quem foi (executor pelo stakeholder do contrato) */
  executorNota?: string | null
  /** ninguém encontrado: foi para os administradores, com aviso */
  semExecutor?: boolean
}

const MOEDA_FMT = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
})

/** Valor abreviado para caber no cartão sem virar ruído: R$ 412 mil, R$ 1,2 mi.
 *  A precisão exata mora no contrato — aqui basta a ordem de grandeza para decidir. */
export function valorCurto(valor?: number, moeda = 'BRL'): string | null {
  if (valor == null || !Number.isFinite(valor) || valor === 0) return null
  if (moeda !== 'BRL') return `${moeda} ${Math.round(valor).toLocaleString('pt-BR')}`
  if (valor >= 1_000_000)
    return `R$ ${(valor / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
  if (valor >= 10_000) return `R$ ${Math.round(valor / 1000).toLocaleString('pt-BR')} mil`
  return MOEDA_FMT.format(valor)
}

export interface TimelineTask {
  id: string
  nodeId: string
  name?: string | null
  status: string
  completedBy?: string | null
  createdAt?: string | null
}
export interface InstanceContext {
  instance: {
    processDefinition: { name: string; formSchema: ProcessFormSchema }
    tasks?: TimelineTask[]
  }
  state?: { variables?: Record<string, unknown> }
  /** `data` guarda o que a tarefa já gravou antes de concluir (ex.: id do contrato salvo). */
  pendingTasks?: { id: string; data?: Record<string, unknown> | null }[]
  /** grafo CONGELADO da instância — de onde sai a próxima etapa pelo desenho */
  graph?: GrafoMinimo | null
}

export type Grp = 'crit' | 'warn' | 'week'

/** Deriva a urgência da tarefa a partir do prazo (dueAt) + rótulo humano. Toda
 *  atividade tem prazo obrigatório; tarefa sem dueAt (legado) cai em "Próximas". */
export function dueInfo(dueAt?: string | null): { grp: Grp; label: string } {
  if (!dueAt) return { grp: 'week', label: 'sem prazo' }
  const due = new Date(dueAt).getTime()
  const now = Date.now()
  const diff = due - now
  const H = 3_600_000,
    D = 86_400_000
  if (diff < 0) {
    const a = -diff
    const l =
      a < H
        ? `atrasada há ${Math.max(1, Math.round(a / 60000))} min`
        : a < D
          ? `atrasada há ${Math.round(a / H)}h`
          : `atrasada há ${Math.round(a / D)}d`
    return { grp: 'crit', label: l }
  }
  const endToday = new Date()
  endToday.setHours(23, 59, 59, 999)
  if (due <= endToday.getTime()) {
    const l =
      diff < H
        ? `vence em ${Math.max(1, Math.round(diff / 60000))} min`
        : `vence em ${Math.round(diff / H)}h`
    return { grp: 'warn', label: l }
  }
  const dias = Math.round(diff / D)
  const l =
    dias <= 6
      ? `vence ${new Date(dueAt).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}`
      : `vence ${new Date(dueAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`
  return { grp: 'week', label: l }
}

/** Ícone/cores por tipo do workflow. */
export function kindMeta(kind?: string | null): { Icon: LucideIcon; cls: string; label: string } {
  if (kind === 'PARCEIRO')
    return {
      Icon: Users,
      cls: 'text-lime-600 dark:text-lime-400 bg-lime-500/10',
      label: 'Parceiro',
    }
  if (kind === 'CONTRATO' || kind === 'ADITIVO')
    return {
      Icon: FileText,
      cls: 'text-primary bg-primary/10',
      label: kind === 'ADITIVO' ? 'Aditivo' : 'Contrato',
    }
  return { Icon: GitBranch, cls: 'text-muted-foreground bg-muted', label: 'Processo' }
}

export const COLUMNS: { key: Grp; label: string; dot: string; rail: string }[] = [
  { key: 'crit', label: 'Atrasadas', dot: 'bg-red-500', rail: 'bg-red-500' },
  { key: 'warn', label: 'Vencem hoje', dot: 'bg-amber-500', rail: 'bg-amber-500' },
  { key: 'week', label: 'Próximas', dot: 'bg-primary', rail: 'bg-primary' },
]
export const DUE_CHIP: Record<Grp, string> = {
  crit: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
  warn: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  week: 'bg-muted text-muted-foreground',
}
export const TASK_STATUS: Record<string, string> = {
  PENDING: 'atual',
  DONE: 'concluída',
  CANCELED: 'cancelada',
  RETURNED: 'devolvida',
}

export type SituacaoPasso = 'done' | 'current' | 'pending'
export interface PassoTrilha {
  nodeId: string
  name: string
  situacao: SituacaoPasso
  /** quem concluiu a passagem concluída mais recente */
  completedBy?: string | null
  /** quantas vezes a etapa foi aberta — > 1 só acontece depois de uma devolução */
  passagens: number
  /** quando a PRIMEIRA passagem nasceu — frentes em paralelo nascem no mesmo lote */
  lote?: string | null
}

/** Agrupa as tarefas da instância por ETAPA do fluxo, na ordem em que apareceram.
 *  A fonte são tarefas, e uma devolução cria outra tarefa para a mesma etapa: sem
 *  agrupar, a trilha repetiria a atividade a cada volta e cresceria com o histórico
 *  em vez de com o fluxo. Reaberta vira "Nª vez" na própria linha. */
export function agruparPassos(timeline: TimelineTask[], currentTaskId: string): PassoTrilha[] {
  const porNode = new Map<string, PassoTrilha>()
  for (const t of timeline) {
    let p = porNode.get(t.nodeId)
    if (!p) {
      p = {
        nodeId: t.nodeId,
        name: t.name || 'Etapa',
        situacao: 'pending',
        completedBy: null,
        passagens: 0,
        lote: t.createdAt ?? null,
      }
      porNode.set(t.nodeId, p)
    }
    p.passagens += 1
    if (t.status === 'DONE') {
      p.situacao = 'done'
      p.completedBy = t.completedBy ?? p.completedBy
    }
    // a tarefa aberta agora manda em tudo: é aqui que a pessoa está
    if (t.id === currentTaskId) p.situacao = 'current'
  }
  return [...porNode.values()]
}

/** Etapas que nasceram JUNTAS (mesmo lote = frentes em paralelo) contam como UMA etapa da
 *  trilha. Sem isso, quatro frentes abertas ao mesmo tempo apareciam como "etapa 2 de 4",
 *  como se fossem uma fila. Só junta vizinhas na ordem de criação; sem `createdAt`, cada
 *  etapa fica sozinha (como era). */
export function agruparEtapas(passos: PassoTrilha[]): PassoTrilha[][] {
  const grupos: PassoTrilha[][] = []
  for (const p of passos) {
    const ultimo = grupos[grupos.length - 1]
    if (ultimo && p.lote && ultimo[0].lote === p.lote) ultimo.push(p)
    else grupos.push([p])
  }
  return grupos
}

/** Grafo congelado da instância, só o que a próxima etapa precisa. */
interface GrafoMinimo {
  nodes: Record<string, { type: string; name?: string }>
  edges: Array<{ from: string; to: string }>
}

/** Próxima ATIVIDADE pelo desenho, a partir da atual. Segue a saída única e atravessa
 *  reencontros (junção com uma só saída); numa bifurcação ou no fim, não promete nada.
 *  Antes era "a tarefa seguinte da lista do processo" — com frentes em paralelo, isso
 *  apontava para uma tarefa de OUTRO caminho que só tinha nascido junto. */
export function proximaPeloDesenho(
  grafo: GrafoMinimo | null | undefined,
  nodeId: string,
): string | null {
  if (!grafo?.nodes || !grafo.edges) return null
  let atual = nodeId
  for (let passos = 0; passos < 50; passos++) {
    const saidas = grafo.edges.filter((e) => e.from === atual)
    if (saidas.length !== 1) return null
    const prox = grafo.nodes[saidas[0].to]
    if (!prox) return null
    if (prox.type === 'userTask' || prox.type === 'serviceTask') return prox.name?.trim() || null
    if (prox.type === 'end') return null
    atual = saidas[0].to
  }
  return null
}
