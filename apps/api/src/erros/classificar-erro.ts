import { HttpException } from '@nestjs/common'

/* Decide o que o cliente ouve de cada falha.
 *
 * Por que existe: sem um ponto único, cada controller tratava o erro do seu jeito — e o
 * que ninguém tratava saía como "Internal server error", em inglês, ou pior, com o texto
 * do Prisma (nome de tabela e de constraint) na tela. Aqui a regra é uma só:
 *
 *  - erro ESPERADO (entrada inválida, sem permissão, conflito): 4xx com a frase da regra;
 *  - erro INESPERADO: 500 com frase genérica; o detalhe vai só para o log e para a tabela
 *    de erros, ligado ao usuário pela referência (o mesmo `x-request-id` do log de acesso).
 *
 * O Prisma é reconhecido pelo `code` e não pela classe: a classe vem de um pacote gerado
 * e de outra cópia do módulo em teste; o código (P2002…) é o contrato estável. */

export const FRASE_ERRO_INESPERADO =
  'Não foi possível concluir a operação por um erro no sistema. Tente de novo; se continuar, informe o código de referência ao suporte.'

export interface ErroClassificado {
  status: number
  corpo: Record<string, unknown>
  /** true = defeito nosso: vai para o log de erro e para a tabela de erros */
  inesperado: boolean
}

/** Códigos do Prisma que são consequência de dado, não de defeito. */
const PRISMA_ESPERADOS: Record<string, { status: number; message: string }> = {
  P2002: { status: 409, message: 'Já existe um registro com esses dados.' },
  P2003: {
    status: 409,
    message: 'Este registro está ligado a outros e não pode ser alterado desse jeito.',
  },
  P2025: { status: 404, message: 'Registro não encontrado.' },
}

const DEPENDENCIA_FORA = new Set([502, 503, 504])

/* F-01: o Nest, o Passport, o Throttler e o Multer respondem em inglês quando ninguém
   passou frase ("Forbidden resource", "Cannot GET /x", "File too large"…). Só essas
   frases conhecidas são trocadas; a frase própria de quem lançou passa intacta. */
const FRASES_DO_FRAMEWORK = new Set([
  'bad request',
  'unauthorized',
  'forbidden',
  'forbidden resource',
  'not found',
  'conflict',
  'payload too large',
  'file too large',
  'too many requests',
  'unexpected field',
  'method not allowed',
  'not acceptable',
  'unsupported media type',
  'unprocessable entity',
  'request entity too large',
  'gone',
])
function ehFraseDoFramework(m: string): boolean {
  const t = m.trim().toLowerCase()
  return (
    FRASES_DO_FRAMEWORK.has(t) ||
    /^cannot (get|post|put|patch|delete|head|options) /.test(t) ||
    t.startsWith('throttlerexception')
  )
}

const FRASE_POR_STATUS: Record<number, string> = {
  400: 'Dados inválidos.',
  401: 'Sua sessão terminou. Entre de novo.',
  403: 'Você não tem permissão para fazer isto.',
  404: 'Não encontrado.',
  405: 'Operação não permitida.',
  406: 'Formato de resposta não aceito.',
  409: 'Os dados mudaram enquanto você editava. Atualize a tela e tente de novo.',
  410: 'Não encontrado.',
  413: 'O arquivo ou os dados enviados passam do tamanho permitido.',
  415: 'Formato de envio não aceito.',
  422: 'Dados inválidos.',
  429: 'Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.',
}

function codigoDoPrisma(erro: unknown): string | null {
  if (!erro || typeof erro !== 'object') return null
  const e = erro as { name?: unknown; code?: unknown }
  if (typeof e.code !== 'string' || !/^P\d{4}$/.test(e.code)) return null
  return typeof e.name === 'string' && e.name.startsWith('PrismaClient') ? e.code : null
}

const inesperado = (): ErroClassificado => ({
  status: 500,
  corpo: { statusCode: 500, message: FRASE_ERRO_INESPERADO },
  inesperado: true,
})

export function classificarErro(erro: unknown): ErroClassificado {
  if (erro instanceof HttpException) {
    const status = erro.getStatus()
    /* 502/503/504 lançados de propósito dizem que um serviço de FORA está fora do ar
       (Banco Central, CEP, CNPJ): frase nossa, nada a esconder, não é defeito. */
    if (status >= 500 && !DEPENDENCIA_FORA.has(status)) return { ...inesperado(), status }
    const resposta = erro.getResponse()
    const corpo: Record<string, unknown> =
      typeof resposta === 'string'
        ? { statusCode: status, message: resposta }
        : { statusCode: status, ...(resposta as Record<string, unknown>) }
    if (
      typeof corpo.message === 'string' &&
      ehFraseDoFramework(corpo.message) &&
      FRASE_POR_STATUS[status]
    ) {
      corpo.message = FRASE_POR_STATUS[status]
    }
    return { status, corpo, inesperado: false }
  }

  const codigo = codigoDoPrisma(erro)
  if (codigo && PRISMA_ESPERADOS[codigo]) {
    const { status, message } = PRISMA_ESPERADOS[codigo]
    return { status, corpo: { statusCode: status, message }, inesperado: false }
  }

  return inesperado()
}
