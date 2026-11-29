import { cookies } from 'next/headers'
import { SESSION_COOKIE, decodeToken, isExpired } from '@/lib/session'
import { tryRefresh } from '@/lib/auth-cookies'
import { urlDaApi, cabecalhoDeIp, ipDoCliente } from '@/lib/api-interna'

/**
 * BFF (Backend-for-Frontend). Único ponto por onde o cliente fala com a API: o
 * browser chama `/bff/...` (mesma origem, SEM token) e é aqui, no SERVIDOR, que o
 * access token (cookie httpOnly) é lido e anexado como `Bearer`. Assim o token
 * NUNCA chega ao JavaScript — um XSS não consegue exfiltrá-lo. O refresh (com
 * rotação) também acontece aqui, de forma transparente.
 */
// Cabeçalhos de resposta que fazem sentido repassar ao browser (downloads etc.).
const PASS_RESPONSE_HEADERS = ['content-type', 'content-disposition', 'content-length', 'cache-control']

// Métodos com efeito colateral (mutações). Só estes exigem a checagem de origem.
function isMutating(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS'
}

/**
 * Defesa CSRF: como o `/bff` autentica pelo COOKIE httpOnly, uma mutação precisa
 * vir da PRÓPRIA origem — senão um site malicioso dispararia POST/PUT/PATCH/DELETE
 * com o cookie do usuário embutido. O `sameSite=lax` já mitiga; esta é a barreira
 * explícita (defesa em profundidade). Exige `Origin` cujo host bata com o `Host`.
 */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin')
  const host = req.headers.get('host')
  if (!origin || !host) return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

async function handle(req: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const { path } = await ctx.params

  if (isMutating(req.method) && !sameOrigin(req)) {
    return new Response(JSON.stringify({ error: 'Origem não permitida' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    })
  }

  const search = new URL(req.url).search
  const target = `${urlDaApi()}/${path.join('/')}${search}`
  const store = await cookies()
  const clientIp = ipDoCliente(req.headers)

  // Token do cookie; se ausente/expirado, tenta renovar ANTES da 1ª chamada.
  let token = store.get(SESSION_COOKIE)?.value
  const decoded = token ? decodeToken(token) : null
  if (!token || !decoded || isExpired(decoded.exp)) {
    token = (await tryRefresh(store, clientIp))?.accessToken
  }

  // Corpo é bufferizado (limite de upload é 25 MB) para poder repetir a chamada
  // após um refresh sem perder o stream já consumido.
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const body = hasBody ? await req.arrayBuffer() : undefined

  const forward = (bearer?: string): Promise<Response> => {
    const headers = new Headers()
    const ct = req.headers.get('content-type')
    if (ct) headers.set('content-type', ct)
    const accept = req.headers.get('accept')
    if (accept) headers.set('accept', accept)
    if (bearer) headers.set('authorization', `Bearer ${bearer}`)
    /* IP real (do nginx): a auditoria da API vê quem fez cada chamada, não o Next */
    for (const [h, v] of Object.entries(cabecalhoDeIp(req.headers))) headers.set(h, v)
    /* gravação de dentro de uma tarefa: a API aplica a tela e as travas da etapa */
    for (const h of ['x-nxt-tarefa', 'x-nxt-tela']) {
      const v = req.headers.get(h)
      if (v) headers.set(h, v)
    }
    /* `signal`: quando o navegador fecha a conexão (ex.: fluxo de tempo real ao sair da
       tela), a chamada à API é cancelada junto — senão ela fica pendurada no servidor. */
    return fetch(target, { method: req.method, headers, body, redirect: 'manual', signal: req.signal })
  }

  let apiRes = await forward(token)

  // Access recusado no meio do caminho: renova (single-flight) e repete uma vez.
  if (apiRes.status === 401) {
    const refreshed = await tryRefresh(store, clientIp)
    if (refreshed?.accessToken) apiRes = await forward(refreshed.accessToken)
  }

  const respHeaders = new Headers()
  for (const h of PASS_RESPONSE_HEADERS) {
    const v = apiRes.headers.get(h)
    if (v) respHeaders.set(h, v)
  }
  /* Fluxo de tempo real (SSE): o Nginx da implantação bufferiza resposta por padrão, e o
     aviso só chegaria ao navegador quando o buffer enchesse — ou nunca. Este cabeçalho
     desliga o buffer SÓ nesta resposta, sem depender de mexer no .conf do cliente. */
  if (apiRes.headers.get('content-type')?.startsWith('text/event-stream')) {
    respHeaders.set('x-accel-buffering', 'no')
  }
  // Faz stream do corpo da resposta (downloads binários não são bufferizados).
  return new Response(apiRes.body, { status: apiRes.status, headers: respHeaders })
}

export const GET = handle
export const POST = handle
export const PUT = handle
export const PATCH = handle
export const DELETE = handle
