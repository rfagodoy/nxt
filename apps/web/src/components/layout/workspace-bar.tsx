'use client'

import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { usePathname } from 'next/navigation'
import {
  X,
  FileText,
  Handshake,
  ListChecks,
  Activity,
  Building2,
  Eraser,
  ChevronLeft,
  ChevronRight,
  List,
  LayoutDashboard,
  Clock,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useWorkspace, type WorkspaceKind, type WorkspaceTab } from '@/contexts/workspace-context'
import { itemDaRota } from './sidebar'
import { NotificationBell } from './notification-bell'
import { UserMenu } from './user-menu'

/* Ícone da aba = o MESMO do item do menu de onde o documento vem. Antes tudo que não
   era contrato levava o ícone de pessoas — inclusive tarefa, processo e unidade. */
const ICONE_DA_ABA: Record<WorkspaceKind, LucideIcon> = {
  contract: FileText,
  partner: Handshake,
  task: ListChecks,
  'process-instance': Activity,
  unit: Building2,
}

/* Dica da aba: o rótulo é só o identificador (número do contrato, nome do parceiro) e
   números parecidos se confundem — o título do documento vem junto no hover. */
function dicaDaAba(t: WorkspaceTab): string {
  const d = t.data as { titulo?: unknown } | undefined
  return typeof d?.titulo === 'string' && d.titulo.trim() ? `${t.label} · ${d.titulo}` : t.label
}

/* Data e hora como no Conexos — "dom, 18/10/2026 23:16". Só depois de montar (a hora do
   servidor não é a do navegador e quebraria a hidratação); atualiza a cada 30s. */
function Relogio() {
  const [agora, setAgora] = useState<Date | null>(null)
  useEffect(() => {
    setAgora(new Date())
    const id = setInterval(() => setAgora(new Date()), 30_000)
    return () => clearInterval(id)
  }, [])
  if (!agora) return null
  const dia = agora.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')
  const data = agora.toLocaleDateString('pt-BR')
  const hora = agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return (
    <span className="hidden h-7 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--vidro-borda)] px-2.5 text-[11.5px] text-muted-foreground lg:inline-flex">
      <Clock className="h-3.5 w-3.5" />
      {dia}, {data} <span className="font-mono font-bold tabular-nums text-foreground">{hora}</span>
    </span>
  )
}

/* Faixa ÚNICA do topo (PO, 18/10/2026 — opção 1 do mockup): as abas SÃO o caminho.
   Geometria do Conexos (opção B, 18/10): 40px, no MESMO topo e altura da linha do logo
   do menu lateral (o botão de recolher fica lá, ao lado do logo); data e hora à direita.
   A 1ª aba é a lista da tela atual ("☰ Contratos", no lugar da antiga "Lista" sem nome);
   depois vêm os documentos abertos de qualquer módulo; à direita, sino e menu do usuário.
   Existe SEMPRE — mesmo sem documento aberto, é onde moram sino e usuário.
   É vidro CLARO (não a ilha escura do menu) para não ler como um segundo menu nem como cabeçalho.
   Recursos: ícone por tipo, indicador de não-salvo, aba ativa em pílula elevada,
   arrastar para reordenar, fechar (clique-do-meio / menu de contexto), limpar tudo,
   setas de rolagem + auto-scroll da aba ativa quando há muitas abas. */
