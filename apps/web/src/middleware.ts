import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, REFRESH_COOKIE, decodeToken, isExpired } from '@/lib/session'
import { cspComNonce, novoNonce } from '@/lib/csp'
import { ehAvisoDePrivacidade } from '@/lib/rotas-publicas'

/**
 * Protege o app. Considera autenticado se o access token está válido OU se há um
 * refresh token presente (otimista — o access curto expira a cada 15 min e seria
 * injusto mandar ao login a cada navegação; a renovação/validação real acontece
 * em /api/auth/session e nas chamadas à API).
 */
export function middleware(req: NextRequest) {
  const { pathname, origin } = req.nextUrl
  const token = req.cookies.get(SESSION_COOKIE)?.value
  const decoded = token ? decodeToken(token) : null
  const hasValidAccess = !!decoded && !isExpired(decoded.exp)
  const hasRefresh = !!req.cookies.get(REFRESH_COOKIE)?.value
  const isAuthed = hasValidAccess || hasRefresh

  /* Quem chega para ENTRAR. Estando autenticado, não faz sentido ver estas telas. */
  const isEntrada = pathname.startsWith('/sign-in') || pathname.startsWith('/sign-up')

  /* Recuperação de senha precisa funcionar sem sessão — é exatamente quem não
     consegue entrar que a usa. E continua acessível para quem ESTÁ autenticado: o
     link do e-mail pode ser aberto no navegador onde a sessão antiga ainda existe, e
     mandar a pessoa para o dashboard esconderia a única tela que ela quer. */
  const isRecuperacao =
    pathname.startsWith('/esqueci-senha') || pathname.startsWith('/redefinir-senha')

  /* CSP com nonce novo a cada requisição (S-26): vai no cabeçalho da REQUISIÇÃO, de onde
     o Next lê o nonce para os próprios scripts (e o layout o lê para o script de tema),
     e no da RESPOSTA, que é o que o navegador obedece. Ver lib/csp.ts. */
  const nonce = novoNonce()
  const csp = cspComNonce(nonce, process.env.NODE_ENV !== 'production')
  /* Aviso de privacidade (LGPD, P-11): lido antes de entrar, por quem está ou não logado.
     Segue o caminho normal (com a CSP), só sem exigir sessão. */
  const isAvisoDePrivacidade = ehAvisoDePrivacidade(pathname)

  if (!isAuthed && !isEntrada && !isRecuperacao && !isAvisoDePrivacidade) {
    const url = new URL('/sign-in', origin)
    url.searchParams.set('callbackUrl', pathname)
    return comCsp(NextResponse.redirect(url), csp)
  }
  if (isAuthed && isEntrada) {
    return comCsp(NextResponse.redirect(new URL('/dashboard', origin)), csp)
  }
  const cabecalhos = new Headers(req.headers)
  cabecalhos.set('x-nonce', nonce)
  cabecalhos.set('content-security-policy', csp)
  return comCsp(NextResponse.next({ request: { headers: cabecalhos } }), csp)
}

function comCsp(res: NextResponse, csp: string): NextResponse {
  res.headers.set('Content-Security-Policy', csp)
  return res
}

export const config = {
  // Tudo exceto /api (handlers de auth), /bff (proxy — deve devolver 401 JSON, não
  // redirect HTML), assets e estáticos.
  matcher: ['/((?!api|bff|_next/static|_next/image|favicon.ico|.*\\.).*)'],
}
