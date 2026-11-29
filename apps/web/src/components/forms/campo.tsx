'use client'

import { createContext, useContext, useEffect, useId, useRef } from 'react'
import { ligarCampo } from '@/lib/foco-no-erro'

/** Rótulos dos campos que faltam no formulário (F-02). O formulário fornece; o `Field` se
 *  marca com `aria-invalid` quando o seu rótulo está aqui. Vazio = nada marcado. */
export const CamposComErroContexto = createContext<ReadonlySet<string>>(new Set())

/** Liga o rótulo do `Field` ao primeiro controle de dentro (F-04) e marca o erro (F-02).
 *  Feito no DOM, depois de renderizar, porque o `Field` recebe controles de vários tipos
 *  (input, select, textarea, componentes próprios) e nem todos aceitam `id` por prop. */
export function useCampoLigado(rotulo: string) {
  const base = useId()
  const campoId = `campo-${base}`
  const rotuloId = `rotulo-${base}`
  const invalido = useContext(CamposComErroContexto).has(rotulo)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const controle = ref.current?.querySelector<HTMLElement>(
      'input:not([type="hidden"]), select, textarea',
    )
    if (controle) ligarCampo(controle, { campoId, rotuloId, invalido })
  })
  return { ref, campoId, rotuloId, invalido }
}
