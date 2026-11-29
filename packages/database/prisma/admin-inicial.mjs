import { randomInt } from 'node:crypto'

/* Regras do administrador inicial, separadas do seed para terem teste (S-06, S-10).
 *
 * - Não existe mais senha padrão: sem ADMIN_PASSWORD, a senha é GERADA aqui, única por
 *   instalação, e o seed a mostra uma única vez. Uma senha publicada no repositório
 *   funcionaria em toda instalação que esquecesse de trocá-la.
 * - O admin nasce com troca obrigatória de senha (quem instalou conhece a senha).
 * - Rodar o seed de novo NÃO toca no admin existente: nem senha, nem papel, nem status.
 *   Antes, o seed reativava e promovia o admin — quem tivesse sido inativado de propósito
 *   voltava a entrar só porque alguém rodou o seed outra vez. */

// Sem caracteres que se confundem ao ler na tela ou digitar (0/O, 1/l/I).
const MINUSCULAS = 'abcdefghijkmnopqrstuvwxyz'
const MAIUSCULAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITOS = '23456789'
const SIMBOLOS = '#%*+-=?@_'

function sortear(conjunto) {
  return conjunto[randomInt(conjunto.length)]
}

/** Senha aleatória forte (fonte criptográfica), com as quatro classes. */
export function gerarSenha(tamanho = 20) {
  const todos = MINUSCULAS + MAIUSCULAS + DIGITOS + SIMBOLOS
  const chars = [sortear(MINUSCULAS), sortear(MAIUSCULAS), sortear(DIGITOS), sortear(SIMBOLOS)]
  while (chars.length < tamanho) chars.push(sortear(todos))
  // embaralha (Fisher-Yates) para as classes obrigatórias não ficarem sempre no começo
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/**
 * O que o seed faz com o admin.
 * @param {{ id: string } | null} existente  admin com o e-mail configurado, se já existe
 * @param {string | undefined} senhaDoAmbiente  ADMIN_PASSWORD
 * @returns {{ acao: 'manter' } | { acao: 'criar', senha: string, gerada: boolean }}
 */
export function planoDoAdmin(existente, senhaDoAmbiente) {
  if (existente) return { acao: 'manter' }
  if (senhaDoAmbiente) return { acao: 'criar', senha: senhaDoAmbiente, gerada: false }
  return { acao: 'criar', senha: gerarSenha(), gerada: true }
}
