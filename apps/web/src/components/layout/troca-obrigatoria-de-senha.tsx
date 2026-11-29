'use client'

import { useState } from 'react'
import { Loader2, AlertCircle, CheckCircle2, KeyRound } from 'lucide-react'
import { apiFetch } from '@/lib/http'
import { logout } from '@/lib/session-context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/**
 * Troca obrigatória de senha (S-05). Aparece no lugar do sistema inteiro enquanto a
 * sessão tiver a marca de senha provisória — criada ou redefinida pelo administrador,
 * ou gerada na instalação. Esconder o resto é só conforto: quem impõe a regra é o
 * servidor, que recusa qualquer outra chamada com 403.
 *
 * A troca encerra todas as sessões; a pessoa volta ao login e entra com a senha nova.
 */
export function TrocaObrigatoriaDeSenha({ nome }: { nome?: string }) {
  const [atual, setAtual] = useState('')
  const [nova, setNova] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [pronto, setPronto] = useState(false)

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    if (nova !== confirmacao) {
      setErro('A confirmação não confere com a nova senha.')
      return
    }
    if (nova === atual) {
      setErro('A nova senha precisa ser diferente da atual.')
      return
    }
    setSalvando(true)
    const res = await apiFetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: atual, newPassword: nova }),
    })
    if (res.ok) {
      setPronto(true)
      setTimeout(() => void logout(), 1500)
      return
    }
    const data = (await res.json().catch(() => null)) as { message?: string | string[] } | null
    setErro(
      Array.isArray(data?.message)
        ? data!.message[0]
        : (data?.message ?? 'Não foi possível trocar a senha.'),
    )
    setSalvando(false)
  }

  return (
    <div className="app-mesh flex min-h-screen items-center justify-center p-4">
      <div className="glass w-full max-w-sm rounded-2xl">
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <KeyRound className="h-4 w-4 text-primary" aria-hidden />
          <h1 className="text-sm font-semibold">Troque sua senha para continuar</h1>
        </div>

        {pronto ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center" role="status">
            <CheckCircle2 className="h-8 w-8 text-primary" aria-hidden />
            <p className="text-sm font-medium">Senha alterada!</p>
            <p className="text-xs text-muted-foreground">Entre novamente com a senha nova…</p>
          </div>
        ) : (
          <form onSubmit={enviar} className="space-y-3 p-4">
            <p className="text-xs text-muted-foreground">
              {nome ? `${nome}, a` : 'A'} senha que você usou foi definida por outra pessoa e vale
              só para este primeiro acesso. Escolha uma senha sua, com pelo menos 10 caracteres.
            </p>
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
              <Label htmlFor="to-atual">Senha atual</Label>
              <Input
                id="to-atual"
                type="password"
                autoComplete="current-password"
                required
                autoFocus
                value={atual}
                onChange={(e) => setAtual(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="to-nova">Nova senha</Label>
              <Input
                id="to-nova"
                type="password"
                autoComplete="new-password"
                required
                minLength={10}
                placeholder="mínimo 10 caracteres"
                value={nova}
                onChange={(e) => setNova(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="to-conf">Confirmar nova senha</Label>
              <Input
                id="to-conf"
                type="password"
                autoComplete="new-password"
                required
                minLength={10}
                value={confirmacao}
                onChange={(e) => setConfirmacao(e.target.value)}
              />
            </div>
            <div className="flex justify-between gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => void logout()}>
                Sair
              </Button>
              <Button type="submit" size="sm" disabled={salvando}>
                {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Trocar senha
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
