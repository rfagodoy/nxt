import type { Request } from 'express'

export interface ClientContext {
  ip?: string
  userAgent?: string
}

/** Endereços de loopback: só uma conexão vinda daqui (o Next, na mesma máquina)
 *  pode dizer qual é o IP do cliente. */
export const ENDERECOS_LOCAIS: ReadonlySet<string> = new Set([
  '127.0.0.1',
  '::1',
  '::ffff:127.0.0.1',
])

/**
 * Extrai IP e user-agent do request.
 *
 * O IP do cliente decide o limite de tentativas de login e vai para a auditoria,
 * então não pode ser escolhido por quem chama. O `X-Forwarded-For` é texto livre:
 * qualquer um manda o valor que quiser. Por isso ele só vale quando a conexão vem
 * de loopback (o BFF do Next, que monta o cabeçalho com o IP que o nginx viu), e
 * mesmo assim só o ÚLTIMO item — o que o proxy local acrescentou. Conexão de fora
 * (alguém falando direto com a porta da API) usa o endereço da própria conexão.
 */
export function clientContext(req: Request): ClientContext {
  const ua = req.headers['user-agent'] as string | undefined
  return { ip: ipDoCliente(req), userAgent: ua?.slice(0, 300) }
}

function ipDoCliente(req: Request): string | undefined {
  const direto = req.socket?.remoteAddress ?? req.ip
  if (!direto || !ENDERECOS_LOCAIS.has(direto)) return direto
  const cabecalho = req.headers['x-forwarded-for']
  const texto = Array.isArray(cabecalho) ? cabecalho.join(',') : cabecalho
  const itens = (texto ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return itens.at(-1) ?? direto
}
