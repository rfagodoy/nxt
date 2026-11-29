'use client'

import { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Ban, Loader2, X, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch, apiJson } from '@/lib/http'

interface Efeito {
  effectId: string
  descricao: string
  requerConfirmacao: boolean
  aviso?: string
}

/** Outro processo em andamento que usa o que este produziu. */
interface Dependente {
  instanceId: string
  numero: number | null
  processName: string
  status: string
  etapaAtual: string | null
}

/** Cancela uma instância de processo, com MOTIVO obrigatório. Substitui o antigo
 *  `confirm()` do painel de erros: cancelar interrompe o trabalho de outras pessoas,
 *  então o porquê precisa ficar no histórico — e quem tinha tarefa pendente é avisado.
 *  Modal portado para o body (superfícies com backdrop-filter prendem `fixed` filhos). */
export function CancelInstanceButton({
  instanceId,
  processName,
  onCancelled,
  compact,
  controle,
}: {
  instanceId: string
  processName?: string
  onCancelled: () => void
  /** botão de linha de tabela (ícone + rótulo curto) */
  compact?: boolean
  /** aberto de fora (menu "⋯" da lista): sem botão próprio, a janela abre e fecha por aqui */
  controle?: { aberto: boolean; fechar: () => void }
}) {
  const [openInterno, setOpenInterno] = useState(false)
  const open = controle ? controle.aberto : openInterno
  const setOpen = (v: boolean) => {
    if (controle) {
      if (!v) controle.fechar()
    } else setOpenInterno(v)
  }
  const [submitting, setSubmitting] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [mounted, setMounted] = useState(false)
  /* O que o cancelamento vai desfazer no domínio. Cancelar um processo de contrato
     mexe no contrato — quem clica precisa ver isso ANTES, não descobrir depois. */
  const [efeitos, setEfeitos] = useState<Efeito[] | null>(null)
  const [dependentes, setDependentes] = useState<Dependente[]>([])
  const [ciente, setCiente] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])

  const carregarPrevia = useCallback(async () => {
    setEfeitos(null)
    setDependentes([])
    setCiente(false)
    const p = await apiJson<{ efeitos: Efeito[]; dependentes: Dependente[] }>(
      `/api/instances/${instanceId}/cancel-preview`,
    ).catch(() => null)
    setEfeitos(p?.efeitos ?? [])
    setDependentes(p?.dependentes ?? [])
  }, [instanceId])

  const submit = async () => {
    if (!reason.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await apiFetch(`/api/instances/${instanceId}/cancel`, {
        method: 'PATCH',
        body: JSON.stringify({ reason: reason.trim(), confirmar: ciente }),
      })
      if (!res.ok) {
        const e = await res.json().catch(() => null)
        setError(e?.message || 'Não foi possível cancelar.')
        return
      }
      setOpen(false)
      onCancelled()
    } finally {
      setSubmitting(false)
    }
  }

  /* Aberto pelo menu: prepara a janela como o clique no botão faria. */
  const abertoDeFora = !!controle?.aberto
  useEffect(() => {
    if (!abertoDeFora) return
    setReason('')
    setError(null)
    void carregarPrevia()
  }, [abertoDeFora, carregarPrevia])

  return (
    <>
      {!controle && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            setOpen(true)
            setReason('')
            setError(null)
            void carregarPrevia()
          }}
          title="Cancelar este processo"
          className={
            compact
              ? 'inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-red-600 dark:hover:text-red-400 hover:bg-muted transition-colors'
              : 'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors'
          }
        >
          <Ban className="h-3.5 w-3.5" />
          Cancelar
        </button>
      )}

      {open &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="absolute inset-0 bg-black/40"
              onClick={() => !submitting && setOpen(false)}
            />
            <div className="glass relative w-full max-w-md rounded-xl p-4 text-popover-foreground shadow-xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <Ban className="h-4 w-4" />
                    Cancelar processo
                  </h2>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {processName ? `"${processName}" ` : ''}será encerrado e as tarefas pendentes
                    saem das caixas de quem as tinha.
                  </p>
                </div>
                <button
                  aria-label="Fechar"
                  type="button"
                  onClick={() => !submitting && setOpen(false)}
                  className="text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* prévia dos efeitos no domínio */}
              {efeitos === null ? (
                <p className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Verificando o que este processo produziu…
                </p>
              ) : (
                efeitos.length > 0 && (
                  <div className="mt-3 rounded-lg border bg-muted/20 p-2.5 space-y-1.5">
                    <p className="text-[11px] font-medium">Ao cancelar, também será desfeito:</p>
                    <ul className="space-y-1">
                      {efeitos.map((e) => (
                        <li key={e.effectId} className="text-[11px] text-muted-foreground">
                          <span className="text-foreground">· {e.descricao}</span>
                          {e.aviso && (
                            <span className="block ml-2 text-amber-600 dark:text-amber-400">
                              <AlertTriangle className="h-3 w-3 inline mr-1" />
                              {e.aviso}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                    {efeitos.some((e) => e.requerConfirmacao) && dependentes.length === 0 && (
                      <label className="flex items-start gap-2 pt-1 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-3.5 w-3.5 accent-primary"
                          checked={ciente}
                          onChange={(ev) => setCiente(ev.target.checked)}
                        />
                        <span>
                          Estou ciente de que isto altera um contrato que já vale para fora da
                          empresa.
                        </span>
                      </label>
                    )}
                  </div>
                )
              )}

              {/* outros processos usando o mesmo contrato — o risco que não se vê */}
              {dependentes.length > 0 && (
                <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-2.5 space-y-1.5 dark:border-amber-900 dark:bg-amber-950/40">
                  <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="h-3 w-3 inline mr-1" />
                    {dependentes.length === 1
                      ? 'Outro processo em andamento usa'
                      : `${dependentes.length} processos em andamento usam`}{' '}
                    o que este produziu:
                  </p>
                  <ul className="space-y-0.5">
                    {dependentes.map((d) => (
                      <li
                        key={d.instanceId}
                        className="text-[11px] text-amber-800 dark:text-amber-300"
                      >
                        · {d.numero != null ? `#${d.numero} ` : ''}
                        <span className="font-medium">{d.processName}</span>
                        {d.etapaAtual && (
                          <span className="opacity-80">
                            {' '}
                            — parado em &quot;{d.etapaAtual}&quot;
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  <label className="flex items-start gap-2 pt-1 text-[11px] cursor-pointer text-amber-900 dark:text-amber-200">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-3.5 w-3.5 accent-primary"
                      checked={ciente}
                      onChange={(ev) => setCiente(ev.target.checked)}
                    />
                    <span>
                      Estou ciente de que esses processos ficarão apontando para algo que deixou de
                      valer.
                    </span>
                  </label>
                </div>
              )}

              <div className="mt-3">
                <label className="text-xs font-medium mb-1.5 block">
                  Motivo <span className="text-destructive">*</span>
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  autoFocus
                  placeholder="Explique por que está cancelando (fica no histórico do processo)…"
                  className="flex w-full rounded-md border border-input bg-background px-2.5 py-2 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring transition-colors"
                />
              </div>

              {error && <p className="mt-2 text-[12px] text-destructive">{error}</p>}

              <div className="mt-4 flex items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setOpen(false)}
                  disabled={submitting}
                >
                  Voltar
                </Button>
                <Button
                  size="sm"
                  onClick={submit}
                  disabled={
                    submitting ||
                    !reason.trim() ||
                    ((!!efeitos?.some((e) => e.requerConfirmacao) || dependentes.length > 0) &&
                      !ciente)
                  }
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Ban className="h-4 w-4" />
                  )}
                  Cancelar processo
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
