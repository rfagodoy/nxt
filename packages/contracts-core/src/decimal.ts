/* Dinheiro em decimal EXATO (B-04, decisão do PO de 29/11/2026).
 *
 * Por que existe: `0.1 + 0.2` em ponto flutuante dá 0.30000000000000004. Numa soma de
 * parcelas, num reajuste sobre o total ou num saldo, esse resíduo vira centavo errado —
 * e centavo errado em contrato é divergência com o financeiro do cliente. O banco guarda
 * `DECIMAL(18,2)`; aqui o cálculo também é decimal, do começo ao fim, e só o RESULTADO
 * vira `number` para a tela formatar.
 *
 * Representação: inteiro `bigint` em escala fixa de 10^10 (dez casas). É mais que o
 * suficiente para dinheiro (2 casas) e para percentual de índice (4 casas), e não
 * arredonda nas etapas intermediárias — só quando quem chama pede (`arredondar`).
 *
 * Entrada tolerante, porque o dado existe em três formatos: o número dos registros
 * antigos (Float do Prisma e JSON gravado antes desta mudança), o texto dos novos
 * ('1234.56') e o objeto Decimal que o Prisma devolve das colunas DECIMAL. Inválido
 * ou ausente vale 0 — a mesma semântica do `num()` que existia antes.
 */

export type Decimal = bigint

const CASAS = 10
const ESCALA = 10n ** BigInt(CASAS)

/** Texto decimal canônico ('-1234.5', '1e3', ' 12 ') → bigint na escala. null se inválido. */
function deTexto(bruto: string): Decimal | null {
  const s = bruto.trim()
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(s)
  if (!m || (!m[2] && !m[3])) return null
  const negativo = m[1] === '-'
  let inteiro = m[2] || '0'
  let fracao = m[3] ?? ''
  const exp = m[4] ? parseInt(m[4], 10) : 0
  if (Math.abs(exp) > 40) return null
  /* desloca a vírgula pelo expoente sem passar por número */
  if (exp > 0) {
    const mover = fracao.slice(0, exp).padEnd(exp, '0')
    inteiro = inteiro + mover
    fracao = fracao.slice(exp)
  } else if (exp < 0) {
    const n = -exp
    const cabeca = inteiro.padStart(n + 1, '0')
    fracao = cabeca.slice(cabeca.length - n) + fracao
    inteiro = cabeca.slice(0, cabeca.length - n)
  }
  /* corta além da escala arredondando meio para longe do zero */
  const extra = fracao.length > CASAS ? fracao[CASAS] : '0'
  const frac = fracao.slice(0, CASAS).padEnd(CASAS, '0')
  let v = BigInt(inteiro) * ESCALA + BigInt(frac)
  if (extra >= '5') v += 1n
  return negativo ? -v : v
}

/** Valor decimal a partir de qualquer forma que o dinheiro chega. Inválido = 0. */
export function decimal(x: unknown): Decimal {
  if (typeof x === 'bigint') return x
  if (typeof x === 'number') {
    if (!Number.isFinite(x)) return 0n
    /* `String(0.1)` é '0.1': o texto mais curto que volta ao mesmo double — é o número
       que a pessoa digitou, não o resíduo binário */
    return deTexto(String(x)) ?? 0n
  }
  if (typeof x === 'string') {
    const exato = deTexto(x)
    if (exato !== null) return exato
    /* mesma tolerância do `parseFloat` que existia antes: '12abc' → 12, '1,5' → 1 */
    const prefixo = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(x)
    return prefixo ? (deTexto(prefixo[0]) ?? 0n) : 0n
  }
  if (x && typeof x === 'object' && typeof (x as { toString?: unknown }).toString === 'function') {
    /* Prisma.Decimal (decimal.js): toString() devolve o texto exato da coluna */
    const s = String(x)
    return s === '[object Object]' ? 0n : (deTexto(s) ?? 0n)
  }
  return 0n
}

export function somar(...xs: unknown[]): Decimal {
  let t = 0n
  for (const x of xs) t += decimal(x)
  return t
}

export function subtrair(a: unknown, b: unknown): Decimal {
  return decimal(a) - decimal(b)
}

/** a × b, mantendo a escala; o resíduo além de 10 casas arredonda meio para longe do zero. */
export function multiplicar(a: unknown, b: unknown): Decimal {
  const p = decimal(a) * decimal(b)
  return dividirInteiro(p, ESCALA)
}

/** valor × (1 + percentual/100) — o reajuste. */
export function aplicarPercentual(valor: unknown, percentual: unknown): Decimal {
  const v = decimal(valor)
  return v + dividirInteiro(v * decimal(percentual), 100n * ESCALA)
}

function dividirInteiro(n: bigint, d: bigint): bigint {
  const q = n / d
  const r = n % d
  const abs = r < 0n ? -r : r
  if (abs * 2n >= d) return n < 0n ? q - 1n : q + 1n
  return q
}

/** Arredonda para `casas` (padrão 2, o centavo): meio para longe do zero, como o
 *  `Math.round` do código anterior fazia nos positivos. */
export function arredondar(x: unknown, casas = 2): Decimal {
  const d = decimal(x)
  const passo = 10n ** BigInt(CASAS - casas)
  return dividirInteiro(d, passo) * passo
}

/** Texto decimal com ponto e `casas` fixas ('1234.56'). É o formato gravado nos JSONs. */
export function textoDecimal(x: unknown, casas = 2): string {
  const d = arredondar(x, casas)
  const negativo = d < 0n
  const abs = negativo ? -d : d
  const inteiro = abs / ESCALA
  const fracao = (abs % ESCALA).toString().padStart(CASAS, '0').slice(0, casas)
  const corpo = casas > 0 ? `${inteiro}.${fracao}` : `${inteiro}`
  return negativo && abs !== 0n ? `-${corpo}` : corpo
}

/** Dinheiro em texto, 2 casas. */
export const textoDinheiro = (x: unknown): string => textoDecimal(x, 2)

/** Número só para EXIBIR (ou para quem ainda fala `number`, como a condição do workflow).
 *  Sai do texto exato: `Number('1234.56')` é o double mais próximo, sem resíduo de soma. */
export function numeroDecimal(x: unknown): number {
  const d = decimal(x)
  const negativo = d < 0n
  const abs = negativo ? -d : d
  const texto = `${abs / ESCALA}.${(abs % ESCALA).toString().padStart(CASAS, '0')}`
  const n = Number(texto)
  return negativo ? -n : n
}

/** Dinheiro arredondado ao centavo, como número para exibir. */
export const centavos = (x: unknown): number => numeroDecimal(arredondar(x, 2))

/** O texto é um valor decimal válido? (para validar entrada da API) */
export const ehTextoDecimal = (s: unknown): boolean => typeof s === 'string' && deTexto(s) !== null
