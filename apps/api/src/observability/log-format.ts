/* Formato de log. Puro e testável — o formato é justamente o que ninguém confere até
 * o dia em que precisa procurar uma linha específica às duas da manhã.
 *
 * Em PRODUÇÃO sai JSON de uma linha por evento, porque log de produção não é lido por
 * gente: é lido por `grep`, por coletor, por quem exporta para uma planilha. Em
 * desenvolvimento sai texto colorido, porque aí é lido por gente mesmo.
 *
 * Regra dura: NUNCA logar corpo de requisição, cabeçalho de autorização, senha, token
 * ou documento. O log costuma ser o lugar menos protegido do sistema — vai para arquivo
 * em disco, é copiado em chamado de suporte, aparece em captura de tela. O que não pode
 * vazar não entra aqui.
 */

export interface EventoLog {
  nivel: 'log' | 'error' | 'warn' | 'debug' | 'verbose'
  contexto?: string
  mensagem: string
  requestId?: string
  /** Campos extras já saneados por quem chama. */
  extra?: Record<string, unknown>
  timestamp: string
}

/** Chaves que nunca podem sair no log, mesmo que alguém as passe em `extra`.
 *  É rede de segurança: a regra principal é não coletar, esta é para quando falhar. */
const PROIBIDAS = new Set([
  'password',
  'senha',
  'newpassword',
  'currentpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'cookie',
  'secret',
  'pass',
  'documento',
  'cpf',
  'cnpj',
  // segundo fator (S-08): segredo TOTP, código digitado, desafio do login e recuperação
  'segredo',
  'codigo',
  'codigos',
  'desafio',
  'codigosderecuperacao',
  'segundofatorsegredo',
  'segundofatorpendente',
  'codigohash',
  'tokenhash',
  'otp',
  'uri',
])

export function sanear(
  extra: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!extra) return undefined
  const saida: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(extra)) {
    saida[k] = PROIBIDAS.has(k.toLowerCase()) ? '[oculto]' : v
  }
  return saida
}

/* Padrões de segredo e de documento em TEXTO LIVRE. `sanear` só protege as chaves de
 * `extra`, e o logger não preenche `extra`: a mensagem é que carrega o dado — "falhou
 * com password=…", a connection string no erro do Prisma, o CPF no texto do P2002.
 * A ordem importa: o JWT e o Bearer saem antes que o padrão de chave=valor os corte. */
const OCULTO = '[oculto]'
const PADROES_SECRETOS: Array<[RegExp, string]> = [
  [/\bBearer\s+[\w.~+/=-]+/gi, `Bearer ${OCULTO}`],
  [/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g, OCULTO],
  // URI do aplicativo autenticador (S-08): carrega o segredo TOTP inteiro
  [/\botpauth:\/\/[^\s"']+/gi, OCULTO],
  // chave=valor e chave: valor (com ou sem aspas). O valor vai até ; , espaço ou aspa.
  // codigo/desafio/otp: o código digitado e o desafio do segundo fator (S-08).
  [
    /(?<![A-Za-z])(password|senha|secret|segredo|token|pass|pwd|api[_-]?key|codigos?|desafio|otp)(\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s;,&"']+)/gi,
    `$1$2${OCULTO}`,
  ],
  // CPF e CNPJ formatados
  [/(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g, OCULTO],
  [/(?<!\d)\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}(?!\d)/g, OCULTO],
  // só dígitos: 11 (CPF) ou 14 (CNPJ) isolados
  [/(?<!\d)(\d{11}|\d{14})(?!\d)/g, OCULTO],
]

/** Tira segredo e documento de um texto livre (mensagem de log, pilha, erro guardado). */
export function sanearTexto(texto: string): string {
  let s = texto
  for (const [re, troca] of PADROES_SECRETOS) s = s.replace(re, troca)
  return s
}

export function formatarJson(e: EventoLog): string {
  const linha: Record<string, unknown> = {
    ts: e.timestamp,
    nivel: e.nivel,
    ctx: e.contexto,
    msg: sanearTexto(e.mensagem),
    ...(e.requestId ? { req: e.requestId } : {}),
    ...(sanear(e.extra) ?? {}),
  }
  for (const k of Object.keys(linha)) if (linha[k] === undefined) delete linha[k]
  return JSON.stringify(linha)
}

export function formatarTexto(e: EventoLog): string {
  const req = e.requestId ? ` [${e.requestId}]` : ''
  const ctx = e.contexto ? ` [${e.contexto}]` : ''
  const extra =
    e.extra && Object.keys(e.extra).length > 0 ? ` ${JSON.stringify(sanear(e.extra))}` : ''
  return `${e.timestamp} ${e.nivel.toUpperCase().padEnd(5)}${ctx}${req} ${sanearTexto(e.mensagem)}${extra}`
}

/** Classifica a requisição para o log de acesso. 4xx e 5xx contam histórias
 *  diferentes: 4xx é quase sempre cliente errado, 5xx é sempre nosso. */
export function nivelPorStatus(status: number): EventoLog['nivel'] {
  if (status >= 500) return 'error'
  if (status >= 400) return 'warn'
  return 'log'
}

/** Tira identificadores da rota para o log agrupar: `/api/contracts/ckz9.../aditivos`
 *  vira `/api/contracts/:id/aditivos`. Sem isso, contar "quantas chamadas neste
 *  endpoint" é impossível — cada id vira um endpoint diferente. */
export function rotaGenerica(url: string): string {
  const semQuery = url.split('?')[0]
  return semQuery
    .split('/')
    .map((p) => {
      if (!p) return p
      if (/^c[a-z0-9]{20,}$/i.test(p)) return ':id' // cuid
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p)) return ':id' // uuid
      if (/^\d+$/.test(p)) return ':n'
      return p
    })
    .join('/')
}

/** Amostra do log de acesso (L-11). 401 e 404 sem usuário são o ruído de varredura e de
 *  sessão vencida: um robô batendo em rotas a esmo enche o log de aviso e esconde o que
 *  interessa. Desses, só 1 a cada 100 é registrado (o `n` é o contador do middleware);
 *  todo o resto — inclusive 401/404 de quem está logado — sai sempre. */
export const AMOSTRA_ANONIMO = 100
export function registrarAcesso(status: number, autenticado: boolean, n: number): boolean {
  if (autenticado || (status !== 401 && status !== 404)) return true
  return n % AMOSTRA_ANONIMO === 1
}