export function WorkspaceBar() {
  const { tabs, activeId, dirty, setActive, close, closeOthers, closeAll, reorder } = useWorkspace()
  const pathname = usePathname()
  const tela = itemDaRota(pathname)
  const IconeTela = pathname.startsWith('/dashboard') ? LayoutDashboard : List
  const [drag, setDrag] = useState<number | null>(null)
  const [overIdx, setOverIdx] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [clearAt, setClearAt] = useState<{ x: number; y: number } | null>(null)
  const [closeAsk, setCloseAsk] = useState<{ id: string; x: number; y: number } | null>(null)

  /* fechar aba com alterações não salvas pede confirmação; sem alterações, fecha direto */
  const askClose = (id: string, x: number, y: number) => {
    dirty[id] ? setCloseAsk({ id, x, y }) : close(id)
  }

  const scrollRef = useRef<HTMLDivElement>(null)
  const [canL, setCanL] = useState(false)
  const [canR, setCanR] = useState(false)

  /* fecha menu de contexto / confirmações ao clicar fora ou rolar.
     Os popups vão num PORTAL no body (senão o backdrop-filter da faixa em vidro prende o
     blur e o conteúdo vaza) — por isso o clique-dentro é detectado por [data-ws-menu],
     não por stopPropagation (que não segura evento nativo de conteúdo portado). */
  useEffect(() => {
    if (!menu && !clearAt && !closeAsk) return
    const close = () => {
      setMenu(null)
      setClearAt(null)
      setCloseAsk(null)
    }
    const onDown = (e: MouseEvent) => {
      if ((e.target as Element)?.closest?.('[data-ws-menu]')) return
      close()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', close, true)
    }
  }, [menu, clearAt, closeAsk])

  /* afordância de rolagem (setas) conforme overflow das abas */
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const check = () => {
      setCanL(el.scrollLeft > 1)
      setCanR(el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
    }
    check()
    el.addEventListener('scroll', check)
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', check)
      ro.disconnect()
    }
  }, [tabs.length])

  /* a aba ativa (ex.: recém-aberta) sempre rola para a área visível */
  useEffect(() => {
    if (activeId == null) return
    const el = scrollRef.current?.querySelector<HTMLElement>(
      `[data-tab-id="${CSS.escape(activeId)}"]`,
    )
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
  }, [activeId, tabs.length])

  const scrollBy = (dir: 'left' | 'right') =>
    scrollRef.current?.scrollBy({ left: dir === 'left' ? -240 : 240, behavior: 'smooth' })

  const dirtyCount = tabs.filter((t) => dirty[t.id]).length
  const tabBase =
    'group relative flex items-center gap-1.5 h-7 px-2.5 rounded-lg cursor-pointer whitespace-nowrap shrink-0 transition-colors select-none'
  /* aba ativa = pílula elevada (fundo + realce + sombra), não só cor */
  const activeCls =
    'bg-white/85 dark:bg-white/[0.13] text-foreground shadow-[0_1px_3px_var(--vidro-sombra),inset_0_1px_0_var(--vidro-spec)]'
  const idleCls =
    'text-muted-foreground hover:text-foreground hover:bg-white/50 dark:hover:bg-white/[0.07]'
  const arrowCls =
    'shrink-0 flex h-7 w-5 items-center justify-center rounded text-muted-foreground transition-all'

  return (
    <div className="vidro mb-3 ml-0.5 mr-2.5 flex h-10 shrink-0 items-center rounded-xl bg-[var(--vidro-controle)] px-[5px]">
      {/* 1ª aba = a LISTA da tela atual, com o nome dela → volta para a página roteada */}
      <button
        type="button"
        onClick={() => setActive(null)}
        aria-pressed={activeId === null}
        title={`Lista de ${tela.label.toLowerCase()}`}
        className={cn(
          tabBase,
          'font-medium',
          activeId === null ? cn(activeCls, 'text-primary') : idleCls,
        )}
      >
        <IconeTela className="h-3.5 w-3.5 shrink-0" />
        <span className="text-xs">{tela.label}</span>
      </button>
      {tabs.length > 0 && <span className="mx-1 h-[18px] w-px shrink-0 bg-foreground/10" />}

      {/* seta esquerda */}
      <button
        type="button"
        aria-label="Rolar abas para a esquerda"
        onClick={() => scrollBy('left')}
        className={cn(
          arrowCls,
          canL
            ? 'hover:bg-white/50 dark:hover:bg-white/10 hover:text-foreground'
            : 'opacity-0 pointer-events-none',
        )}
      >
        <ChevronLeft className="h-4 w-4" />
      </button>

      {/* abas de documento (rolam) */}
      <div
        ref={scrollRef}
        className="flex items-center flex-1 min-w-0 gap-0.5 overflow-x-auto [&::-webkit-scrollbar]:hidden [scrollbar-width:none] [-ms-overflow-style:none]"
      >
        {tabs.map((t, i) => {
          const Icon = ICONE_DA_ABA[t.kind]
          const active = activeId === t.id
          const isDirty = !!dirty[t.id]
          return (
            <div
              key={t.id}
              data-tab-id={t.id}
              draggable
              onDragStart={(e) => {
                setDrag(i)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => {
                e.preventDefault()
                if (overIdx !== i) setOverIdx(i)
              }}
              onDrop={() => {
                if (drag !== null) reorder(drag, i)
                setDrag(null)
                setOverIdx(null)
              }}
              onDragEnd={() => {
                setDrag(null)
                setOverIdx(null)
              }}
              onClick={() => setActive(t.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  askClose(t.id, e.clientX, e.clientY)
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                setActive(t.id)
                setMenu({ id: t.id, x: e.clientX, y: e.clientY })
              }}
              title={dicaDaAba(t)}
              className={cn(
                tabBase,
                active ? activeCls : idleCls,
                overIdx === i && drag !== null && drag !== i && 'ring-1 ring-primary/40',
              )}
            >
              <Icon className={cn('h-3.5 w-3.5 shrink-0', active && 'text-primary')} />
              <span className="text-xs font-medium max-w-[160px] truncate">{t.label}</span>
              <span className="relative ml-0.5 flex h-4 w-4 items-center justify-center shrink-0">
                {isDirty && (
                  <span
                    className="absolute h-1.5 w-1.5 rounded-full bg-amber-500 group-hover:opacity-0 transition-opacity"
                    title="Alterações não salvas"
                  />
                )}
                <button
                  type="button"
                  aria-label="Fechar aba"
                  onClick={(e) => {
                    e.stopPropagation()
                    askClose(t.id, e.clientX, e.clientY)
                  }}
                  className="flex h-4 w-4 items-center justify-center rounded opacity-0 group-hover:opacity-100 hover:bg-muted transition-all hover:text-foreground"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            </div>
          )
        })}
      </div>

      {/* seta direita */}
      <button
        type="button"
        aria-label="Rolar abas para a direita"
        onClick={() => scrollBy('right')}
        className={cn(
          arrowCls,
          canR
            ? 'hover:bg-white/50 dark:hover:bg-white/10 hover:text-foreground'
            : 'opacity-0 pointer-events-none',
        )}
      >
        <ChevronRight className="h-4 w-4" />
      </button>

      {/* à direita: limpar (com abas) · data e hora · sino · menu do usuário */}
      <div className="flex shrink-0 items-center gap-1 pl-1.5">
        {tabs.length > 0 && (
          <button
            type="button"
            title="Fechar todas as abas"
            onClick={(e) => setClearAt({ x: e.clientX, y: e.clientY })}
            className="inline-flex h-[26px] items-center gap-1.5 rounded-md border border-[var(--vidro-borda)] bg-[var(--vidro-controle)] px-2.5 text-xs font-medium text-muted-foreground shadow-[inset_0_1px_0_var(--vidro-spec)] hover:text-foreground hover:border-foreground/25 transition-colors"
          >
            <Eraser className="h-3.5 w-3.5" />
            Limpar
          </button>
        )}
        {tabs.length > 0 && <span className="mx-1 h-[18px] w-px shrink-0 bg-foreground/10" />}
        <Relogio />
        <NotificationBell />
        <UserMenu />
      </div>

      {/* menu de contexto (botão direito) — portado para o body (blur do vidro funciona) */}
      {menu &&
        createPortal(
          <div
            data-ws-menu
            className="glass fixed z-50 min-w-[160px] rounded-xl p-1 text-xs"
            style={{ top: menu.y, left: menu.x }}
          >
            <button
              type="button"
              onClick={() => {
                const m = menu
                setMenu(null)
                askClose(m.id, m.x, m.y)
              }}
              className="flex w-full items-center rounded px-2 py-1.5 hover:bg-muted text-left"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={() => {
                closeOthers(menu.id)
                setMenu(null)
              }}
              className="flex w-full items-center rounded px-2 py-1.5 hover:bg-muted text-left disabled:opacity-40"
              disabled={tabs.length <= 1}
            >
              Fechar outras
            </button>
            <button
              type="button"
              onClick={() => {
                closeAll()
                setMenu(null)
              }}
              className="flex w-full items-center rounded px-2 py-1.5 hover:bg-muted text-left text-destructive"
            >
              Fechar todas
            </button>
          </div>,
          document.body,
        )}

      {/* confirmação de limpar área de trabalho — portada para o body */}
      {clearAt &&
        createPortal(
          <div
            data-ws-menu
            className="glass fixed z-50 w-60 rounded-xl p-3 text-xs"
            style={{ top: clearAt.y + 8, left: Math.max(8, clearAt.x - 220) }}
          >
            <p className="font-medium mb-0.5">Limpar área de trabalho?</p>
            <p className="text-muted-foreground">
              Fecha as {tabs.length} aba{tabs.length !== 1 ? 's' : ''} aberta
              {tabs.length !== 1 ? 's' : ''}.
            </p>
            {dirtyCount > 0 && (
              <p className="mt-1.5 text-amber-600 dark:text-amber-400">
                {dirtyCount} com alterações não salvas serão descartadas.
              </p>
            )}
            <div className="mt-2.5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearAt(null)}
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  closeAll()
                  setClearAt(null)
                }}
                className="inline-flex items-center h-7 rounded-md bg-primary px-3 font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Fechar todas
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* confirmação de fechar aba com alterações não salvas — portada para o body */}
      {closeAsk &&
        createPortal(
          <div
            data-ws-menu
            className="glass fixed z-50 w-60 rounded-xl p-3 text-xs"
            style={{ top: closeAsk.y + 8, left: Math.max(8, closeAsk.x - 220) }}
          >
            <p className="font-medium mb-0.5">Fechar sem salvar?</p>
            <p className="text-amber-600 dark:text-amber-400">
              Esta aba tem alterações não salvas que serão descartadas.
            </p>
            <div className="mt-2.5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCloseAsk(null)}
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  close(closeAsk.id)
                  setCloseAsk(null)
                }}
                className="inline-flex items-center h-7 rounded-md bg-destructive px-3 font-medium text-destructive-foreground hover:bg-destructive/90 transition-colors"
              >
                Descartar e fechar
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
