'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronsUpDown, Check, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { apiJson } from '@/lib/http'
import { FloatingMenu } from '@/components/ui/floating-menu'

/** Tipo de entidade-anfitriã de um papel de pessoa. */
export type EntityKind = 'EMPRESA' | 'PARCEIRO' | 'UNIDADE' | 'CONTRATO'

interface Entity {
  id: string
  label: string
}
type Raw = Record<string, unknown>

// Achata unidades (podem vir em árvore com `children`).
function flatten(list: Raw[]): Raw[] {
  const out: Raw[] = []
  const walk = (items: Raw[]) => {
    for (const it of items) {
      out.push(it)
      const ch = it.children
      if (Array.isArray(ch)) walk(ch as Raw[])
    }
  }
  walk(list)
  return out
}
const s = (v: unknown) => (v == null ? '' : String(v))

const CFG: Record<
  EntityKind,
  { path: string; rows: (d: unknown) => Raw[]; label: (e: Raw) => string }
> = {
  EMPRESA: {
    path: '/api/group-companies',
    rows: (d) => (Array.isArray(d) ? (d as Raw[]) : []),
    label: (e) => s(e.nomeFantasia) || s(e.razaoSocial) || s(e.codigo) || s(e.id),
  },
  PARCEIRO: {
    path: '/api/partners',
    rows: (d) => (Array.isArray(d) ? (d as Raw[]) : []),
    label: (e) => s(e.razaoSocial) || s(e.nomeFantasia) || s(e.documento) || s(e.id),
  },
  UNIDADE: {
    path: '/api/org-units',
    rows: (d) => (Array.isArray(d) ? flatten(d as Raw[]) : []),
    label: (e) => s(e.nome) || s(e.codigo) || s(e.id),
  },
  CONTRATO: {
    path: '/api/contracts',
    rows: (d) => (d as { rows?: Raw[] })?.rows ?? [],
    label: (e) => [s(e.numero), s(e.titulo)].filter(Boolean).join(' — ') || s(e.id),
  },
}

/* Cache por tipo, para a lista aparecer NA HORA. Vive no módulo, então sobrevive à
   navegação dentro do app (o Next troca a página sem recarregar o JS).
   ⚠️ Por isso ele NÃO PODE ser a palavra final: cadastrar uma unidade nova em
   Estrutura organizacional e voltar ao workflow deixava a lista velha, e a unidade
   só aparecia depois de um F5. Agora o cache serve para pintar rápido e toda abertura
   REVALIDA contra o servidor (stale-while-revalidate). */
const cache: Partial<Record<EntityKind, Entity[]>> = {}
const inflight: Partial<Record<EntityKind, Promise<Entity[]>>> = {}

async function fetchEntities(kind: EntityKind, revalidar = false): Promise<Entity[]> {
  if (!revalidar && cache[kind]) return cache[kind]!
  if (!inflight[kind]) {
    const cfg = CFG[kind]
    inflight[kind] = apiJson<unknown>(cfg.path)
      .then((d) => {
        const list = cfg.rows(d).map((e) => ({ id: s(e.id), label: cfg.label(e) }))
        cache[kind] = list
        delete inflight[kind]
        return list
      })
      .catch(() => {
        delete inflight[kind]
        return cache[kind] ?? []
      })
  }
  return inflight[kind]!
}

/** Resolve o RÓTULO de entidades por id, no mesmo cache do seletor. Serve a quem só
 *  precisa MOSTRAR o nome (ex.: o cartão da atividade no canvas, que exibe a unidade
 *  executora) sem montar um seletor. Guarda o id e resolve o nome ao vivo — o padrão
 *  de referência do sistema. */
