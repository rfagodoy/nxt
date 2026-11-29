/* Limites e segurança da conexão com o banco (B-09, E-02, B-11).
 *
 * Por que existe:
 *  - Sem limite de conexões, um pico de uso (ou uma tela lenta) toma todas as conexões
 *    do SQL Server e derruba o sistema inteiro. `connectionLimit` limita o pool e
 *    `poolTimeout` faz o pedido que não conseguiu conexão falhar em segundos, em vez de
 *    ficar pendurado.
 *  - Sem tempo máximo, uma consulta que travou segura a conexão para sempre.
 *    `socketTimeout` é o teto de cada consulta (segundos).
 *  - Aceitar certificado não confiável (`trustServerCertificate=true`) ou desligar a
 *    cifragem (`encrypt=false`) é aceitável na máquina de desenvolvimento, nunca em
 *    produção — e "o padrão inseguro é o que acaba em produção, porque ninguém mexe no
 *    que funciona". A API se recusa a subir assim com NODE_ENV=production.
 *
 * Os nomes dos parâmetros são os do conector SQL Server do Prisma (sem diferença entre
 * maiúsculas e minúsculas); conferidos contra o banco: `connectionLimit=1;poolTimeout=1`
 * devolve P2024 no segundo pedido simultâneo e `socketTimeout=1` corta um WAITFOR de 3 s.
 */

type Env = Record<string, string | undefined>

const inteiro = (v: string | undefined, padrao: number) => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : padrao
}

/** Parâmetros do texto de conexão do SQL Server ("chave=valor;…"), chaves em minúsculas. */
function parametros(url: string): Map<string, string> {
  const m = new Map<string, string>()
  for (const parte of url.split(';').slice(1)) {
    const i = parte.indexOf('=')
    if (i > 0) m.set(parte.slice(0, i).trim().toLowerCase(), parte.slice(i + 1).trim())
  }
  return m
}

/** Acrescenta o limite de conexões, a espera máxima por conexão e o tempo máximo de
 *  consulta quando a URL não os traz. O que a URL já define vale (quem instala decide). */
export function urlComLimites(url: string, env: Env = process.env): string {
  const tem = parametros(url)
  const extras: string[] = []
  if (!tem.has('connectionlimit') && !tem.has('connection_limit'))
    extras.push(`connectionLimit=${inteiro(env.DB_POOL_MAX, 10)}`)
  if (!tem.has('pooltimeout') && !tem.has('pool_timeout'))
    extras.push(`poolTimeout=${inteiro(env.DB_POOL_TIMEOUT_S, 10)}`)
  if (!tem.has('sockettimeout') && !tem.has('socket_timeout'))
    extras.push(`socketTimeout=${inteiro(env.DB_QUERY_TIMEOUT_S, 120)}`)
  if (!extras.length) return url
  return `${url.replace(/;+\s*$/, '')};${extras.join(';')}`
}

/** Em produção, recusa conexão sem cifragem ou sem validar o certificado do servidor. */
export function conferirConexaoSegura(
  url: string,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): void {
  if (nodeEnv !== 'production') return
  const p = parametros(url)
  if ((p.get('trustservercertificate') ?? '').toLowerCase() === 'true')
    throw new Error(
      'Conexão com o banco recusada: em produção o certificado do SQL Server precisa ser validado. ' +
        'Tire "trustServerCertificate=true" do DATABASE_URL e instale um certificado confiável no servidor do banco.',
    )
  if ((p.get('encrypt') ?? '').toLowerCase() === 'false')
    throw new Error(
      'Conexão com o banco recusada: em produção a conexão precisa ser cifrada. Use "encrypt=true" no DATABASE_URL.',
    )
}

/** Espera máxima para abrir e tempo máximo de uma transação. Valem para TODA
 *  `$transaction` da API (o PrismaClient recebe como padrão). */
export function opcoesDeTransacao(env: Env = process.env): { maxWait: number; timeout: number } {
  return {
    maxWait: inteiro(env.DB_TX_MAX_WAIT_MS, 5_000),
    timeout: inteiro(env.DB_TX_TIMEOUT_MS, 20_000),
  }
}
