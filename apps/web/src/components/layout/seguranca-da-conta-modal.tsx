'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Loader2, ShieldCheck, ShieldOff, X } from 'lucide-react'
import { apiFetch, apiJson, motivoDoErro } from '@/lib/http'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CadastroDoSegundoFator } from '@/components/seguranca/cadastro-do-segundo-fator'

interface Estado {
  ativo: boolean
  ativadoEm: string | null
  codigosRestantes: number
  obrigatorio: boolean
}

/**
 * Segurança da conta (S-08): o segundo fator da própria pessoa. Opcional para quem não é
 * administrador — ativa e desativa aqui. Desativar pede a senha E um código, para que
 * quem achar o computador aberto não tire a proteção só com a sessão.
 */
export function SegurancaDaContaModal({ onClose }: { onClose: () => void }) {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [carregou, setCarregou] = useState(false)
  const [cadastrando, setCadastrando] = useState(false)
  const [desativando, setDesativando] = useState(false)
  const [senha, setSenha] = useState('')
  const [codigo, setCodigo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function carregar() {
    setEstado(await apiJson<Estado>('/api/auth/segundo-fator'))
    setCarregou(true)
  }
  useEffect(() => {
    void carregar()
  }, [])

  async function desativar(e: React.FormEvent) {
    e.preventDefault()
    setOcupado(true)
    setErro(null)
    const res = await apiFetch('/api/auth/segundo-fator/desativar', {
      method: 'POST',
      body: JSON.stringify({ senha, codigo }),
    })
    if (res.ok) {
      setDesativando(false)
      setSenha('')
      setCodigo('')
      await carregar()
    } else {
      setErro(await motivoDoErro(res, 'Não foi possível desativar.'))
    }
    setOcupado(false)
  }

  const desde = estado?.ativadoEm ? new Date(estado.ativadoEm).toLocaleDateString('pt-BR') : ''

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="seguranca-titulo"
        className="glass w-full max-w-md rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 id="seguranca-titulo" className="text-sm font-semibold">
            Segurança da conta
          </h2>
          <button
            aria-label="Fechar"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Segundo fator de autenticação
          </h3>
          {!carregou ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-label="Carregando" />
          ) : !estado ? (
            <p className="text-sm">Não foi possível ler a situação agora. Tente de novo.</p>
          ) : cadastrando ? (
            <CadastroDoSegundoFator />
          ) : estado.ativo ? (
            <>
              <p className="flex items-start gap-2 text-sm">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                Ativo desde {desde}. Restam {estado.codigosRestantes} códigos de recuperação.
              </p>
              {estado.obrigatorio ? (
                <p className="text-xs text-muted-foreground">
                  Administradores precisam manter o segundo fator. Trocou de celular? Peça a outro
                  administrador para redefinir o seu em Usuários.
                </p>
              ) : desativando ? (
                <form onSubmit={desativar} className="space-y-3">
                  {erro && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <span>{erro}</span>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="sc-senha">Sua senha</Label>
                    <Input
                      id="sc-senha"
                      type="password"
                      autoComplete="current-password"
                      required
                      autoFocus
                      value={senha}
                      onChange={(e) => setSenha(e.target.value)}
                      aria-invalid={erro ? true : undefined}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sc-codigo">Código do aplicativo ou de recuperação</Label>
                    <Input
                      id="sc-codigo"
                      autoComplete="one-time-code"
                      required
                      value={codigo}
                      onChange={(e) => setCodigo(e.target.value)}
                      aria-invalid={erro ? true : undefined}
                      className="font-mono"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDesativando(false)}
                    >
                      Cancelar
                    </Button>
                    <Button type="submit" variant="destructive" size="sm" disabled={ocupado}>
                      {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Desativar
                    </Button>
                  </div>
                </form>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDesativando(true)}
                >
                  <ShieldOff className="h-4 w-4" /> Desativar o segundo fator
                </Button>
              )}
            </>
          ) : (
            <>
              <p className="text-sm">
                Além da senha, confirme a entrada com um código do aplicativo autenticador no
                celular. Uma senha vazada deixa de bastar para entrar na sua conta.
              </p>
              <Button type="button" size="sm" onClick={() => setCadastrando(true)}>
                <ShieldCheck className="h-4 w-4" /> Ativar o segundo fator
              </Button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
