'use client'

import { Archive } from 'lucide-react'
import { cn } from '@/lib/utils'

/* "Mostrar arquivados" (L-04, decisão do PO de 29/11/2026): contrato, parceiro e workflow
   não se excluem mais — arquivam. As listas escondem o arquivado por padrão; esta chave
   o traz de volta, para consultar ou (admin) restaurar. */
export function MostrarArquivados({
  ligado,
  onChange,
  className,
}: {
  ligado: boolean
  onChange: (v: boolean) => void
  className?: string
}) {
  return (
    <label
      className={cn(
        'inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none',
        className,
      )}
    >
      <input
        type="checkbox"
        className="h-3.5 w-3.5 accent-primary"
        checked={ligado}
        onChange={(e) => onChange(e.target.checked)}
      />
      <Archive className="h-3.5 w-3.5" aria-hidden />
      Mostrar arquivados
    </label>
  )
}

/** Faixa do registro arquivado, com o Restaurar para o admin. */
export function FaixaDeArquivado({
  quando,
  quem,
  podeRestaurar,
  restaurando,
  onRestaurar,
}: {
  quando: string | Date
  quem?: string | null
  podeRestaurar: boolean
  restaurando?: boolean
  onRestaurar: () => void
}) {
  const d = new Date(quando)
  const texto = `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"
    >
      <Archive className="h-4 w-4 shrink-0" aria-hidden />
      <span className="flex-1">
        Arquivado em {texto}
        {quem ? ` por ${quem}` : ''}. Não aparece nas listas e não pode ser alterado.
      </span>
      {podeRestaurar && (
        <button
          type="button"
          disabled={restaurando}
          onClick={onRestaurar}
          className="rounded-md border border-amber-600/40 px-2.5 py-1 text-xs font-medium hover:bg-amber-500/20 disabled:opacity-50"
        >
          {restaurando ? 'Restaurando…' : 'Restaurar'}
        </button>
      )}
    </div>
  )
}
