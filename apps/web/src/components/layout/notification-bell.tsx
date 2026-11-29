'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  Bell,
  CalendarClock,
  RefreshCw,
  Gauge,
  CheckCheck,
  Inbox,
  Clock,
  AlarmClock,
  Undo2,
  Ban,
  History,
  type LucideIcon,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { cn } from '@/lib/utils'
import { apiFetch, apiJson } from '@/lib/http'
import { useAoVivo } from '@/lib/realtime'
import { useWorkspace } from '@/contexts/workspace-context'
import type { Task } from '@/lib/tasks-ui'

type TaskLike = Task

interface Notif {
  id: string
  tipo: string
  severidade: string
  titulo: string
  mensagem: string
  contractId: string
  contractNumero: string
  contractTitulo: string
  /** alvo de workflow (vazios nos avisos de contrato) */
  instanceId: string
  taskId: string
  createdAt: string
  read: boolean
}

const TIPO_ICON: Record<string, LucideIcon> = {
  VIGENCIA: CalendarClock,
  REAJUSTE: RefreshCw,
  CONSUMO: Gauge,
  TAREFA_ATRIBUIDA: Inbox,
  TAREFA_A_VENCER: Clock,
  TAREFA_VENCIDA: AlarmClock,
  PROCESSO_DEVOLVIDO: Undo2,
  PROCESSO_CANCELADO: Ban,
}
const SEV_CLS: Record<string, string> = {
  CRITICO: 'bg-red-500/10 text-red-600 dark:text-red-400',
  ALERTA: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  INFO: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
}

