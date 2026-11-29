/* Texto de erro para a tela (F-01, S-41, S-43).
 *
 * Duas regras: (1) o 4xx mostra o motivo que a API deu, que é frase de regra em
 * português; (2) o 5xx nunca mostra texto do servidor — mostra uma frase fixa com o
 * código de referência, que é o número que o suporte procura na tela Sistema › Erros.
 * E um erro que não veio da API (falha de rede, defeito do próprio código da tela)
 * nunca tem o `message` exibido: ele é técnico e em inglês ("Failed to fetch"). */

/** Erro cuja mensagem já é texto para o usuário (montado a partir da resposta da API). */
export class FalhaDaApi extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'FalhaDaApi'
  }
}

const DEPENDENCIA_FORA = new Set([502, 503, 504])

function motivo(corpo: unknown): string {
  const m = (corpo as { message?: unknown } | null)?.message
  const texto = Array.isArray(m)
    ? m.filter((x): x is string => typeof x === 'string').join('; ')
    : typeof m === 'string'
      ? m
      : ''
  return texto.trim()
}

export function textoDoErro(
  status: number,
  corpo: unknown,
  refCabecalho: string | null,
  padrao: string,
): string {
  const m = motivo(corpo)
  if (status >= 500 && !(DEPENDENCIA_FORA.has(status) && m)) {
    const r = (corpo as { referencia?: unknown } | null)?.referencia
    const ref = typeof r === 'string' && r ? r : refCabecalho
    return ref
      ? `${padrao} por um erro no sistema. Tente de novo; se continuar, informe ao suporte o código ${ref}.`
      : `${padrao} por um erro no sistema. Tente de novo em instantes.`
  }
  if (m) return `${padrao}: ${m}`
  return `${padrao} (erro ${status}).`
}

/** Mensagem para o `catch` de uma ação da tela. */
export function mensagemDeFalha(e: unknown, padrao: string): string {
  if (e instanceof FalhaDaApi) return e.message
  return `${padrao}. Confira a conexão e tente de novo.`
}
