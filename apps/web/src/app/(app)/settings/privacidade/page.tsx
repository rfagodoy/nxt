'use client'

/* Privacidade (LGPD) — só para administradores.
 *
 * Prazos de retenção (P-02): nascem em branco porque quem decide é o encarregado de dados
 * (docs/lgpd/decisoes.md). Sem prazo, a rotina diária roda, não altera nada e deixa isso
 * no registro. Embaixo, o registro de LGPD: permissões concedidas/retiradas, pedidos do
 * titular e rodadas da retenção.
 */

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Play, Save, ShieldCheck } from 'lucide-react'
import { apiFetch, motivoDoErro } from '@/lib/http'
import { cn } from '@/lib/utils'
import { DENS_CEL, DENS_CAB, DENS_TABELA } from '@/lib/densidade'
import { prazoDoCampo, rotuloDoRegistro } from '@/lib/retencao'

type Prazos = {
  parceiroInativoDias: number | null
  trilhaDias: number | null
  anexosDias: number | null
}
type Registro = {
  id: string
  tipo: string
  autorNome: string
  alvoTipo: string
  alvoId: string | null
  createdAt: string
  detalhe: Record<string, unknown>
}

const CAMPOS: Array<{ chave: keyof Prazos; rotulo: string; ajuda: string }> = [
  {
    chave: 'parceiroInativoDias',
    rotulo: 'Anonimizar parceiro inativo depois de',
    ajuda:
      'Parceiro inativo, sem alteração no prazo e sem contrato em andamento, tem os dados pessoais eliminados.',
  },
  {
    chave: 'trilhaDias',
    rotulo: 'Trilha de alterações: guardar por',
    ajuda:
      'A rotina só conta o que passou do prazo. A eliminação é feita pelo DBA (a trilha é imutável).',
  },
  {
    chave: 'anexosDias',
    rotulo: 'Anexos de contrato encerrado: guardar por',
    ajuda: 'A rotina só conta. A eliminação é feita pelo DBA.',
  },
]

function resumoDoDetalhe(r: Registro): string {
  const d = r.detalhe ?? {}
  if (typeof d.mensagem === 'string') return d.mensagem
  if (typeof d.usuario === 'string') return d.usuario
  const partes = [
    d.protocolo && `protocolo ${String(d.protocolo)}`,
    d.canal && `canal ${String(d.canal)}`,
  ].filter(Boolean)
  return partes.join(' · ') || (r.alvoId ?? '')
}