export function useEntityLabels(kinds: EntityKind[]) {
  const chave = kinds.slice().sort().join(',')
  const [mapa, setMapa] = useState<Partial<Record<EntityKind, Record<string, string>>>>({})

  useEffect(() => {
    let alive = true
    const lista = chave ? (chave.split(',') as EntityKind[]) : []
    void Promise.all(lista.map(async (k) => [k, await fetchEntities(k, true)] as const)).then(
      (pares) => {
        if (!alive) return
        const out: Partial<Record<EntityKind, Record<string, string>>> = {}
        for (const [k, itens] of pares)
          out[k] = Object.fromEntries(itens.map((e) => [e.id, e.label]))
        setMapa(out)
      },
    )
    return () => {
      alive = false
    }
  }, [chave])

  return useCallback(
    (kind: string | undefined, id: string | undefined) =>
      kind && id ? mapa[kind as EntityKind]?.[id] : undefined,
    [mapa],
  )
}

/** Seletor buscável de uma entidade (empresa/parceiro/unidade/contrato) por tipo. */
export function EntitySelect({
  entityType,
  value,
  onChange,
  placeholder = 'Selecionar…',
  disabled,
}: {
  entityType: EntityKind
  value?: string
  onChange: (id: string | undefined) => void
  placeholder?: string
  disabled?: boolean
}) {
  const [items, setItems] = useState<Entity[]>(cache[entityType] ?? [])
  const [loading, setLoading] = useState(!cache[entityType])
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const wrapRef = useRef<HTMLDivElement>(null)

  /* Pinta o cache na hora (se houver) e SEMPRE revalida contra o servidor — é o que
     faz uma unidade recém-cadastrada aparecer sem precisar recarregar a página. */
  useEffect(() => {
    let alive = true
    const emCache = cache[entityType]
    if (emCache) {
      setItems(emCache)
      setLoading(false)
    } else setLoading(true)
    void fetchEntities(entityType, true).then((l) => {
      if (alive) {
        setItems(l)
        setLoading(false)
      }
    })
    return () => {
      alive = false
    }
  }, [entityType])

  const selected = items.find((e) => e.id === value)
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return term ? items.filter((e) => e.label.toLowerCase().includes(term)) : items
  }, [items, q])

  const reveal = () => {
    if (disabled) return
    setOpen(true)
    setQ('')
    // abrir a lista é o momento em que ela precisa estar certa
    void fetchEntities(entityType, true).then((l) => setItems(l))
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : reveal())}
        className={cn(
          'flex h-7 w-full items-center justify-between gap-1 rounded-md border border-input bg-background px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          disabled ? 'opacity-60 cursor-not-allowed' : 'hover:bg-muted/40',
        )}
      >
        <span className={cn('truncate', !selected && 'text-muted-foreground')}>
          {selected ? selected.label : value ? '(não encontrado)' : placeholder}
        </span>
        <ChevronsUpDown className="h-3 w-3 text-muted-foreground shrink-0" />
      </button>

      {/* A lista flutua no <body>: dentro de modal ou gaveta rolável ela saía cortada. */}
      {open && (
        <FloatingMenu
          anchor={wrapRef}
          onClose={() => setOpen(false)}
          matchWidth
          className="glass min-w-[16rem] rounded-xl text-popover-foreground"
        >
          <div className="flex items-center gap-1.5 border-b px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <input
              autoFocus
              data-autofocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar…"
              className="w-full bg-transparent text-xs focus-visible:outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div className="max-h-56 overflow-auto py-1">
            {loading && <div className="px-3 py-2 text-xs text-muted-foreground">Carregando…</div>}
            {!loading && filtered.length === 0 && (
              <div className="px-3 py-2 text-xs text-muted-foreground">Nada encontrado.</div>
            )}
            {filtered.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => {
                  onChange(e.id)
                  setOpen(false)
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted"
              >
                <Check
                  className={cn(
                    'h-3.5 w-3.5 shrink-0',
                    e.id === value ? 'text-primary' : 'opacity-0',
                  )}
                />
                <span className="truncate">{e.label}</span>
              </button>
            ))}
          </div>
        </FloatingMenu>
      )}
    </div>
  )
}
