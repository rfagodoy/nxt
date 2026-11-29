'use client'

import { useCallback, useEffect, useState } from 'react'
import { RotateCcw, Loader2 } from 'lucide-react'
import { apiFetch, apiJson, motivoDoErro } from '@/lib/http'
import { cn } from '@/lib/utils'
import { DENS_CEL, DENS_CAB, DENS_TABELA } from '@/lib/densidade'
import { ConfirmDialog, NoticeDialog } from '@/components/ui/confirm-dialog'

/* Importações feitas e "Desfazer importação" (L-09, decisão do PO de 29/11/2026).
   Cada importação é um lote: quem, quando, arquivo (com o resumo SHA-256), contagens e
   duração. Desfazer arquiva o que o lote criou e devolve o "antes" do que ele atualizou —
   nada é apagado. Se algum registro foi alterado depois, o sistema recusa e diz quais. */

export interface Lote {
  id: string
  tipo: 'parceiros' | 'contratos'
  modo: string
  arquivoNome: string
  arquivoSha256: string
  autor: string
  iniciadoEm: string
  concluidoEm: string | null
  duracaoMs: number | null
  total: number
  criados: number
  atualizados: number
  ignorados: number
  erros: number
  desfeitoEm: string | null
  desfeitoPor: string | null
}

/** SHA-256 dos bytes do arquivo, em hexadecimal (vai para o registro do lote). */
export async function sha256DoArquivo(bytes: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const dataHora = (s: string) => {
  const d = new Date(s)
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}
const duracao = (ms: number | null) =>
  ms == null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`

export function ImportacoesFeitas({ recarregarEm }: { recarregarEm: number }) {
  const [lotes, setLotes] = useState<Lote[] | null>(null)
  const [desfazendo, setDesfazendo] = useState<Lote | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [aviso, setAviso] = useState<{ msg: string; tom: 'error' | 'info' } | null>(null)

  const carregar = useCallback(async () => {
    setLotes((await apiJson<Lote[]>('/api/import/lotes').catch(() => null)) ?? [])
  }, [])
  useEffect(() => {
    void carregar()
  }, [carregar, recarregarEm])

  const confirmar = async () => {
    if (!desfazendo) return
    setOcupado(desfazendo.id)
    try {
      const res = await apiFetch(`/api/import/lotes/${desfazendo.id}/desfazer`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      if (!res.ok) {
        setAviso({
          tom: 'error',
          msg: await motivoDoErro(res, 'Não foi possível desfazer a importação.'),
        })
        return
      }
      setAviso({
        tom: 'info',
        msg: 'Importação desfeita. O que ela criou foi arquivado e o que ela atualizou voltou ao que era.',
      })
      await carregar()
    } catch {
      setAviso({ tom: 'error', msg: 'Não foi possível conectar ao servidor.' })
    } finally {
      setOcupado(null)
    }
  }

  if (!lotes?.length) return null
  return (
    <section
      className="rounded-xl border bg-card shadow-sm overflow-clip"
      aria-labelledby="importacoes-feitas"
    >
      <h2 id="importacoes-feitas" className="px-4 py-2.5 text-sm font-semibold border-b">
        Importações feitas
      </h2>
      <div className="overflow-auto">
        <table className={cn('min-w-full', DENS_TABELA)}>
          <thead>
            <tr className="bg-muted/40 text-left text-[11px] text-muted-foreground">
              {[
                'Quando',
                'Tipo',
                'Arquivo',
                'Quem',
                'Criados',
                'Atualizados',
                'Erros',
                'Duração',
                '',
              ].map((t) => (
                <th key={t} className={cn(DENS_CAB, 'font-medium')}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lotes.map((l) => (
              <tr key={l.id} className="border-t text-xs">
                <td className={cn(DENS_CEL, 'whitespace-nowrap tabular-nums')}>
                  {dataHora(l.iniciadoEm)}
                </td>
                <td className={DENS_CEL}>{l.tipo === 'parceiros' ? 'Parceiros' : 'Contratos'}</td>
                <td
                  className={cn(DENS_CEL, 'max-w-[220px] truncate')}
                  title={`SHA-256: ${l.arquivoSha256}`}
                >
                  {l.arquivoNome}
                </td>
                <td className={DENS_CEL}>{l.autor}</td>
                <td className={cn(DENS_CEL, 'tabular-nums')}>{l.criados}</td>
                <td className={cn(DENS_CEL, 'tabular-nums')}>{l.atualizados}</td>
                <td className={cn(DENS_CEL, 'tabular-nums')}>{l.erros}</td>
                <td className={cn(DENS_CEL, 'tabular-nums')}>{duracao(l.duracaoMs)}</td>
                <td className={cn(DENS_CEL, 'text-right whitespace-nowrap')}>
                  {l.desfeitoEm ? (
                    <span className="text-muted-foreground">
                      Desfeita em {dataHora(l.desfeitoEm)}
                      {l.desfeitoPor ? ` por ${l.desfeitoPor}` : ''}
                    </span>
                  ) : (
                    l.concluidoEm &&
                    l.criados + l.atualizados > 0 && (
                      <button
                        type="button"
                        onClick={() => setDesfazendo(l)}
                        disabled={ocupado === l.id}
                        className="inline-flex items-center gap-1 rounded-md border px-2 h-[var(--lista-acao)] hover:bg-muted disabled:opacity-50"
                      >
                        {ocupado === l.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5" />
                        )}
                        Desfazer…
                      </button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmDialog
        open={!!desfazendo}
        tone="danger"
        title="Desfazer importação"
        confirmLabel="Desfazer"
        description={
          <>
            Desfazer a importação de <b>{desfazendo ? dataHora(desfazendo.iniciadoEm) : ''}</b> (
            {desfazendo?.arquivoNome})? Os {desfazendo?.criados ?? 0} registro(s) criados serão{' '}
            <b>arquivados</b> e os {desfazendo?.atualizados ?? 0} atualizados voltam ao que eram.
            Nada é apagado. Se algum deles foi alterado depois da importação, nada será desfeito e o
            sistema dirá quais.
          </>
        }
        onConfirm={confirmar}
        onClose={() => setDesfazendo(null)}
      />
      <NoticeDialog
        open={!!aviso}
        tone={aviso?.tom ?? 'error'}
        message={aviso?.msg}
        onClose={() => setAviso(null)}
      />
    </section>
  )
}
