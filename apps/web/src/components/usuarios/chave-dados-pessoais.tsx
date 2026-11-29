'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { apiFetch, motivoDoErro } from '@/lib/http'
import { cn } from '@/lib/utils'
import { situacaoDaPermissao, ROTULO_DA_PERMISSAO } from '@/lib/dados-pessoais'

/**
 * Chave "ver dados pessoais" na lista de Usuários (LGPD, P-03). Só o admin chega a esta
 * tela; a API grava a marca e o registro de LGPD juntos. O admin vê sempre, então para
 * ele não há chave — só o selo.
 */
export function ChaveDadosPessoais({
  usuario,
}: {
  usuario: { id: string; name: string; role: string; podeVerDadosPessoais?: boolean }
}) {
  const [pode, setPode] = useState(!!usuario.podeVerDadosPessoais)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const situacao = situacaoDaPermissao({ role: usuario.role, podeVerDadosPessoais: pode })

  if (situacao === 'sempre') {
    return (
      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
        {ROTULO_DA_PERMISSAO.sempre}
      </span>
    )
  }

  async function alternar() {
    setGravando(true)
    setErro(null)
    try {
      const res = await apiFetch(`/api/lgpd/usuarios/${usuario.id}/dados-pessoais`, {
        method: 'PATCH',
        body: JSON.stringify({ permitir: !pode }),
      })
      if (!res.ok) {
        setErro(await motivoDoErro(res, 'Não foi possível mudar a permissão.'))
        return
      }
      setPode(!pode)
    } catch {
      setErro('Não foi possível mudar a permissão. Tente novamente.')
    } finally {
      setGravando(false)
    }
  }

  return (
    <span className="inline-flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        role="switch"
        aria-checked={pode}
        disabled={gravando}
        onClick={() => void alternar()}
        aria-label={`${usuario.name} pode ver os dados pessoais de parceiros`}
        title={
          pode
            ? 'Retirar a permissão de ver dados pessoais'
            : 'Permitir ver dados pessoais (CPF, RG, contatos, endereços, bancos e sócios)'
        }
        className={cn(
          'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
          pode ? 'bg-primary' : 'bg-muted-foreground/30',
        )}
      >
        <span
          className={cn(
            'inline-block h-3 w-3 rounded-full bg-white shadow transition-transform',
            pode ? 'translate-x-3.5' : 'translate-x-0.5',
          )}
        />
      </button>
      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
        {gravando ? (
          <Loader2 className="inline h-3 w-3 animate-spin" />
        ) : (
          ROTULO_DA_PERMISSAO[situacao]
        )}
      </span>
      {erro && (
        <span role="alert" className="text-[11px] text-red-600 dark:text-red-400">
          {erro}
        </span>
      )}
    </span>
  )
}
