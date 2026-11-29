'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { LogIn, Loader2, AlertCircle, ShieldCheck } from 'lucide-react'
import { Logo } from '@/components/layout/logo'
import { destinoInterno } from '@/lib/destino-interno'

function SignInForm() {
  const params = useSearchParams()
  // Só caminho do próprio sistema: o valor vem da URL e pode ter sido forjado.
  const callbackUrl = destinoInterno(params.get('callbackUrl'))

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /* Segundo fator (S-08): a senha certa de quem tem o aplicativo leva a esta etapa. O
     desafio fica num cookie httpOnly; aqui só o código é digitado. */
  const [etapa, setEtapa] = useState<'senha' | 'codigo'>('senha')
  const [codigo, setCodigo] = useState('')
  const [recuperacao, setRecuperacao] = useState(false)
  const [restantes, setRestantes] = useState<number | null>(null)

  // Cookie de sessão já definido pelo handler. Navegação COMPLETA (não client-side)
  // para o SessionProvider remontar e ler a sessão fresca.
  const entrar = () => {
    window.location.href = callbackUrl
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const data = (await res.json().catch(() => null)) as {
        error?: string
        segundoFator?: boolean
      } | null
      if (!res.ok) {
        setError(data?.error ?? 'Não foi possível entrar.')
        setLoading(false)
        return
      }
      if (data?.segundoFator) {
        setEtapa('codigo')
        setCodigo('')
        setLoading(false)
        return
      }
      entrar()
    } catch {
      setError('Serviço indisponível. Tente novamente.')
      setLoading(false)
    }
  }

  function voltar(mensagem?: string) {
    setEtapa('senha')
    setPassword('')
    setCodigo('')
    setRecuperacao(false)
    setError(mensagem ?? null)
  }

  async function enviarCodigo(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/login/segundo-fator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codigo }),
      })
      const data = (await res.json().catch(() => null)) as {
        error?: string
        reiniciar?: boolean
        codigosRestantes?: number
      } | null
      if (!res.ok) {
        if (data?.reiniciar) voltar(data.error)
        else setError(data?.error ?? 'Não foi possível entrar.')
        setLoading(false)
        return
      }
      if (typeof data?.codigosRestantes === 'number') {
        // usou um código de recuperação: avisa quantos sobraram antes de entrar
        setRestantes(data.codigosRestantes)
        setLoading(false)
        return
      }
      entrar()
    } catch {
      setError('Serviço indisponível. Tente novamente.')
      setLoading(false)
    }
  }

  const field =
    'h-10 w-full rounded-md border border-white/15 bg-white/5 px-3 text-sm text-white outline-none transition-colors placeholder:text-white/35 focus:border-primary focus:ring-2 focus:ring-primary/30 disabled:opacity-50'

  const erro = error && (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{error}</span>
    </div>
  )

  if (restantes !== null) {
    return (
      <div className="w-full max-w-sm space-y-4" role="status">
        <p className="text-sm text-white/80">
          Você entrou com um código de recuperação, que não vale mais.{' '}
          {restantes > 0
            ? `Restam ${restantes} código${restantes === 1 ? '' : 's'}.`
            : 'Não restam códigos de recuperação.'}{' '}
          Se perdeu o celular, peça a um administrador para redefinir o seu segundo fator e cadastre
          o aplicativo de novo.
        </p>
        <button
          type="button"
          onClick={entrar}
          autoFocus
          className="inline-flex w-full items-center justify-center gap-2 h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          Continuar
        </button>
      </div>
    )
  }

  if (etapa === 'codigo') {
    return (
      <form onSubmit={enviarCodigo} className="w-full max-w-sm space-y-4">
        {erro}
        <p className="flex items-start gap-2 text-sm text-white/70">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          {recuperacao
            ? 'Digite um dos códigos de recuperação que você guardou ao ativar o segundo fator.'
            : 'Abra o aplicativo autenticador no celular e digite o código de 6 dígitos do Nxt.'}
        </p>
        <div className="space-y-1.5">
          <label htmlFor="codigo" className="text-xs font-medium text-white/80">
            {recuperacao ? 'Código de recuperação' : 'Código do aplicativo'}
          </label>
          <input
            id="codigo"
            key={recuperacao ? 'recuperacao' : 'aplicativo'}
            type="text"
            inputMode={recuperacao ? 'text' : 'numeric'}
            autoComplete="one-time-code"
            autoCapitalize="off"
            spellCheck={false}
            required
            autoFocus
            maxLength={recuperacao ? 20 : 7}
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            disabled={loading}
            placeholder={recuperacao ? 'xxxxx-xxxxx' : '000000'}
            aria-invalid={error ? true : undefined}
            className={`${field} font-mono tracking-widest`}
          />
        </div>
        <button
          type="submit"
          disabled={loading || !codigo.trim()}
          className="inline-flex w-full items-center justify-center gap-2 h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
          {loading ? 'Conferindo...' : 'Confirmar'}
        </button>
        <div className="flex items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => voltar()}
            className="text-white/50 hover:text-primary transition-colors"
          >
            Voltar
          </button>
          <button
            type="button"
            onClick={() => {
              setRecuperacao((v) => !v)
              setCodigo('')
              setError(null)
            }}
            className="text-white/50 hover:text-primary transition-colors"
          >
            {recuperacao ? 'Usar o código do aplicativo' : 'Usar um código de recuperação'}
          </button>
        </div>
      </form>
    )
  }

  return (
    <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4">
      {erro}

      <div className="space-y-1.5">
        <label htmlFor="email" className="text-xs font-medium text-white/80">
          E-mail
        </label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          required
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={loading}
          placeholder="voce@empresa.com"
          className={field}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor="password" className="text-xs font-medium text-white/80">
            Senha
          </label>
          <Link
            href="/esqueci-senha"
            className="text-xs text-white/50 hover:text-primary transition-colors"
          >
            Esqueci minha senha
          </Link>
        </div>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={loading}
          placeholder="••••••••"
          className={field}
        />
      </div>

      <button
        type="submit"
        disabled={loading || !email || !password}
        className="inline-flex w-full items-center justify-center gap-2 h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
        {loading ? 'Entrando...' : 'Entrar'}
      </button>
    </form>
  )
}

