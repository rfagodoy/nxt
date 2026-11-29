'use client'

import { useState } from 'react'
import { Archive } from 'lucide-react'
import { apiFetch, motivoDoErro } from '@/lib/http'
import { useSession } from '@/lib/session-context'
import { ConfirmDialog, NoticeDialog } from '@/components/ui/confirm-dialog'
import { FaixaDeArquivado } from '@/components/list/mostrar-arquivados'

/* Arquivar / Restaurar no detalhe do contrato e do parceiro (L-04, decisão do PO de
   29/11/2026). "Excluir" não existe mais: arquivar tira o registro das listas, dos avisos e
   da rotina automática sem apagar nada; só o administrador arquiva e restaura. */

export interface EstadoDeArquivo {
  arquivadoEm: string | null
  arquivadoPor: string | null
}

export const estadoDeArquivo = (
  r: Record<string, unknown> | null | undefined,
): EstadoDeArquivo => ({
  arquivadoEm: (r?.arquivadoEm as string | null | undefined) ?? null,
  arquivadoPor: (r?.arquivadoPor as string | null | undefined) ?? null,
})

type Recurso = 'contracts' | 'partners'
const NOME: Record<Recurso, string> = { contracts: 'contrato', partners: 'parceiro' }

export function useArquivamento(
  recurso: Recurso,
  id: string,
  estado: EstadoDeArquivo,
  aoMudar: () => void,
) {
  const { data: session } = useSession()
  const isAdmin = session?.user?.role === 'admin'
  const [confirmando, setConfirmando] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const nome = NOME[recurso]

  const chamar = async (acao: 'arquivar' | 'restaurar') => {
    setOcupado(true)
    try {
      const res = await apiFetch(`/api/${recurso}/${id}/${acao}`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      if (!res.ok) {
        setErro(await motivoDoErro(res, `Não foi possível ${acao} o ${nome}.`))
        return
      }
      aoMudar()
    } catch {
      setErro('Não foi possível conectar ao servidor.')
    } finally {
      setOcupado(false)
    }
  }

  const botao =
    isAdmin && !estado.arquivadoEm ? (
      <button
        type="button"
        onClick={() => setConfirmando(true)}
        disabled={ocupado}
        className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs text-muted-foreground hover:text-destructive hover:border-destructive/40 transition-colors disabled:opacity-50"
        title={`Arquivar ${nome}`}
      >
        <Archive className="h-3.5 w-3.5" />
        Arquivar…
      </button>
    ) : null

  const faixa = estado.arquivadoEm ? (
    <FaixaDeArquivado
      quando={estado.arquivadoEm}
      quem={estado.arquivadoPor}
      podeRestaurar={isAdmin}
      restaurando={ocupado}
      onRestaurar={() => void chamar('restaurar')}
    />
  ) : null

  const dialogos = (
    <>
      <ConfirmDialog
        open={confirmando}
        tone="danger"
        title={`Arquivar ${nome}`}
        confirmLabel="Arquivar"
        description={
          <>
            O {nome} sai das listas, das buscas e dos avisos. <b>Nada é apagado</b>: os dados, os
            anexos e o histórico ficam guardados, e um administrador pode restaurá-lo.
          </>
        }
        onConfirm={() => chamar('arquivar')}
        onClose={() => setConfirmando(false)}
      />
      <NoticeDialog
        open={!!erro}
        tone="error"
        message={erro ?? undefined}
        onClose={() => setErro(null)}
      />
    </>
  )

  return { botao, faixa, dialogos, arquivado: !!estado.arquivadoEm }
}
