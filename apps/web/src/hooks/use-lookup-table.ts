'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { cacheRead, lerSetting, pushSetting, type LeituraSetting } from '@/lib/settings-store'

export interface LookupEntry {
  id: string
  code?: string
  label: string
  active: boolean
  referencia?: string // papéis: ENTIDADE (parte do contrato) | PESSOA (responsável)
  origem?: string // papéis: contexto (entidade: de onde vem · pessoa: onde é atribuído)
  classificacao?: string // tipos de unidade: Custo | Lucro | Neutro
  efeito?: string // tipos de aditivo: termino | valor | objeto | partes | nenhum
}

/** O que fazer com a resposta do backend. Só a resposta OK (vazia inclusive) torna a lista
 *  "carregada"; na falha (sem rede, 401, 500) ela é só o cache local — não semeia por cima
 *  do backend nem afirma que um item sumiu. */
export function depoisDoBackend(r: LeituraSetting<unknown>): {
  aplicar: boolean
  semear: boolean
  carregado: boolean
} {
  if (!r.ok) return { aplicar: false, semear: false, carregado: false }
  return { aplicar: r.valor !== null, semear: r.valor === null, carregado: true }
}

export function useLookupTable(storageKey: string, initialData: LookupEntry[]) {
  const [entries, setEntries] = useState<LookupEntry[]>([])
  const ref = useRef<LookupEntry[]>([])
  const loaded = useRef(false)
  /** o backend respondeu OK (antes disso, ou se ele falhou, a lista pode ser só o cache local) */
  const [carregado, setCarregado] = useState(false)
  const changeEvent = `${storageKey}:change`

  const apply = useCallback((next: LookupEntry[]) => {
    ref.current = next
    setEntries(next)
  }, [])

  const persist = useCallback(
    (next: LookupEntry[]) => {
      apply(next)
      pushSetting(storageKey, next) // cache local + backend
      window.dispatchEvent(new Event(changeEvent))
    },
    [apply, storageKey, changeEvent],
  )

  useEffect(() => {
    if (!loaded.current) {
      loaded.current = true
      const cached = cacheRead<LookupEntry[] | null>(storageKey, null)
      apply(cached ?? initialData)
    }

    // hidrata do backend; se vazio, semeia o default (cache atual ou initialData)
    void lerSetting<LookupEntry[]>(storageKey).then((r) => {
      const d = depoisDoBackend(r)
      if (d.aplicar && r.ok && r.valor) apply(r.valor)
      if (d.semear) pushSetting(storageKey, ref.current)
      if (d.carregado) setCarregado(true)
    })

    const handler = () => {
      const fresh = cacheRead<LookupEntry[] | null>(storageKey, null)
      if (fresh) apply(fresh)
    }
    window.addEventListener(changeEvent, handler)
    return () => window.removeEventListener(changeEvent, handler)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const add = useCallback(
    (entry: Omit<LookupEntry, 'id'>) =>
      persist([...ref.current, { ...entry, id: `e_${Date.now()}` }]),
    [persist],
  )
  const remove = useCallback(
    (id: string) => persist(ref.current.filter((e) => e.id !== id)),
    [persist],
  )
  const update = useCallback(
    (id: string, data: Partial<Omit<LookupEntry, 'id'>>) =>
      persist(ref.current.map((e) => (e.id === id ? { ...e, ...data } : e))),
    [persist],
  )
  const toggle = useCallback(
    (id: string) =>
      persist(ref.current.map((e) => (e.id === id ? { ...e, active: !e.active } : e))),
    [persist],
  )
  /** Substitui a lista inteira de uma vez (merge/sincronização em lote). */
  const replace = useCallback((next: LookupEntry[]) => persist(next), [persist])

  const active = entries.filter((e) => e.active)

  return { entries, active, carregado, add, remove, update, toggle, replace }
}
