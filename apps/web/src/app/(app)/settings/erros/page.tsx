'use client'

/* Sistema › Erros (L-12).
 *
 * Quando algo falha no servidor, o usuário vê uma frase fixa com um código de referência
 * ("informe ao suporte o código ab12cd34"). Esta tela é onde o admin digita esse código e
 * vê o que aconteceu — rota, hora, usuário e a mensagem técnica já sem senha nem
 * documento —, sem precisar de acesso ao servidor. Só erros inesperados aparecem aqui
 * (os esperados, como "campo obrigatório", não são defeito), e só os da organização.
 */

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RefreshCw, Search, ChevronDown, ChevronRight, Copy, Check } from 'lucide-react'
import { apiFetch, motivoDoErro } from '@/lib/http'
import { cn } from '@/lib/utils'
import { useSession } from '@/lib/session-context'
import { DENS_CAB, DENS_CEL, DENS_TABELA } from '@/lib/densidade'
import { LoadErrorRow } from '@/components/list/load-error'

interface ErroRegistrado {
  id: string
  criadoEm: string
  referencia: string
  usuarioId: string | null
  metodo: string
  rota: string
  status: number
  tipo: string
  mensagem: string
  pilha: string | null
}
interface Pagina {
  rows: ErroRegistrado[]
  total: number
  pagina: number
  porPagina: number
}

const POR_PAGINA = 50
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR')

export default function ErrosPage() {
  const { data: session } = useSession()
  const isAdmin = session?.user?.role === 'admin'

  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState('')
  const [pagina, setPagina] = useState(1)
  const [dados, setDados] = useState<Pagina | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [falha, setFalha] = useState<string | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const [copiado, setCopiado] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setCarregando(true)
    setFalha(null)
    try {
      const q = new URLSearchParams({ pagina: String(pagina), porPagina: String(POR_PAGINA) })
      if (filtro) q.set('referencia', filtro)
      const res = await apiFetch(`/api/erros?${q}`)
      if (!res.ok) {
        setFalha(await motivoDoErro(res, 'Não foi possível carregar os erros'))
        return
      }
      setDados((await res.json()) as Pagina)
    } catch {
      setFalha('Não foi possível carregar os erros. Confira a conexão e tente de novo.')
    } finally {
      setCarregando(false)
    }
  }, [pagina, filtro])
  useEffect(() => {
    if (isAdmin) void carregar()
  }, [carregar, isAdmin])

  const procurar = (e: React.FormEvent) => {
    e.preventDefault()
    setPagina(1)
    setFiltro(busca.trim())
  }

  const copiar = async (e: ErroRegistrado) => {
    const texto = [
      `Referência: ${e.referencia}`,
      `Quando: ${quando(e.criadoEm)}`,
      `Requisição: ${e.metodo} ${e.rota} (${e.status})`,
      `Usuário: ${e.usuarioId ?? '—'}`,
      `${e.tipo}: ${e.mensagem}`,
      ...(e.pilha ? ['', e.pilha] : []),
    ].join('\n')
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(e.id)
      setTimeout(() => setCopiado(null), 2000)
    } catch {
      /* área de transferência bloqueada pelo navegador: o texto continua na tela */
    }
  }

  if (!isAdmin)
    return (
      <p className="text-xs text-muted-foreground">
        Somente administradores podem ver os erros do sistema.
      </p>
    )

  const total = dados?.total ?? 0
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA))

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold tracking-tight">Erros do sistema</h1>
          <p className="text-[11px] text-muted-foreground">
            Falhas inesperadas do servidor, guardadas por 90 dias. Procure pelo código de referência
            que o usuário recebeu.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <form onSubmit={procurar} className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Código de referência"
              aria-label="Código de referência"
              className="h-8 w-48 rounded-md border border-input bg-background pl-8 pr-2.5 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </form>
          <button
            type="button"
            onClick={() => {
              void carregar()
            }}
            disabled={carregando}
            className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs hover:bg-muted transition-colors disabled:opacity-60"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', carregando && 'animate-spin')} />
            Atualizar
          </button>
        </div>
      </div>

      {falha && (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[12px] text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
        >
          {falha}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-auto rounded-xl border bg-card">
        <table className={cn('w-full', DENS_TABELA)}>
          <thead className="sticky top-0 bg-muted/60 text-left text-muted-foreground">
            <tr>
              <th className={cn(DENS_CAB, 'w-6')} />
              <th className={DENS_CAB}>Quando</th>
              <th className={DENS_CAB}>Referência</th>
              <th className={DENS_CAB}>Requisição</th>
              <th className={DENS_CAB}>Erro</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {carregando && !dados && (
              <tr>
                <td colSpan={5} className="py-10 text-center text-muted-foreground">
                  <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                  Carregando…
                </td>
              </tr>
            )}
            {!carregando && falha && !dados && (
              <LoadErrorRow
                colSpan={5}
                onRetry={() => {
                  void carregar()
                }}
              />
            )}
            {dados && dados.rows.length === 0 && (
              <tr>
                <td colSpan={5} className="py-10 text-center text-muted-foreground">
                  {filtro
                    ? `Nenhum erro com a referência ${filtro}.`
                    : 'Nenhum erro registrado nos últimos 90 dias.'}
                </td>
              </tr>
            )}
            {dados?.rows.map((e) => {
              const exp = aberto === e.id
              return (
                <FragmentoDoErro
                  key={e.id}
                  erro={e}
                  aberto={exp}
                  copiado={copiado === e.id}
                  onAlternar={() => setAberto(exp ? null : e.id)}
                  onCopiar={() => {
                    void copiar(e)
                  }}
                />
              )
            })}
          </tbody>
        </table>
      </div>

      {total > POR_PAGINA && (
        <div className="flex items-center justify-end gap-2 text-xs">
          <span className="text-muted-foreground tabular-nums">
            Página {pagina} de {paginas} · {total} erros
          </span>
          <button
            type="button"
            disabled={pagina <= 1}
            onClick={() => setPagina((p) => p - 1)}
            className="rounded-md border px-2.5 py-1 hover:bg-muted disabled:opacity-50"
          >
            Anterior
          </button>
          <button
            type="button"
            disabled={pagina >= paginas}
            onClick={() => setPagina((p) => p + 1)}
            className="rounded-md border px-2.5 py-1 hover:bg-muted disabled:opacity-50"
          >
            Próxima
          </button>
        </div>
      )}
    </div>
  )
}