export default function PrivacidadePage() {
  const [textos, setTextos] = useState<Record<keyof Prazos, string>>({
    parceiroInativoDias: '',
    trilhaDias: '',
    anexosDias: '',
  })
  const [registros, setRegistros] = useState<Registro[] | null>(null)
  const [proibido, setProibido] = useState(false)
  const [ocupado, setOcupado] = useState<null | 'salvar' | 'executar'>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const [rp, rr] = await Promise.all([
      apiFetch('/api/lgpd/retencao'),
      apiFetch('/api/lgpd/registros?limite=100'),
    ])
    if (rp.status === 403) {
      setProibido(true)
      return
    }
    if (rp.ok) {
      const p = (await rp.json()) as Prazos
      setTextos({
        parceiroInativoDias: p.parceiroInativoDias?.toString() ?? '',
        trilhaDias: p.trilhaDias?.toString() ?? '',
        anexosDias: p.anexosDias?.toString() ?? '',
      })
    }
    setRegistros(rr.ok ? ((await rr.json()) as Registro[]) : [])
  }, [])
  useEffect(() => {
    void carregar()
  }, [carregar])

  async function salvar() {
    setErro(null)
    setAviso(null)
    const prazos: Prazos = { parceiroInativoDias: null, trilhaDias: null, anexosDias: null }
    for (const c of CAMPOS) {
      const v = prazoDoCampo(textos[c.chave])
      if (v === 'invalido') {
        setErro(`"${c.rotulo}": use um número inteiro de dias, de 1 a 36500, ou deixe em branco.`)
        return
      }
      prazos[c.chave] = v
    }
    setOcupado('salvar')
    try {
      const res = await apiFetch('/api/lgpd/retencao', {
        method: 'PUT',
        body: JSON.stringify(prazos),
      })
      if (!res.ok) {
        setErro(await motivoDoErro(res, 'Não foi possível salvar os prazos.'))
        return
      }
      setAviso('Prazos salvos.')
      void carregar()
    } catch {
      setErro('Não foi possível salvar os prazos. Tente novamente.')
    } finally {
      setOcupado(null)
    }
  }

  async function executar() {
    setErro(null)
    setAviso(null)
    setOcupado('executar')
    try {
      const res = await apiFetch('/api/lgpd/retencao/executar', { method: 'POST' })
      if (!res.ok) {
        setErro(await motivoDoErro(res, 'Não foi possível executar a retenção.'))
        return
      }
      setAviso(((await res.json()) as { mensagem: string }).mensagem)
      void carregar()
    } catch {
      setErro('Não foi possível executar a retenção. Tente novamente.')
    } finally {
      setOcupado(null)
    }
  }

  if (proibido) {
    return (
      <div className="mx-auto max-w-md py-20 text-center">
        <ShieldCheck className="mx-auto mb-3 h-10 w-10 text-muted-foreground/50" />
        <h2 className="text-base font-semibold">Acesso restrito</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Privacidade é exclusiva de administradores.
        </p>
      </div>
    )
  }

  const nenhumPrazo = CAMPOS.every((c) => !textos[c.chave].trim())

  return (
    <div className="flex h-full flex-col gap-4">
      <div>
        <h1 className="text-base font-semibold tracking-tight">Privacidade (LGPD)</h1>
        <p className="text-[11px] text-muted-foreground">
          Prazos de retenção dos dados pessoais e registro das operações de LGPD
        </p>
      </div>

      <section className="rounded-xl border bg-card p-4 shadow-sm space-y-3">
        <h2 className="text-sm font-semibold">Prazos de retenção</h2>
        <p className="text-[12px] text-muted-foreground">
          Os prazos são definidos pelo encarregado de dados da empresa. Em branco, a regra fica
          desligada.
          {nenhumPrazo && ' Hoje nenhum prazo está ligado: a rotina diária roda e não altera nada.'}
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {CAMPOS.map((c) => (
            <label key={c.chave} className="space-y-1 text-xs">
              <span className="font-medium">{c.rotulo}</span>
              <span className="flex items-center gap-2">
                <input
                  inputMode="numeric"
                  value={textos[c.chave]}
                  onChange={(e) => setTextos((t) => ({ ...t, [c.chave]: e.target.value }))}
                  placeholder="em branco"
                  aria-describedby={`ajuda-${c.chave}`}
                  className="h-8 w-28 rounded-md border border-input bg-background px-2.5 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
                <span className="text-muted-foreground">dias</span>
              </span>
              <span id={`ajuda-${c.chave}`} className="block text-[11px] text-muted-foreground">
                {c.ajuda}
              </span>
            </label>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void salvar()}
            disabled={!!ocupado}
            className="inline-flex items-center gap-1.5 h-8 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
          >
            {ocupado === 'salvar' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Salvar prazos
          </button>
          <button
            type="button"
            onClick={() => void executar()}
            disabled={!!ocupado}
            className="inline-flex items-center gap-1.5 h-8 rounded-md border px-3 text-xs font-medium hover:bg-muted disabled:opacity-40"
          >
            {ocupado === 'executar' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            Executar agora
          </button>
        </div>
        {erro && (
          <p role="alert" className="text-xs text-destructive">
            {erro}
          </p>
        )}
        {aviso && (
          <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
            {aviso}
          </p>
        )}
      </section>

      <section className="rounded-xl border bg-card shadow-sm flex-1 min-h-0 flex flex-col overflow-clip">
        <h2 className="px-4 pt-3 pb-2 text-sm font-semibold">Registro de LGPD</h2>
        <div className="overflow-auto rolagem-visivel flex-1 min-h-0">
          <table className={cn('min-w-full', DENS_TABELA)}>
            <thead className="sticky top-0 z-10">
              <tr className="border-b">
                {['Quando', 'Operação', 'Quem', 'Detalhe'].map((h) => (
                  <th
                    key={h}
                    className={cn(
                      'text-left font-medium text-muted-foreground bg-muted whitespace-nowrap',
                      DENS_CAB,
                    )}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {registros === null ? (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-xs text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin inline mr-2" />
                    Carregando…
                  </td>
                </tr>
              ) : registros.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-xs text-muted-foreground">
                    Nenhuma operação registrada ainda.
                  </td>
                </tr>
              ) : (
                registros.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td
                      className={cn(
                        DENS_CEL,
                        'whitespace-nowrap tabular-nums text-muted-foreground',
                      )}
                    >
                      {new Date(r.createdAt).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className={cn(DENS_CEL, 'whitespace-nowrap')}>
                      {rotuloDoRegistro(r.tipo)}
                    </td>
                    <td className={cn(DENS_CEL, 'whitespace-nowrap')}>{r.autorNome}</td>
                    <td className={cn(DENS_CEL, 'text-muted-foreground')}>{resumoDoDetalhe(r)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
