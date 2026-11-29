import { randomBytes } from 'node:crypto'
import { hashPassword, verifyPassword } from '../password'
import { base32Codificar } from './totp'

/* Códigos de recuperação do segundo fator (S-08): para quem perdeu ou trocou o celular
 * sem precisar chamar o administrador. Dez, de uso único, mostrados UMA vez na ativação.
 * No banco fica só o hash scrypt, o mesmo das senhas (password.ts): quem lê o banco não
 * consegue usá-los. Cada um tem 50 bits aleatórios — não dá para adivinhar dentro do
 * limite de tentativas do login. */

export const QUANTIDADE_DE_CODIGOS = 10
const TAMANHO = 10

/** Formato de exibição `xxxxx-xxxxx`, em base32 minúsculo (sem 0/1/8/9, que confundem). */
export function gerarCodigosDeRecuperacao(quantidade: number = QUANTIDADE_DE_CODIGOS): string[] {
  const codigos = new Set<string>()
  while (codigos.size < quantidade) {
    const bruto = base32Codificar(randomBytes(7)).slice(0, TAMANHO).toLowerCase()
    codigos.add(`${bruto.slice(0, 5)}-${bruto.slice(5)}`)
  }
  return [...codigos]
}

/** Sem espaço nem hífen, em minúsculas: é assim que o hash é calculado. */
export function normalizarCodigoDeRecuperacao(codigo: string): string {
  return codigo.replace(/[\s-]/g, '').toLowerCase()
}

/** O digitado tem a forma de um código de recuperação (e não de um código de 6 dígitos)? */
export function pareceCodigoDeRecuperacao(codigo: string): boolean {
  return new RegExp(`^[a-z2-7]{${TAMANHO}}$`).test(normalizarCodigoDeRecuperacao(codigo))
}

export function hashDoCodigo(codigo: string): Promise<string> {
  return hashPassword(normalizarCodigoDeRecuperacao(codigo))
}

/** O id do código guardado que confere com o digitado, ou `null`. Confere todos (são no
 *  máximo dez) para o tempo de resposta não dizer em que posição estava. */
export async function qualCodigoConfere(
  digitado: string,
  guardados: Array<{ id: string; codigoHash: string }>,
): Promise<string | null> {
  if (!pareceCodigoDeRecuperacao(digitado)) return null
  const normal = normalizarCodigoDeRecuperacao(digitado)
  let achado: string | null = null
  for (const g of guardados) {
    if ((await verifyPassword(normal, g.codigoHash)) && achado === null) achado = g.id
  }
  return achado
}