function FragmentoDoErro({
  erro: e,
  aberto,
  copiado,
  onAlternar,
  onCopiar,
}: {
  erro: ErroRegistrado
  aberto: boolean
  copiado: boolean
  onAlternar: () => void
  onCopiar: () => void
}) {
  return (
    <>
      <tr className="cursor-pointer hover:bg-muted/40" onClick={onAlternar}>
        <td className={DENS_CEL}>
          <button
            type="button"
            aria-expanded={aberto}
            aria-label={aberto ? 'Fechar detalhes' : 'Ver detalhes'}
            onClick={(ev) => {
              ev.stopPropagation()
              onAlternar()
            }}
            className="text-muted-foreground"
          >
            {aberto ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>
        </td>
        <td className={cn(DENS_CEL, 'whitespace-nowrap tabular-nums')}>{quando(e.criadoEm)}</td>
        <td className={cn(DENS_CEL, 'font-mono')}>{e.referencia}</td>
        <td className={cn(DENS_CEL, 'whitespace-nowrap')}>
          <span className="font-mono">{e.metodo}</span> {e.rota}
        </td>
        <td className={cn(DENS_CEL, 'max-w-[28rem] truncate')} title={`${e.tipo}: ${e.mensagem}`}>
          {e.tipo}: {e.mensagem}
        </td>
      </tr>
      {aberto && (
        <tr className="bg-muted/20">
          <td />
          <td colSpan={4} className="px-[var(--lista-px)] py-3">
            <div className="space-y-2">
              <p className="text-[11px] text-muted-foreground">
                Status {e.status} · usuário {e.usuarioId ?? 'não identificado'}
              </p>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-background p-2 font-mono text-[11px]">
                {e.tipo}: {e.mensagem}
                {e.pilha ? `\n\n${e.pilha}` : ''}
              </pre>
              <button
                type="button"
                onClick={onCopiar}
                className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs hover:bg-muted transition-colors"
              >
                {copiado ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiado ? 'Copiado' : 'Copiar para o chamado'}
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}
