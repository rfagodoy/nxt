import { classificarErro } from './classificar-erro'

/** Frase para um erro que NÃO vira resposta HTTP, mas aparece na tela dentro de um
 *  resultado (ex.: a linha que falhou num lote de importação). Mesma regra do filtro
 *  global: esperado mostra a frase da regra; inesperado, frase genérica + referência —
 *  nunca o texto do Prisma (S-43). */
export function fraseDoErro(erro: unknown, referencia?: string): string {
  const { inesperado, corpo } = classificarErro(erro)
  if (!inesperado) {
    const m = corpo.message
    if (Array.isArray(m)) return m.filter((x) => typeof x === 'string').join(' ')
    if (typeof m === 'string' && m.trim()) return m
  }
  const base = 'Não foi possível gravar esta linha por um erro no sistema'
  return referencia ? `${base}. Código de referência: ${referencia}.` : `${base}.`
}
