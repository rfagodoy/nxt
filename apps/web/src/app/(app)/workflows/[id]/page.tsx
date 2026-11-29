'use client'

import { useEffect, useState, useCallback } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Zap, Play, Pencil, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { apiFetch, apiJson } from '@/lib/http'
import { NoticeDialog } from '@/components/ui/confirm-dialog'
import { useIniciarProcesso } from '@/lib/iniciar-processo'
import { EscolherContrato } from '@/components/processes/escolher-contrato'
import { nasceDeContrato } from '@nxt/types'
import type { ProcessFormSchema } from '@nxt/types'

interface Process {
  id: string
  name: string
  description?: string | null
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED'
  version: number
  /** Tipo do workflow — rotula o ícone da aba da atividade que o "Iniciar" abre. */
  kind?: string | null
  formSchema: ProcessFormSchema
}

/** Superfície de EXECUÇÃO do processo. O desenho/configuração vivem no editor
 *  (storyboard) — o clique no nome vai pra lá. Aqui só se INICIA uma instância: o
 *  "Iniciar" cria o processo e ABRE a primeira atividade como aba, igual ao botão
 *  "Novo processo" e igual a abrir uma tarefa pela caixa de Tarefas.
 *
 *  ⚠️ O `?iniciar=1` que iniciava sozinho ao CARREGAR a página foi retirado: ele
 *  criava um processo a cada recarga, volta de histórico ou restauração de aba —
 *  em silêncio. Iniciar é efeito de CLIQUE. */
export default function ProcessRunPage() {
  const params = useParams<{ id: string }>()
  const id = params.id

  const [proc, setProc] = useState<Process | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [iniciandoAgora, setIniciandoAgora] = useState(false)
  /** Aditivo/Encerramento: "Qual contrato?" antes de iniciar. */
  const [pedeContrato, setPedeContrato] = useState(false)
  const iniciarProcesso = useIniciarProcesso()

  const load = useCallback(async () => {
    setProc(await apiJson<Process>(`/api/processes/${id}`))
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  /* Dialog do DS no lugar do alert() nativo (auditoria 2026-08-21). */
  const [aviso, setAviso] = useState<string | null>(null)

  /* MESMO caminho do botão "Novo processo": cria a instância e abre a primeira
     atividade como aba. Quando não há atividade para você (o processo terminou
     sozinho, ou travou), o desfecho vira aviso — nunca silêncio. */
  const iniciar = async (contratoId?: string) => {
    if (!proc) return
    if (nasceDeContrato(proc.kind) && !contratoId) {
      setPedeContrato(true)
      return
    }
    setIniciandoAgora(true)
    const desfecho = await iniciarProcesso(
      { id: proc.id, name: proc.name, kind: proc.kind },
      contratoId ? { contratoId } : undefined,
    )
    setIniciandoAgora(false)
    setPedeContrato(false)
    if (desfecho) setAviso(desfecho.msg)
  }
  const activate = async () => {
    setBusy(true)
    try {
      const res = await apiFetch(`/api/processes/${id}/activate`, { method: 'PATCH' })
      if (!res.ok) {
        const e = await res.json().catch(() => null)
        setAviso(e?.message || 'Não foi possível ativar o workflow.')
        return
      }
      await load()
    } finally {
      setBusy(false)
    }
  }

  if (proc === undefined) {
    return (
      <div className="flex items-center justify-center py-16 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin mr-2" /> Carregando…
      </div>
    )
  }
  if (proc === null) {
    return (
      <div className="space-y-3">
        <Link
          href="/workflows"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Workflows
        </Link>
        <p className="text-sm">Workflow não encontrado.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <Link
        href="/workflows"
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Workflows
      </Link>

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold tracking-tight truncate">{proc.name}</h1>
            <Badge
              variant={proc.status === 'ACTIVE' ? 'default' : 'secondary'}
              className="text-[11px]"
            >
              {proc.status === 'ACTIVE'
                ? 'Ativo'
                : proc.status === 'DRAFT'
                  ? 'Rascunho'
                  : 'Arquivado'}
            </Badge>
            <span className="text-[11px] text-muted-foreground">v{proc.version}</span>
          </div>
          {proc.description && (
            <p className="text-xs text-muted-foreground mt-1">{proc.description}</p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {proc.status === 'DRAFT' && (
            <Button size="sm" onClick={activate} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              Ativar
            </Button>
          )}
          {
            <Link
              href={`/workflows/${id}/edit`}
              className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs hover:bg-muted transition-colors"
            >
              <Pencil className="h-3.5 w-3.5" /> Editar
            </Link>
          }
          {proc.status === 'ACTIVE' && (
            <Button size="sm" onClick={() => void iniciar()} disabled={iniciandoAgora}>
              {iniciandoAgora ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              Iniciar
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-xl border bg-card shadow-sm px-6 py-10 text-center">
        {proc.status === 'ACTIVE' ? (
          <>
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-primary/10">
              <Play className="h-5 w-5 text-primary" />
            </div>
            <p className="text-sm font-semibold">Pronto para executar</p>
            <p className="text-xs text-muted-foreground mt-1">
              Clique em “Iniciar” para rodar uma nova instância deste workflow.
            </p>
          </>
        ) : (
          <>
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-muted">
              <Zap className="h-5 w-5 text-muted-foreground" />
            </div>
            <p className="text-sm font-semibold">Workflow em rascunho</p>
            <p className="text-xs text-muted-foreground mt-1">
              Ative o workflow para poder executá-lo, ou abra o editor para ajustá-lo.
            </p>
          </>
        )}
      </div>

      <NoticeDialog open={!!aviso} message={aviso} onClose={() => setAviso(null)} />
      {pedeContrato && proc && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
          onClick={() => setPedeContrato(false)}
        >
          <div
            className="glass w-full max-w-md rounded-2xl text-foreground overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <EscolherContrato
              processoId={proc.id}
              processo={proc.name}
              onVoltar={() => setPedeContrato(false)}
              iniciando={iniciandoAgora ? '…' : null}
              onEscolher={(c) => void iniciar(c.id)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
