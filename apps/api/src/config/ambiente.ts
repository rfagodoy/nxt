/* Variáveis de ambiente conferidas na SUBIDA (A-05, D-04, S-40c).
 *
 * Antes, só o segredo do JWT e as migrações eram conferidos; o resto falhava na hora de
 * usar — `PORT=abc` subia na porta errada, `STORAGE_DRIVER=r2` sem bucket quebrava no
 * primeiro anexo, `THROTTLE_LIMIT=` vazio virava 0 e travava a API inteira. Aqui tudo é
 * conferido de uma vez, e a API não sobe enquanto houver problema, dizendo QUAL variável
 * e o que fazer. A mensagem nunca mostra o valor: ela vai para o log do serviço.
 *
 * O modelo de cada variável está em `apps/api/.env.example` (um teste garante que toda
 * variável lida pelo código está lá). */

type Ambiente = Record<string, string | undefined>

const INTEIROS_POSITIVOS = [
  'PORT',
  'THROTTLE_TTL',
  'THROTTLE_LIMIT',
  'AUTH_REFRESH_TTL_DAYS',
  'AUTH_MAX_FAILED',
  'AUTH_LOCK_MINUTES',
  'AUTH_IP_MAX',
  'AUTH_IP_WINDOW_MS',
  'MAIL_PORT',
  'ERROS_RETENCAO_DIAS',
  // da E2 (sessão): opcionais, padrões 12 h e 5000 ms
  'AUTH_SESSION_MAX_HOURS',
  'AUTH_SESSION_CACHE_MS',
] as const

const LISTAS: Record<string, string[]> = {
  NODE_ENV: ['production', 'development', 'test'],
  STORAGE_DRIVER: ['local', 'r2', 's3'],
  LOG_FORMAT: ['json', 'text'],
  MAIL_SECURE: ['true', 'false'],
  AUTH_MFA_ADMIN_OBRIGATORIO: ['true', 'false'],
}

const definida = (v: string | undefined): v is string => v !== undefined && v.trim() !== ''

export function validarAmbiente(env: Ambiente): string[] {
  const problemas: string[] = []
  const producao = env.NODE_ENV === 'production'

  if (!definida(env.DATABASE_URL)) {
    problemas.push(
      'DATABASE_URL: obrigatória. Informe a conexão com o SQL Server (modelo em .env.example).',
    )
  } else if (!/^sqlserver:\/\//i.test(env.DATABASE_URL.trim())) {
    problemas.push('DATABASE_URL: precisa começar com sqlserver:// (o Nxt usa SQL Server).')
  }

  if (!definida(env.AUTH_JWT_SECRET)) {
    problemas.push(
      'AUTH_JWT_SECRET: obrigatória. Gere um valor aleatório de 64 caracteres (ex.: openssl rand -base64 48).',
    )
  }

  for (const chave of INTEIROS_POSITIVOS) {
    const v = env[chave]
    if (v === undefined) continue
    const n = Number(v)
    if (!/^\d+$/.test(v.trim()) || !Number.isSafeInteger(n) || n <= 0) {
      problemas.push(`${chave}: precisa ser um número inteiro maior que zero.`)
    }
  }

  for (const [chave, aceitos] of Object.entries(LISTAS)) {
    const v = env[chave]
    if (definida(v) && !aceitos.includes(v.trim().toLowerCase())) {
      problemas.push(`${chave}: use um destes valores: ${aceitos.join(', ')}.`)
    }
  }

  if (definida(env.AUTH_JWT_TTL) && !/^\d+[smhd]?$/.test(env.AUTH_JWT_TTL.trim())) {
    problemas.push('AUTH_JWT_TTL: use um número seguido de s, m, h ou d (ex.: 15m).')
  }

  if (definida(env.WEB_URL)) {
    try {
      const u = new URL(env.WEB_URL.trim())
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('protocolo')
    } catch {
      problemas.push(
        'WEB_URL: precisa ser um endereço http:// ou https:// (ex.: https://nxt.suaempresa.com.br).',
      )
    }
  }

  const driver = (env.STORAGE_DRIVER ?? 'local').trim().toLowerCase()
  if (driver === 'r2' || driver === 's3') {
    for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']) {
      if (k === 'R2_ACCOUNT_ID' && definida(env.R2_ENDPOINT)) continue
      if (!definida(env[k])) problemas.push(`${k}: obrigatória quando STORAGE_DRIVER=${driver}.`)
    }
  }

  /* S-08: o segundo fator do administrador só pode ser desligado fora de produção — é o
     que deixa os roteiros de teste e o E2E entrarem com o admin sem o aplicativo. Em
     produção, desligá-lo por engano abriria a conta mais poderosa só com a senha. */
  if (producao && env.AUTH_MFA_ADMIN_OBRIGATORIO?.trim().toLowerCase() === 'false') {
    problemas.push(
      'AUTH_MFA_ADMIN_OBRIGATORIO: false não é aceito em produção. Remova a variável (o padrão é true); ela existe só para ambientes de teste.',
    )
  }

  /* S-40c: a senha do SMTP é cifrada com MAIL_ENCRYPTION_KEY. Cair no segredo do JWT
     juntava as duas chaves num ponto só — quem vazasse uma tinha as duas. Em produção a
     chave é obrigatória e diferente; o instalador já a gera na primeira instalação. */
  if (producao) {
    const chave = env.MAIL_ENCRYPTION_KEY
    if (!definida(chave)) {
      problemas.push(
        'MAIL_ENCRYPTION_KEY: obrigatória em produção. Gere um valor aleatório de 64 caracteres; se já havia senha de e-mail guardada, rode tools/rotate-mail-key.mjs (com a API parada) para recifrá-la.',
      )
    } else if (chave.trim().length < 32) {
      problemas.push('MAIL_ENCRYPTION_KEY: precisa ter pelo menos 32 caracteres.')
    } else if (chave === env.AUTH_JWT_SECRET) {
      problemas.push('MAIL_ENCRYPTION_KEY: precisa ser diferente de AUTH_JWT_SECRET.')
    }
  }

  return problemas
}

/** Para a subida da API: lança com todos os problemas numa mensagem só. */
export function conferirAmbiente(env: Ambiente = process.env): void {
  const problemas = validarAmbiente(env)
  if (problemas.length === 0) return
  throw new Error(
    'A API não pode subir: há variável de ambiente faltando ou inválida (arquivo .env da API ou variáveis do serviço).\n' +
      problemas.map((p) => `  - ${p}`).join('\n'),
  )
}
