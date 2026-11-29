/**
 * Defesa CSRF das rotas que gravam e autenticam pelo cookie (`/api/auth/*`).
 *
 * Um site de fora consegue mandar o navegador do usuário fazer um POST para cá
 * (login com outra conta, logout, troca de token); o `sameSite=lax` do cookie
 * reduz o estrago, mas a barreira explícita é conferir de onde o pedido veio:
 *
 * - `Sec-Fetch-Site`, quando o navegador manda, tem de ser `same-origin` (ele é
 *   posto pelo próprio navegador e o JavaScript da página não consegue mudar);
 * - e o `Origin` tem de ter o mesmo host do `Host` (mesma regra do BFF).
 */
export function mesmaOrigem(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return false
  const origem = req.headers.get('origin')
  const host = req.headers.get('host')
  if (!origem || !host) return false
  try {
    return new URL(origem).host === host
  } catch {
    return false
  }
}

/** Resposta 403 para pedido de outra origem; `null` quando pode seguir. */
export function recusaOutraOrigem(req: Request): Response | null {
  if (mesmaOrigem(req)) return null
  return Response.json({ error: 'Origem não permitida.' }, { status: 403 })
}
