import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { urlDaApi, cabecalhoDeIp } from '@/lib/api-interna'
import { recusaOutraOrigem } from '@/lib/mesma-origem'
import { DESAFIO_COOKIE, clearDesafioCookie, setAuthCookies } from '@/lib/auth-cookies'

/**
 * Etapa 2 do login (S-08): o navegador manda só o código; o desafio vem do cookie
 * httpOnly gravado na etapa 1. Os cookies de sessão só são gravados aqui, depois do
 * código certo. Repassa 423 (bloqueado) e 429 (limite) com a mensagem da API; o resto
 * vira a mesma frase genérica.
 */
export async function POST(req: Request) {
  const recusa = recusaOutraOrigem(req)
  if (recusa) return recusa
  const body = (await req.json().catch(() => null)) as { codigo?: unknown } | null
  const codigo = typeof body?.codigo === 'string' ? body.codigo.trim() : ''
  if (!codigo) {
    return NextResponse.json({ error: 'Digite o código.' }, { status: 400 })
  }

  const store = await cookies()
  const desafio = store.get(DESAFIO_COOKIE)?.value
  if (!desafio) {
    return NextResponse.json(
      {
        error: 'O tempo para digitar o código acabou. Entre de novo com e-mail e senha.',
        reiniciar: true,
      },
      { status: 401 },
    )
  }

  let res: Response
  try {
    res = await fetch(`${urlDaApi()}/api/auth/login/segundo-fator`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...cabecalhoDeIp(req.headers) },
      body: JSON.stringify({ desafio, codigo }),
    })
  } catch {
    return NextResponse.json({ error: 'Serviço indisponível. Tente novamente.' }, { status: 502 })
  }

  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { message?: string } | null
    if (res.status === 423 || res.status === 429) {
      if (res.status === 423) clearDesafioCookie(store)
      return NextResponse.json(
        { error: data?.message ?? 'Tente novamente mais tarde.', reiniciar: res.status === 423 },
        { status: res.status },
      )
    }
    return NextResponse.json(
      {
        error:
          'Código inválido. Digite o código que aparece agora no aplicativo (ou um código de recuperação). Se demorou mais de 5 minutos, volte e entre de novo.',
      },
      { status: 401 },
    )
  }

  const data = (await res.json()) as {
    accessToken: string
    refreshToken: string
    user?: unknown
    codigosRestantes?: number
  }
  clearDesafioCookie(store)
  setAuthCookies(store, data.accessToken, data.refreshToken)
  return NextResponse.json({
    user: data.user ?? null,
    ...(typeof data.codigosRestantes === 'number'
      ? { codigosRestantes: data.codigosRestantes }
      : {}),
  })
}
