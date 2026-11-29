'use client'

import { useState } from 'react'
import { X, Download, PencilLine, ShieldOff, Loader2 } from 'lucide-react'
import { apiFetch, motivoDoErro } from '@/lib/http'

/**
 * "Dados do titular" (LGPD art. 18, P-08) — só para o admin. Exportar, registrar pedido
 * de correção e eliminar (anonimizar). Todo pedido vai para o registro de LGPD, com o
 * protocolo e o canal — nunca com o nome ou o documento de quem pediu.
 */
export function DadosDoTitular({
  partnerId,
  nome,
  onClose,
  onAnonimizado,
}: {
  partnerId: string
  nome: string
  onClose: () => void
  onAnonimizado: () => void
}) {
  const [protocolo, setProtocolo] = useState('')
  const [canal, setCanal] = useState('')
  const [observacao, setObservacao] = useState('')
  const [confirmar, setConfirmar] = useState('')
  const [ocupado, setOcupado] = useState<null | 'exportar' | 'corrigir' | 'eliminar'>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const corpo = () =>
    JSON.stringify({
      protocolo: protocolo || undefined,
      canal: canal || undefined,
      observacao: observacao || undefined,
    })

  async function pedir(acao: 'exportacao' | 'correcao' | 'anonimizacao') {
    setErro(null)
    setAviso(null)
    const res = await apiFetch(`/api/lgpd/titular/parceiros/${partnerId}/${acao}`, {
      method: 'POST',
      body: corpo(),
    })
    if (!res.ok) {
      setErro(await motivoDoErro(res, 'Não foi possível atender o pedido.'))
      return null
    }
    return res
  }

  async function exportar() {
    setOcupado('exportar')
    try {
      const res = await pedir('exportacao')
      if (!res) return
      const blob = new Blob([JSON.stringify(await res.json(), null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `titular-${partnerId}.json`
      a.click()
      URL.revokeObjectURL(url)
      setAviso('Arquivo gerado e pedido registrado.')
    } catch {
      setErro('Não foi possível exportar. Tente novamente.')
    } finally {
      setOcupado(null)
    }
  }

  async function corrigir() {
    setOcupado('corrigir')
    try {
      if (await pedir('correcao'))
        setAviso(
          'Pedido de correção registrado. Faça a correção no cadastro: ela fica no histórico.',
        )
    } catch {
      setErro('Não foi possível registrar. Tente novamente.')
    } finally {
      setOcupado(null)
    }
  }

  async function eliminar() {
    setOcupado('eliminar')
    try {
      if (await pedir('anonimizacao')) onAnonimizado()
    } catch {
      setErro('Não foi possível eliminar. Tente novamente.')
    } finally {
      setOcupado(null)
    }
  }

  const campo =
    'h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
  const botao =
    'inline-flex items-center gap-1.5 h-8 rounded-md border px-3 text-xs font-medium hover:bg-muted disabled:opacity-40 transition-colors'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-titular"
        className="glass w-full max-w-lg rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 id="titulo-titular" className="text-sm font-semibold">
            Dados do titular — {nome}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 p-4 text-xs">
          <p className="text-muted-foreground">
            Atendimento a pedido do titular (LGPD, art. 18). Informe o protocolo e o canal do
            pedido; eles ficam no registro de LGPD. Não escreva aqui nome, CPF nem contato de quem
            pediu.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="font-medium">Protocolo</span>
              <input
                value={protocolo}
                onChange={(e) => setProtocolo(e.target.value)}
                maxLength={60}
                className={campo}
                placeholder="Ex.: LGPD-2026-001"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Canal</span>
              <input
                value={canal}
                onChange={(e) => setCanal(e.target.value)}
                maxLength={60}
                className={campo}
                placeholder="Ex.: e-mail do encarregado"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium">Observação</span>
            <textarea
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              maxLength={500}
              rows={2}
              className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs shadow-sm resize-none"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!!ocupado}
              onClick={() => void exportar()}
              className={botao}
            >
              {ocupado === 'exportar' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Exportar dados
            </button>
            <button
              type="button"
              disabled={!!ocupado}
              onClick={() => void corrigir()}
              className={botao}
            >
              {ocupado === 'corrigir' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PencilLine className="h-3.5 w-3.5" />
              )}
              Registrar pedido de correção
            </button>
          </div>

          <div className="rounded-lg border border-red-200 p-3 space-y-2 dark:border-red-900">
            <p className="font-semibold text-red-700 dark:text-red-400">Eliminar dados pessoais</p>
            <p className="text-muted-foreground">
              Apaga documento de pessoa física, RG, nascimento, contatos, endereços, dados bancários
              e sócios. Não dá para desfazer. Não é possível enquanto houver contrato em andamento
              com este parceiro.
            </p>
            <label className="block space-y-1">
              <span>
                Para confirmar, escreva <strong>ELIMINAR</strong>
              </span>
              <input
                value={confirmar}
                onChange={(e) => setConfirmar(e.target.value)}
                className={campo}
              />
            </label>
            <button
              type="button"
              disabled={!!ocupado || confirmar.trim().toUpperCase() !== 'ELIMINAR'}
              onClick={() => void eliminar()}
              className="inline-flex items-center gap-1.5 h-8 rounded-md bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-40 transition-colors"
            >
              {ocupado === 'eliminar' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldOff className="h-3.5 w-3.5" />
              )}
              Eliminar dados
            </button>
          </div>

          {erro && (
            <p role="alert" className="text-destructive">
              {erro}
            </p>
          )}
          {aviso && (
            <p role="status" className="text-emerald-700 dark:text-emerald-400">
              {aviso}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