export default function SignInPage() {
  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-forest text-white font-sans">
      {/* Painel esquerdo — marca (Forest Ink) */}
      <div
        className="relative hidden lg:flex flex-col justify-between overflow-hidden p-12
                      bg-gradient-to-br from-[var(--login-de)] to-[var(--login-ate)]"
      >
        {/* faíscas de luz da marca */}
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-primary/20 blur-3xl" />
        <div className="pointer-events-none absolute bottom-10 right-24 h-40 w-40 rounded-full bg-spark/10 blur-3xl" />

        {/* topo: lockup da marca */}
        <div className="relative flex items-center gap-3">
          <Logo variant="mark" className="h-11 w-11" />
          <div className="leading-none">
            <span className="text-2xl font-bold tracking-tight text-white">
              N<span className="text-primary">x</span>t
            </span>
            <span className="ml-2 font-mono text-[10px] uppercase tracking-[0.3em] text-white/40">
              Solutions
            </span>
          </div>
        </div>

        {/* centro: tagline (foco único) */}
        <h1 className="relative text-4xl font-semibold tracking-tight leading-tight xl:text-5xl">
          Soluções inteligentes
          <br />
          que <span className="text-primary">evoluem</span> com você.
        </h1>

        {/* rodapé */}
        <p className="relative font-mono text-xs text-white/40">© 2026 Nxt · Evoluir com você</p>
      </div>

      {/* Painel direito — login */}
      <div className="flex flex-col items-center justify-center p-8">
        <div className="mb-8 flex items-center gap-2 lg:hidden">
          <Logo variant="mark" className="h-9 w-9" />
          <span className="text-xl font-bold tracking-tight">
            N<span className="text-primary">x</span>t
          </span>
        </div>

        <div className="mb-6 w-full max-w-sm space-y-2 text-center lg:text-left">
          <h2 className="text-2xl font-semibold tracking-tight">Entrar na sua conta</h2>
          <p className="text-sm text-white/55">Acesse com seu e-mail e senha.</p>
        </div>

        <Suspense fallback={null}>
          <SignInForm />
        </Suspense>

        {/* LGPD (P-11): o aviso é lido antes de entrar */}
        <Link
          href="/privacidade"
          className="mt-6 text-xs text-white/50 hover:text-primary transition-colors"
        >
          Aviso de privacidade
        </Link>
      </div>
    </div>
  )
}
