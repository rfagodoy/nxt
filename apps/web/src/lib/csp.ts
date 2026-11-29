/* Content-Security-Policy com nonce por requisição (S-26, padrão 2.10).
 *
 * Antes: `script-src 'self' 'unsafe-inline'`, porque o Next injeta scripts inline de
 * hidratação. Com isso, a CSP não barrava nada: um `<script>` injetado rodava igual.
 * Agora o `middleware.ts` gera um nonce aleatório a cada requisição e o põe neste
 * cabeçalho — na REQUISIÇÃO (o Next 15.5 lê o nonce dali, em `app-render`, função
 * `getScriptNonceFromHeader`, e o aplica aos próprios scripts) e na RESPOSTA (o que o
 * navegador obedece). Só roda script com o nonce; `'strict-dynamic'` deixa os scripts
 * que esses carregarem (os chunks do Next) rodarem também, sem lista de origens.
 *
 * Usa só Web Crypto: o middleware roda no Edge, sem `node:crypto`. */

export function novoNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

export function cspComNonce(nonce: string, dev: boolean): string {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    // blob:/data:: preview de documento (PDF/imagem via objectURL) e exportação Excel.
    "img-src 'self' data: blob:",
    // fonts.gstatic/googleapis: a janela de preview de documento carrega Manrope do Google Fonts.
    "font-src 'self' data: https://fonts.gstatic.com",
    // estilo inline continua: o Next e as bibliotecas de UI usam atributo style.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    // 'unsafe-eval' só em desenvolvimento: o React de dev usa eval para o stack de erros.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // o navegador só fala com a própria origem (BFF em /bff).
    "connect-src 'self'",
    "frame-src 'self' blob: data:",
    "worker-src 'self' blob:",
  ].join('; ')
}

/** Respostas que não são página (/api, /bff — JSON e arquivos): não rodam nada. */
export const CSP_SEM_PAGINA =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