function relTime(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'agora'
  const m = Math.round(s / 60)
  if (m < 60) return `há ${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return `há ${h}h`
  const d = Math.round(h / 24)
  if (d < 30) return `há ${d} ${d === 1 ? 'dia' : 'dias'}`
  return new Date(iso).toLocaleDateString('pt-BR')
}

/* Row mínimo para abrir o contrato na workspace (o ContractDetailView busca o resto por id). */
function minimalRow(n: Notif) {
  return {
    id: n.contractId,
    numero: n.contractNumero,
    titulo: n.contractTitulo,
    tipo: '',
    parte_principal: '',
    inicio: '',
    termino: null,
    valor_total: 0,
    situacao: 'VIGENTE',
    documento: '',
    papel: '',
    data_assinatura: '',
    moeda: '',
    valor_parcela: 0,
    condicao_pagamento: '',
  }
}

export function NotificationBell({ className }: { className?: string }) {
  const ws = useWorkspace()
  const router = useRouter()
  const [items, setItems] = useState<Notif[]>([])
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  /* painel abre PARA BAIXO, alinhado à direita do sino (faixa do topo) */
  const [pos, setPos] = useState<{ right: number; top: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  /* O painel pede um LOTE (não lidas primeiro) e o contador vem do banco — antes
     baixava a tabela inteira da organização a cada 2 minutos, por usuário. */
  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/notifications')
      if (!res.ok) return
      const data = (await res.json()) as { items: Notif[]; unread: number }
      setItems(data.items ?? [])
      setUnread(data.unread ?? 0)
    } catch {
      /* ignore */
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  /* Tempo real: o contador sobe no instante em que o aviso nasce (tarefa atribuída, prazo
     vencido, motor de datas) e ao salvar nesta aba. A consulta periódica sobra só como
     rede de segurança, espaçada — quem entrega o aviso agora é o servidor. */
  useAoVivo(() => {
    void load()
  })
  useEffect(() => {
    const iv = setInterval(() => void load(), 10 * 60_000)
    return () => clearInterval(iv)
  }, [load])

  // Ancora o painel à direita do sino, alinhado pela base. Painel vai num PORTAL no body
  // para que o backdrop-filter (Liquid Glass) amostre a página real — se ficasse dentro
  // da sidebar (que já tem backdrop-filter), o blur não se aplica e o conteúdo vaza.
  const toggle = () => {
    setOpen((o) => {
      if (!o && btnRef.current) {
        const r = btnRef.current.getBoundingClientRect()
        setPos({ right: Math.max(8, window.innerWidth - r.right), top: r.bottom + 6 })
      }
      return !o
    })
  }
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (btnRef.current?.contains(t) || panelRef.current?.contains(t)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  /* Clique: marca como lida e leva ao ALVO. Contrato abre na aba com o mínimo (a
     view busca o resto por id); tarefa precisa do objeto da caixa — se ela já não
     estiver lá (concluída por outro, devolvida), cai na página de Tarefas em vez de
     abrir uma aba morta. Aviso sem alvo acessível (processo cancelado) só é lido. */
  const openNotif = async (n: Notif) => {
    setOpen(false)
    if (!n.read) {
      setItems((p) => p.map((i) => (i.id === n.id ? { ...i, read: true } : i)))
      setUnread((u) => Math.max(0, u - 1))
      try {
        await apiFetch(`/api/notifications/${n.id}/read`, { method: 'POST' })
      } catch {
        /* ignore */
      }
    }
    if (n.contractId) {
      ws.open({
        id: `contract:${n.contractId}`,
        kind: 'contract',
        mode: 'detail',
        label: n.contractNumero || 'Contrato',
        data: minimalRow(n),
      })
      return
    }
    if (n.taskId) {
      const tasks = await apiJson<TaskLike[]>('/api/instances/tasks').catch(() => null)
      const t = tasks?.find((x) => x.id === n.taskId)
      if (t)
        ws.open({
          id: `task:${t.id}`,
          kind: 'task',
          mode: 'detail',
          label: t.name || t.nodeId,
          data: t,
        })
      else router.push('/tarefas')
    }
  }
  const markAll = async () => {
    setItems((p) => p.map((i) => ({ ...i, read: true })))
    setUnread(0)
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' })
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="relative">
      {/* número ESCRITO ao lado do sino (não só uma bolinha colorida) */}
      <button
        ref={btnRef}
        onClick={toggle}
        title="Notificações"
        aria-expanded={open}
        aria-label={
          unread > 0 ? `Notificações: ${unread} não lida${unread === 1 ? '' : 's'}` : 'Notificações'
        }
        className={cn(
          'flex h-[30px] shrink-0 items-center gap-1 rounded-lg px-2 text-foreground/75 hover:text-foreground hover:bg-white/50 dark:hover:bg-white/[0.07] transition-colors',
          open && 'bg-muted text-foreground',
          className,
        )}
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-bold tabular-nums text-background">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            style={{ position: 'fixed', right: pos.right, top: pos.top }}
            className="glass z-50 w-[360px] overflow-hidden rounded-xl text-popover-foreground"
          >
            <div className="flex items-center justify-between border-b px-3 py-2">
              <span className="text-xs font-semibold">
                Notificações
                {unread > 0 && <span className="ml-1.5 text-muted-foreground">({unread})</span>}
              </span>
              {unread > 0 && (
                <button
                  onClick={markAll}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:text-primary/80 transition-colors"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Marcar todas
                </button>
              )}
            </div>
            <div className="max-h-[420px] overflow-y-auto">
              {items.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
                  <Bell className="h-7 w-7 opacity-30" />
                  <p className="text-xs">Nenhuma notificação.</p>
                </div>
              ) : (
                items.map((n) => {
                  const Icon = TIPO_ICON[n.tipo] ?? Bell
                  return (
                    <button
                      key={n.id}
                      onClick={() => void openNotif(n)}
                      className={cn(
                        'flex w-full items-start gap-2.5 border-b px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-muted/50',
                        !n.read && 'bg-primary/[0.04]',
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                          SEV_CLS[n.severidade] ?? SEV_CLS.INFO,
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              'truncate text-xs',
                              !n.read ? 'font-semibold' : 'font-medium',
                            )}
                          >
                            {n.titulo}
                          </span>
                          {!n.read && (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                          )}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                          {n.mensagem}
                        </span>
                        <span className="mt-0.5 block text-[10px] text-muted-foreground/70">
                          {n.contractNumero ? `${n.contractNumero} · ` : ''}
                          {relTime(n.createdAt)}
                        </span>
                      </span>
                    </button>
                  )
                })
              )}
            </div>
            {/* o painel mostra um lote; o passado inteiro vive na tela de histórico */}
            <button
              onClick={() => {
                setOpen(false)
                router.push('/notificacoes')
              }}
              className="flex w-full items-center justify-center gap-1 border-t px-3 py-2 text-[11px] font-medium text-primary hover:bg-muted/50 transition-colors"
            >
              <History className="h-3.5 w-3.5" />
              Ver todas
            </button>
          </div>,
          document.body,
        )}
    </div>
  )
}
