/* Vencimentos por mês e concentração por parceiro — os dois gráficos de carteira do
   dashboard (opção C dos mockups, PO 11/10/2026). Funções puras: recebem a carteira já
   DERIVADA (situação, término e valor vigentes) e não tocam no banco. */

const DAY = 86_400_000

export interface ItemCarteira {
  situacao: string
  /** término VIGENTE (YYYY-MM-DD) ou '' quando indeterminado */
  termino: string
  /** início da vigência (YYYY-MM-DD) ou '' — a barra "quanto do prazo já passou" */
  inicio?: string
  valor: number
  /** contraparte EXTERNA (parte que é parceiro), já com cessões aplicadas */
  contraparte: { id: string; nome: string } | null
  /** identificação, para a lista "vencem primeiro" */
  id?: string
  numero?: string
  titulo?: string
}

export interface MesVencimento {
  mes: string
  qtd: number
  valor: number
}

export interface Vencimentos {
  /** do mês atual ao mês de `ate` (`YYYY-MM`): 13 barras, a primeira e a última parciais */
  meses: MesVencimento[]
  /** último dia da janela: hoje + 365 dias (YYYY-MM-DD) */
  ate: string
  /** vigentes que vencem de hoje a hoje+90 dias */
  prox90: { qtd: number; valor: number }
  /** término passou e não foi renovado/encerrado (situação derivada VENCIDO) */
  vencidos: { qtd: number; valor: number }
  /** os próximos a vencer dentro dos 365 dias, por data (lista que leva ao contrato) */
  proximos: Array<{
    id: string
    numero: string
    titulo: string
    inicio: string
    termino: string
    valor: number
    contraparte: string | null
  }>
}

const chaveMes = (iso: string) => iso.slice(0, 7)

/** Dias da janela de vencimentos. Antes eram 12 meses de calendário (do mês atual ao
 *  anterior do ano seguinte), e um contrato que vencia no começo do mês do ano seguinte,
 *  a menos de um ano de hoje, ficava de fora do "Nada vence nos próximos 12 meses". */
export const JANELA_VENCIMENTOS_DIAS = 365

/** Agrupa os VIGENTES pelo mês de término, de hoje a hoje + 365 dias. Indeterminado
 *  não tem vencimento; VENCIDO vai para o próprio balde; os demais (em cadastro, encerrado,
 *  cancelado) não estão "em mãos". */
export function vencimentosPorMes(
  itens: ItemCarteira[],
  hoje: string,
  limiteLista = 8,
): Vencimentos {
  const [a, m] = hoje.split('-').map(Number)
  const ate = new Date(new Date(hoje + 'T00:00:00Z').getTime() + JANELA_VENCIMENTOS_DIAS * DAY)
    .toISOString()
    .slice(0, 10)
  const [aa, ma] = ate.split('-').map(Number)
  const qtdMeses = (aa - a) * 12 + (ma - m) + 1
  const meses: MesVencimento[] = Array.from({ length: qtdMeses }, (_, i) => {
    const d = new Date(Date.UTC(a, m - 1 + i, 1))
    return {
      mes: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`,
      qtd: 0,
      valor: 0,
    }
  })
  const porMes = new Map(meses.map((x) => [x.mes, x]))
  const limite90 = new Date(new Date(hoje + 'T00:00:00Z').getTime() + 90 * DAY)
    .toISOString()
    .slice(0, 10)
  const prox90 = { qtd: 0, valor: 0 }
  const vencidos = { qtd: 0, valor: 0 }
  const proximos: Vencimentos['proximos'] = []
  for (const it of itens) {
    if (it.situacao === 'VENCIDO') {
      vencidos.qtd++
      vencidos.valor += it.valor
      continue
    }
    if (it.situacao !== 'VIGENTE' || !it.termino || it.termino < hoje || it.termino > ate) continue
    const balde = porMes.get(chaveMes(it.termino))
    if (balde) {
      balde.qtd++
      balde.valor += it.valor
      if (it.id)
        proximos.push({
          id: it.id,
          numero: it.numero ?? '',
          titulo: it.titulo ?? '',
          inicio: it.inicio ?? '',
          termino: it.termino,
          valor: it.valor,
          contraparte: it.contraparte?.nome ?? null,
        })
    }
    if (it.termino <= limite90) {
      prox90.qtd++
      prox90.valor += it.valor
    }
  }
  proximos.sort((x, y) =>
    x.termino < y.termino ? -1 : x.termino > y.termino ? 1 : y.valor - x.valor,
  )
  return { meses, ate, prox90, vencidos, proximos: proximos.slice(0, limiteLista) }
}

export interface Concentracao {
  /** valor vigente dos contratos COM parceiro externo (base dos percentuais) */
  total: number
  /** os 5 maiores, do maior para o menor */
  parceiros: Array<{ id: string; nome: string; valor: number; pct: number }>
  outros: { qtd: number; valor: number; pct: number }
  /** % somado dos 3 maiores */
  top3Pct: number
  /** contratos em mãos sem parceiro externo (só unidades/empresas do grupo) — fora da conta */
  semParceiro: number
}

/** Valor vigente por contraparte externa, entre os contratos EM MÃOS (vigentes e vencidos não
 *  renovados — o mesmo critério do "valor ativo" do cartão de Contratos). */
export function concentracaoPorParceiro(itens: ItemCarteira[], topN = 5): Concentracao {
  const soma = new Map<string, { id: string; nome: string; valor: number }>()
  let semParceiro = 0
  for (const it of itens) {
    if (it.situacao !== 'VIGENTE' && it.situacao !== 'VENCIDO') continue
    if (!it.contraparte) {
      semParceiro++
      continue
    }
    const atual = soma.get(it.contraparte.id) ?? {
      id: it.contraparte.id,
      nome: it.contraparte.nome,
      valor: 0,
    }
    atual.valor += it.valor
    soma.set(it.contraparte.id, atual)
  }
  const ordenados = [...soma.values()].sort(
    (x, y) => y.valor - x.valor || x.nome.localeCompare(y.nome, 'pt-BR'),
  )
  const total = ordenados.reduce((s, x) => s + x.valor, 0)
  const pct = (v: number) => (total > 0 ? Math.round((v / total) * 1000) / 10 : 0)
  const topo = ordenados.slice(0, topN)
  const resto = ordenados.slice(topN)
  const valorOutros = resto.reduce((s, x) => s + x.valor, 0)
  return {
    total,
    parceiros: topo.map((x) => ({ ...x, pct: pct(x.valor) })),
    outros: { qtd: resto.length, valor: valorOutros, pct: pct(valorOutros) },
    top3Pct: pct(ordenados.slice(0, 3).reduce((s, x) => s + x.valor, 0)),
    semParceiro,
  }
}
