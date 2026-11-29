'use client'

import { useState } from 'react'
import Image from 'next/image'
import { AlertCircle, Check, Copy, Download, Loader2, QrCode } from 'lucide-react'
import { apiFetch, motivoDoErro } from '@/lib/http'
import { logout } from '@/lib/session-context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { agruparSegredo, textoDosCodigos } from '@/lib/segundo-fator'

/**
 * Cadastro do segundo fator (S-08), em três passos: mostrar o QR Code, confirmar com um
 * código do aplicativo e mostrar os códigos de recuperação — a ÚNICA vez em que eles
 * aparecem. A ativação encerra as sessões; a pessoa entra de novo, já com o código.
 * Usado pela tela obrigatória do administrador e pela "Segurança da conta".
 */
export function CadastroDoSegundoFator() {
  const [fase, setFase] = useState<'inicio' | 'ler' | 'codigos'>('inicio')
  const [dados, setDados] = useState<{ segredo: string; qrSvg: string } | null>(null)
  const [codigo, setCodigo] = useState('')
  const [codigos, setCodigos] = useState<string[]>([])
  const [guardou, setGuardou] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function comecar() {
    setOcupado(true)
    setErro(null)
    const res = await apiFetch('/api/auth/segundo-fator/cadastro', { method: 'POST' })
    if (res.ok) {
      setDados((await res.json()) as { segredo: string; qrSvg: string })
      setFase('ler')
    } else {
      setErro(await motivoDoErro(res, 'Não foi possível começar o cadastro.'))
    }
    setOcupado(false)
  }

  async function confirmar(e: React.FormEvent) {
    e.preventDefault()
    setOcupado(true)
    setErro(null)
    const res = await apiFetch('/api/auth/segundo-fator/confirmar', {
      method: 'POST',
      body: JSON.stringify({ codigo }),
    })
    if (res.ok) {
      const corpo = (await res.json()) as { codigosDeRecuperacao: string[] }
      setCodigos(corpo.codigosDeRecuperacao)
      setFase('codigos')
    } else {
      setErro(await motivoDoErro(res, 'Não foi possível ativar.'))
    }
    setOcupado(false)
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(textoDosCodigos(codigos))
      setCopiado(true)
    } catch {
      setErro('Não foi possível copiar. Anote os códigos ou use "Baixar".')
    }
  }

  function baixar() {
    const url = URL.createObjectURL(
      new Blob([textoDosCodigos(codigos)], { type: 'text/plain;charset=utf-8' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = 'nxt-codigos-de-recuperacao.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  const aviso = erro && (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{erro}</span>
    </div>
  )

  if (fase === 'inicio') {
    return (
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Instale no celular um aplicativo autenticador (Google Authenticator, Microsoft
          Authenticator ou outro de sua preferência). Depois, leia o QR Code que vai aparecer.
        </p>
        {aviso}
        <Button type="button" size="sm" onClick={() => void comecar()} disabled={ocupado}>
          {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}{' '}
          Mostrar o QR Code
        </Button>
      </div>
    )
  }

  if (fase === 'ler' && dados) {
    return (
      <form onSubmit={confirmar} className="space-y-3">
        <p className="text-xs text-muted-foreground">
          No aplicativo, escolha adicionar conta e leia o QR Code. Sem câmera? Digite a chave
          abaixo.
        </p>
        <div className="flex justify-center">
          {/* SVG gerado pela API, só com retângulos; vai como imagem, nunca como HTML.
              data: não passa pelo otimizador do Next (unoptimized). */}
          <Image
            unoptimized
            src={`data:image/svg+xml;base64,${btoa(dados.qrSvg)}`}
            alt="QR Code para cadastrar o Nxt no aplicativo autenticador"
            width={184}
            height={184}
            className="rounded-md bg-white p-1"
          />
        </div>
        <p className="text-center font-mono text-xs tracking-wider" aria-label="Chave para digitar">
          {agruparSegredo(dados.segredo)}
        </p>
        {aviso}
        <div className="space-y-1.5">
          <Label htmlFor="sf-codigo">Código que o aplicativo mostra</Label>
          <Input
            id="sf-codigo"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            autoFocus
            maxLength={7}
            placeholder="000000"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            aria-invalid={erro ? true : undefined}
            className="font-mono tracking-widest"
          />
        </div>
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={ocupado || !codigo.trim()}>
            {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Ativar
          </Button>
        </div>
      </form>
    )
  }

  return (
    <div className="space-y-3" role="status">
      <p className="text-sm font-medium">Segundo fator ativado.</p>
      <p className="text-xs text-muted-foreground">
        Guarde estes códigos de recuperação num lugar seguro, fora do celular. Cada um vale uma vez
        e serve para entrar se você perder o aparelho. <strong>Eles não aparecem de novo.</strong>
      </p>
      <ul className="grid grid-cols-2 gap-1.5 rounded-md border bg-muted/40 p-3 font-mono text-sm">
        {codigos.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      {aviso}
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void copiar()}>
          {copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copiado ? 'Copiados' : 'Copiar'}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={baixar}>
          <Download className="h-4 w-4" /> Baixar
        </Button>
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={guardou} onChange={(e) => setGuardou(e.target.checked)} />
        Guardei os códigos de recuperação
      </label>
      <p className="text-xs text-muted-foreground">
        Por segurança, sua sessão foi encerrada. Entre de novo com a senha e o código que o
        aplicativo mostrar (espere o próximo, se o atual já foi usado).
      </p>
      <div className="flex justify-end">
        <Button type="button" size="sm" disabled={!guardou} onClick={() => void logout()}>
          Entrar de novo
        </Button>
      </div>
    </div>
  )
}
