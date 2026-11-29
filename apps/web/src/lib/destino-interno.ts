/**
 * Destino depois do login (ou de qualquer volta por `?callbackUrl=`): só caminho
 * do próprio sistema. O valor vem da URL, então qualquer um pode montar um link
 * com `https://site-falso` ou `javascript:...`; sem esta conferência, o login
 * mandaria o usuário para fora (ou rodaria script com a sessão dele).
 *
 * Regras: texto de até 2000 caracteres, começando por uma barra que não é
 * seguida de outra barra nem de contrabarra (o navegador lê `//x` e `/\x` como
 * outro site). Depois resolve contra uma origem fictícia e confere que a origem
 * não mudou. Qualquer dúvida devolve o padrão.
 */
const CAMINHO_INTERNO = /^\/(?![/\\])/
const ORIGEM_FICTICIA = 'https://interno.invalid'
const TAMANHO_MAXIMO = 2000

export function destinoInterno(destino: unknown, padrao = '/dashboard'): string {
  try {
    if (typeof destino !== 'string' || destino.length > TAMANHO_MAXIMO) return padrao
    if (!CAMINHO_INTERNO.test(destino)) return padrao
    const url = new URL(destino, ORIGEM_FICTICIA)
    if (url.origin !== ORIGEM_FICTICIA) return padrao
    const caminho = url.pathname + url.search + url.hash
    return CAMINHO_INTERNO.test(caminho) ? caminho : padrao
  } catch {
    return padrao
  }
}
