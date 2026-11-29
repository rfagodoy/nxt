import { ValidateBy, type ValidationOptions } from 'class-validator'
import { ehTextoDecimal, textoDinheiro } from '@nxt/contracts-core'

/* Dinheiro do contrato na hora de GRAVAR (B-04, decisão do PO de 29/11/2026).
 *
 * As colunas `valorTotal`/`valorParcela` são DECIMAL(18,2); os valores dentro dos JSONs
 * (lançamentos, aditivos, renovações, reajustes realizados) são gravados como TEXTO
 * decimal ('1234.56'), nunca como número de ponto flutuante. Esta função é a única porta:
 * toda gravação de contrato (tela, importação, conector do workflow, rotina automática)
 * passa por ela, então nenhum caminho grava Float por esquecimento.
 *
 * A leitura é tolerante (o core lê número antigo, texto novo e Decimal do Prisma); aqui
 * só se normaliza o que vai para o banco. Campo ausente continua ausente — um PATCH
 * parcial não pode virar "zerar o valor".
 */

type Obj = Record<string, unknown>

const CAMPOS_DA_LINHA = ['valorTotal', 'valorParcela'] as const
const DINHEIRO_NOS_JSONS: Record<string, readonly string[]> = {
  pagamentos: ['valorPrevisto', 'valorPago', 'valor'],
  recebimentos: ['valorPrevisto', 'valorPago', 'valor'],
  aditivos: ['novoValor', 'novaParcela'],
  renovacoes: ['valorPeriodo'],
  reajustesRealizados: ['valorAnterior', 'valorNovo', 'parcelaAnterior', 'parcelaNova'],
}

const presente = (x: unknown) => x !== undefined && x !== null && x !== ''

export function dinheiroParaGravar<T extends Obj>(dados: T): T {
  const out: Obj = { ...dados }
  for (const campo of CAMPOS_DA_LINHA) {
    if (!(campo in out)) continue
    const v = out[campo]
    /* parcela pode ser nula de verdade; o total não (coluna NOT NULL, default 0) */
    out[campo] = presente(v) ? textoDinheiro(v) : campo === 'valorTotal' ? '0.00' : null
  }
  for (const [lista, campos] of Object.entries(DINHEIRO_NOS_JSONS)) {
    const arr = out[lista]
    if (!Array.isArray(arr)) continue
    out[lista] = arr.map((item) => {
      if (!item || typeof item !== 'object') return item
      const novo: Obj = { ...(item as Obj) }
      for (const c of campos) if (c in novo && presente(novo[c])) novo[c] = textoDinheiro(novo[c])
      return novo
    })
  }
  return out as T
}

/** Validação do DTO: aceita número (clientes antigos) ou texto decimal com ponto ('1234.56'). */
export function EhDinheiro(opcoes?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'ehDinheiro',
      validator: {
        validate: (v: unknown) =>
          (typeof v === 'number' && Number.isFinite(v)) || ehTextoDecimal(v),
        defaultMessage: () =>
          'Valor em dinheiro inválido: use números com ponto decimal, como 1234.56.',
      },
    },
    opcoes,
  )
}
