import { centavos, decimal, numeroDecimal } from './decimal'

/* Coerção numérica única. O front modela valor como string ('5000.00'), o backend lê
   `Decimal` do Prisma (colunas DECIMAL(18,2)) e o JSON antigo traz `number`; estas
   funções aceitam os três e são a razão de o core conseguir servir aos dois lados sem
   um DTO intermediário. A conversão passa pelo decimal exato (./decimal): o número que
   sai é o do texto, sem resíduo binário. */

export type Numeric = string | number | null | undefined

/** Número a partir de string, number ou Decimal do Prisma. Inválido/ausente = 0. Mesma
 *  semântica do `parseFloat(x) || 0` que existia antes ('12abc' → 12). */
export function num(x: Numeric): number {
  return numeroDecimal(x)
}

/** Inteiro a partir de string ou number (quantidade de parcelas). */
export function int(x: Numeric): number {
  if (typeof x === 'number') return Number.isFinite(x) ? Math.trunc(x) : 0
  if (typeof x === 'string') {
    const n = parseInt(x, 10)
    return Number.isFinite(n) ? n : 0
  }
  return 0
}

/** Percentual digitado pelo usuário — aceita vírgula decimal ('4,62'). */
export function pct(x: Numeric): number {
  if (typeof x === 'string') return numeroDecimal(decimal(x.replace(',', '.')))
  return num(x)
}

/** Arredonda para centavos. Dinheiro gravado no contrato tem 2 casas. O arredondamento
 *  é feito no decimal exato — `Math.round(1.005 * 100)` dava 100, não 101. */
export function round2(n: number): number {
  return centavos(n)
}
