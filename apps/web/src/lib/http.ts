'use client'

import { destinoInterno } from './destino-interno'
import { FalhaDaApi, textoDoErro } from './mensagem-de-erro'

/**
 * Fetch autenticado (cliente). Fala com o BFF (`/bff/...`, MESMA origem) — NUNCA
 * diretamente com a API. O token vive só no cookie httpOnly e é anexado pelo
 * servidor (proxy em app/bff): o JavaScript nunca vê o token, então um XSS não
 * consegue roubá-lo. O refresh também é transparente no proxy; aqui só tratamos o
 * 401 final (refresh falhou) redirecionando ao login. O tenant vem do token no
 * backend — NÃO envie organizationId.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  // FormData (upload) define seu próprio Content-Type com boundary — não forçar JSON.
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`/bff${path}`, { ...init, headers })

  if (res.status === 401 && typeof window !== 'undefined') {
    const back = encodeURIComponent(
      destinoInterno(window.location.pathname + window.location.search),
    )
    window.location.href = `/sign-in?callbackUrl=${back}`
  }
  return res
}

/** Mensagem de falha que diz O MOTIVO devolvido pela API (Nest: `{ message: string | string[] }`),
 *  em vez de só "Erro (400)". No erro do sistema (5xx), nunca o texto do servidor: frase
 *  fixa com o código de referência (S-41, S-43). Regra em `mensagem-de-erro.ts`. */
export async function motivoDoErro(res: Response, padrao: string): Promise<string> {
  let corpo: unknown = null
  try {
    corpo = await res.clone().json()
  } catch {
    /* resposta sem JSON: fica só o status */
  }
  return textoDoErro(res.status, corpo, res.headers.get('x-request-id'), padrao)
}

/** O mesmo texto, já como erro para `throw` — o `catch` mostra com `mensagemDeFalha`. */
export async function falhaDaResposta(res: Response, padrao: string): Promise<FalhaDaApi> {
  return new FalhaDaApi(await motivoDoErro(res, padrao))
}

/** Variante que já faz parse de JSON e retorna null em erro/!ok. */
export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T | null> {
  try {
    const res = await apiFetch(path, init)
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

/** Gravação feita dentro de uma TAREFA do workflow: qual tarefa e por qual aba (tela).
 *  A API usa isso para aplicar a tela e as travas DAQUELA etapa — sem os cabeçalhos,
 *  vale a tela padrão do tipo. A API confere tudo (tarefa pendente, quem pode agir,
 *  registro do processo, tela da etapa); mandar errado só faz valer a tela padrão. */
export interface OrigemDaTarefa {
  tarefaId: string
  telaId: string
}
export const cabecalhosDaTarefa = (o?: OrigemDaTarefa | null): Record<string, string> =>
  o ? { 'x-nxt-tarefa': o.tarefaId, 'x-nxt-tela': o.telaId } : {}
