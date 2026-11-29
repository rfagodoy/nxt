import 'server-only'

/**
 * Como o servidor do Next fala com a API.
 *
 * O navegador nunca fala com a API: o nginx publica só o web, e a API ouve em
 * 127.0.0.1 (decisão do PO de 29/11/2026). Por isso o endereço da API é lido do
 * ambiente DO SERVIDOR a cada chamada (`NXT_API_URL`), e não de uma variável
 * `NEXT_PUBLIC_*`, que seria embutida no bundle no momento do build.
 */
const API_PADRAO = 'http://127.0.0.1:3001'

export function urlDaApi(): string {
  return (process.env.NXT_API_URL || API_PADRAO).replace(/\/+$/, '')
}

/** Só caracteres de IPv4/IPv6; o resto (texto, script, lista) é descartado. */
const PARECE_IP = /^[0-9a-fA-F:.]{2,45}$/

/**
 * IP do cliente como o nginx o viu. O nginx SOBRESCREVE o `X-Real-IP` com o
 * endereço da conexão, então este valor não pode ser escolhido pelo navegador.
 * O `X-Forwarded-For` que chega aqui é ignorado de propósito: o navegador manda o
 * que quiser nele. Sem nginx (desenvolvimento), não há IP e a API usa o da conexão.
 */
export function ipDoCliente(cabecalhos: Headers): string | undefined {
  const ip = cabecalhos.get('x-real-ip')?.trim()
  return ip && PARECE_IP.test(ip) ? ip : undefined
}

/** Cabeçalho que leva o IP real à API (ela só o aceita vindo de loopback). */
export function cabecalhoDeIp(cabecalhos: Headers): Record<string, string> {
  const ip = ipDoCliente(cabecalhos)
  return ip ? { 'x-forwarded-for': ip } : {}
}
