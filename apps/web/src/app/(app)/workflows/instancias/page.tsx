'use client'

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  RotateCw,
  XCircle,
  CheckCircle2,
  ArrowLeft,
  ChevronRight,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { DENS_CEL, DENS_CAB, DENS_TABELA } from '@/lib/densidade'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { CancelInstanceButton } from '@/components/processes/cancel-instance-button'
import { apiFetch, apiJson } from '@/lib/http'

interface ErrInstance {
  id: string
  processName: string
  version: number
  status: string
  error: string | null
  stepName: string | null
  startedBy: string | null
  startedAt: string
  updatedAt: string
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

export default function InstanciasErroPage() {
  const [rows, setRows] = useState<ErrInstance[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const load = useCallback(async () => {
    const data = await apiJson<ErrInstance[]>('/api/instances?status=ERROR')
    setRows(data ?? [])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const retry = async (inst: ErrInstance) => {
    setBusy(inst.id)
    setNotice(null)
    try {
      const res = await apiFetch(`/api/instances/${inst.id}/retry`, { method: 'POST' })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        setNotice({ kind: 'err', text: body?.message || 'Não foi possível reprocessar.' })
        return
      }
      // Reprocessou: pode ter avançado/concluído, ou falhado de novo (segue em ERRO).
      setNotice(
        body?.errored
          ? { kind: 'err', text: `A etapa falhou novamente: ${body.errored}` }
          : { kind: 'ok', text: `Instância de "${inst.processName}" reprocessada com sucesso.` },
      )
      await load()
    } finally {
      setBusy(null)
    }
  }

  // O cancelamento mora no CancelInstanceButton (motivo obrigatório) — antes era um
  // `confirm()` nativo, que além de não registrar o porquê trava a automação do navegador.

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Link
              href="/workflows"
              className="text-muted-foreground hover:text-foreground transition-colors"
              title="Voltar aos processos"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <h1 className="text-base font-semibold tracking-tight">Instâncias com erro</h1>
          </div>
          <p className="text-[11px] text-muted-foreground ml-6">
            Processos interrompidos numa etapa automática — reprocesse após corrigir a causa, ou
            cancele
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} title="Recarregar">
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>
      </div>

      {notice && (
        <div
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px] ${
            notice.kind === 'ok'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
          }`}
        >
          {notice.kind === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span className="flex-1">{notice.text}</span>
          <button
            onClick={() => setNotice(null)}
            className="shrink-0 hover:opacity-70"
            title="Dispensar"
          >
            <XCircle className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="rounded-xl border bg-card shadow-sm overflow-auto rolagem-visivel">
        {rows === null ? (
          <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin mr-2" /> Carregando…
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            tone="success"
            title="Nenhuma instância com erro 🎉"
            description="Todos os processos em andamento estão saudáveis"
          />
        ) : (
          <table className={cn('w-full', DENS_TABELA)}>
            <thead>
              <tr className="border-b bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className={cn('text-left font-medium', DENS_CAB)}>Processo / etapa parada</th>
                <th className={cn('text-left font-medium', DENS_CAB)}>Causa do erro</th>
                <th className={cn('text-left font-medium w-40', DENS_CAB)}>Iniciado por</th>
                <th className={cn('text-left font-medium w-28', DENS_CAB)}>Atualizado</th>
                <th className={cn('text-right font-medium w-52', DENS_CAB)}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((inst) => (
                <tr key={inst.id} className="border-b last:border-0 align-top hover:bg-muted/30">
                  <td className={DENS_CEL}>
                    <p className="font-medium">
                      {inst.processName}{' '}
                      <span className="text-[11px] text-muted-foreground font-normal">
                        v{inst.version}
                      </span>
                    </p>
                    {inst.stepName && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground mt-0.5">
                        <ChevronRight className="h-3 w-3" />
                        {inst.stepName}
                      </span>
                    )}
                  </td>
                  <td className={DENS_CEL}>
                    <span className="inline-flex items-start gap-1.5 text-[12px] text-red-700 dark:text-red-300">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span className="max-w-md">{inst.error || 'Erro não especificado'}</span>
                    </span>
                  </td>
                  <td className={cn(DENS_CEL, 'text-muted-foreground text-[12px]')}>
                    {inst.startedBy || '—'}
                  </td>
                  <td
                    className={cn(DENS_CEL, 'text-muted-foreground text-[12px] whitespace-nowrap')}
                  >
                    {fmt(inst.updatedAt)}
                  </td>
                  <td className={DENS_CEL}>
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        size="sm"
                        disabled={busy === inst.id}
                        onClick={() => retry(inst)}
                        title="Reexecutar a etapa automática que falhou"
                      >
                        {busy === inst.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RotateCw className="h-3.5 w-3.5" />
                        )}
                        Reprocessar
                      </Button>
                      <CancelInstanceButton
                        instanceId={inst.id}
                        processName={inst.processName}
                        onCancelled={() => {
                          setNotice({
                            kind: 'ok',
                            text: `Instância de "${inst.processName}" cancelada.`,
                          })
                          void load()
                        }}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rows && rows.length > 0 && (
          <div className="flex items-center gap-3 border-t px-3 py-1.5 bg-muted/20 text-[11px] text-muted-foreground">
            <span className="font-semibold text-foreground tabular-nums">
              {rows.length} {rows.length === 1 ? 'instância' : 'instâncias'} com erro
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
