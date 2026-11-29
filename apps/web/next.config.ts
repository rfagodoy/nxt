import type { NextConfig } from 'next'
import { execSync } from 'node:child_process'
import { CSP_SEM_PAGINA } from './csp-sem-pagina'

const isProd = process.env.NODE_ENV === 'production'

/* Versão mostrada no menu do usuário. NXT_VERSAO (instalador/CI) tem prioridade; senão a
   tag do git (`v1.0.0-ada`, ou `v1.0.0-ada-3-gabc1234` fora de uma release; o menu formata); sem git,
   a do package.json. Fica gravada no build. */
function versao(): string {
  if (process.env.NXT_VERSAO) return process.env.NXT_VERSAO
  try {
    return execSync('git describe --tags --always', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return process.env.npm_package_version ?? 'desconhecida'
  }
}

// Content-Security-Policy: das PÁGINAS, com nonce por requisição, vem do middleware.ts
// (src/lib/csp.ts — S-26). Aqui fica só a das respostas que não são página (/api, /bff:
// JSON e arquivos), que não precisam rodar nada.
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  // S-32: a página não divide contexto com janela de outra origem, e nada daqui é
  // embutido por outro site.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  // HSTS só em produção (só faz sentido sob HTTPS; on-prem em http interno não deve forçar).
  ...(isProd
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]
    : []),
]

const nextConfig: NextConfig = {
  devIndicators: false,
  env: { NEXT_PUBLIC_NXT_VERSAO: versao() },
  // Não anunciar o framework (remove o header X-Powered-By: Next.js).
  poweredByHeader: false,
  transpilePackages: [
    '@nxt/types',
    '@nxt/contracts-core',
    '@nxt/workflow-core',
    '@nxt/screens-core',
  ],
  webpack: (config) => {
    config.externals = [...(config.externals || []), { canvas: 'canvas' }]
    return config
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        source: '/api/:path*',
        headers: [{ key: 'Content-Security-Policy', value: CSP_SEM_PAGINA }],
      },
      {
        source: '/bff/:path*',
        headers: [{ key: 'Content-Security-Policy', value: CSP_SEM_PAGINA }],
      },
      /* Arquivos com extensão na raiz (robots.txt, ícones, um sitemap.xml inexistente):
         o middleware não passa por caminhos com ponto, e o ZAP de 29/11/2026 os achou sem
         CSP. Não são página: não rodam nada. */
      {
        source: '/:arquivo([^/]+\\.(?:txt|xml|png|ico|svg|json|webmanifest))',
        headers: [{ key: 'Content-Security-Policy', value: CSP_SEM_PAGINA }],
      },
    ]
  },
  /* /processes → /workflows (2026-08-21): a rota em inglês diferia de /processos (a
     LISTA de execuções, pt) por UMA letra — receita de abrir a tela errada. O nome novo
     casa com o rótulo do menu ("Workflows"). Permanentes: favoritos antigos seguem. */
  async redirects() {
    return [{ source: '/processes/:path*', destination: '/workflows/:path*', permanent: true }]
  },
}

export default nextConfig
