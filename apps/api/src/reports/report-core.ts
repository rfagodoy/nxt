/* Núcleo do relatório de contratos: filtros, derivação e totais. Puro e testável.
 *
 * A razão de existir deste módulo é uma só: a situação "Vencido" NÃO EXISTE no banco.
 * Ela é derivada (contrato VIGENTE cujo término já passou, considerando aditivos e
 * renovações). Um relatório que filtrasse `situacao = 'VENCIDO'` no SQL devolveria
 * ZERO linhas para sempre — e o usuário concluiria que não há contratos vencidos, que é
 * a pior resposta errada possível para quem gerencia contratos.
 *
 * Por isso o filtro de situação é aplicado DEPOIS da derivação, em memória. O custo é
 * conhecido e aceito: ver a nota sobre volume em reports.service.
 */

import {
  effectiveSituacao,
  terminoVigente,
  valorVigente,
  centavos,
  somar,
  type CoreContract,
  type Decimal,
} from '@nxt/contracts-core'

export interface FiltroRelatorio {
  /** Recorte por vigência, não por data de cadastro: a pergunta de quem gere contrato
   *  é "o que está valendo neste período", não "o que foi digitado". */
  de?: string
  ate?: string
  situacoes?: string[]
  naturezas?: string[]
  tipos?: string[]
  parceiroIds?: string[]
  /** Busca livre em número e título. */
  busca?: string
}

export interface LinhaRelatorio {
  id: string
  numero: string
  titulo: string
  tipo: string
  natureza: string
  situacao: string
  inicioVigencia: string | null
  terminoVigencia: string | null
  prazoIndeterminado: boolean
  valor: number
  moeda: string
  /** Todos os nomes das partes, sem repetição (busca e exportação). */
  parceiros: string
  /** Quem presta: as partes de papel "Contratada". */
  contratada: string
  /** Quem contrata, com a unidade contratante ao lado ("RECORD TV · TI - Sistemas"). */
  contratante: string
  diasParaTerminar: number | null
}

export interface TotaisRelatorio {
  contratos: number
  valorTotal: number
  porSituacao: Array<{ situacao: string; contratos: number; valor: number }>
  porNatureza: Array<{ natureza: string; contratos: number; valor: number }>
}

type ContratoBruto = CoreContract & {
  id: string
  numero: string
  titulo: string
  tipo: string | null
  natureza: string | null
  situacao: string
  inicioVigencia: string | null
  terminoVigencia: string | null
  prazoIndeterminado: boolean
  moeda: string
  partes?: unknown
}

const diasEntre = (de: string, ate: string): number =>
  Math.round(
    (new Date(ate + 'T00:00:00').getTime() - new Date(de + 'T00:00:00').getTime()) / 86_400_000,
  )

type Parte = { nome?: string; papel?: string }

const partesDe = (partes: unknown): Parte[] =>
  Array.isArray(partes) ? partes.filter((p): p is Parte => !!p && typeof p === 'object') : []

/** Junta nomes sem repetir: o mesmo contrato costuma ter a mesma unidade como
 *  contratante, negociadora e gestora, e o relatório mostrava "TI - Sistemas" três vezes. */
const semRepetir = (nomes: string[]): string[] => [
  ...new Set(nomes.map((n) => n.trim()).filter(Boolean)),
]

function nomesDasPartes(partes: unknown): string {
  return semRepetir(partesDe(partes).map((p) => String(p.nome ?? ''))).join(', ')
}

/** Separa as partes pelo papel (já resolvido para o rótulo). "Contratada" e
 *  "Contratante" são os papéis de empresa/parceiro; "Unidade contratante" entra ao lado
 *  da contratante, que é como a pessoa reconhece o contrato. */
export function partesPorPapel(partes: unknown): { contratada: string; contratante: string } {
  const lista = partesDe(partes)
  const doPapel = (re: RegExp) =>
    semRepetir(lista.filter((p) => re.test(String(p.papel ?? ''))).map((p) => String(p.nome ?? '')))
  const contratada = doPapel(/^\s*contratad[ao]\s*$/i)
  const contratante = doPapel(/^\s*contratante\s*$/i)
  const unidade = doPapel(/^\s*unidade\s+contratante\s*$/i).filter((u) => !contratante.includes(u))
  return {
    contratada: contratada.join(', '),
    contratante: [contratante.join(', '), unidade.join(', ')].filter(Boolean).join(' · '),
  }
}

/** Converte o registro cru na linha do relatório, com tudo já derivado. */
export function derivarLinha(c: ContratoBruto, hoje: string): LinhaRelatorio {
  const termino = c.prazoIndeterminado ? null : (terminoVigente(c) ?? c.terminoVigencia ?? null)
  return {
    id: c.id,
    numero: c.numero,
    titulo: c.titulo,
    tipo: c.tipo ?? '',
    natureza: c.natureza ?? '',
    situacao: effectiveSituacao(c.situacao, c.prazoIndeterminado ? '' : termino, hoje),
    inicioVigencia: c.inicioVigencia ?? null,
    terminoVigencia: termino,
    prazoIndeterminado: !!c.prazoIndeterminado,
    valor: valorVigente(c),
    moeda: c.moeda ?? 'BRL',
    parceiros: nomesDasPartes(c.partes),
    ...partesPorPapel(c.partes),
    diasParaTerminar: termino ? diasEntre(hoje, termino) : null,
  }
}

/** Aplica o recorte por período à VIGÊNCIA: entra o contrato que esteve em vigor em
 *  algum momento do intervalo. Contrato de prazo indeterminado entra sempre que já
 *  começou — ele não termina, então nunca "sai" do período. */
export function dentroDoPeriodo(l: LinhaRelatorio, de?: string, ate?: string): boolean {
  if (!de && !ate) return true
  const inicio = l.inicioVigencia
  const fim = l.prazoIndeterminado ? null : l.terminoVigencia

  if (ate && inicio && inicio > ate) return false // começou depois da janela
  if (de && fim && fim < de) return false // terminou antes da janela
  return true
}

export function filtrar(
  linhas: LinhaRelatorio[],
  f: FiltroRelatorio,
  parceiroPorId?: Map<string, string[]>,
): LinhaRelatorio[] {
  const busca = (f.busca ?? '').trim().toLowerCase()
  const sit = new Set(f.situacoes ?? [])
  const nat = new Set(f.naturezas ?? [])
  const tip = new Set(f.tipos ?? [])
  const par = new Set(f.parceiroIds ?? [])

  return linhas.filter((l) => {
    if (!dentroDoPeriodo(l, f.de, f.ate)) return false
    if (sit.size > 0 && !sit.has(l.situacao)) return false
    if (nat.size > 0 && !nat.has(l.natureza)) return false
    if (tip.size > 0 && !tip.has(l.tipo)) return false
    if (par.size > 0) {
      const ids = parceiroPorId?.get(l.id) ?? []
      if (!ids.some((id) => par.has(id))) return false
    }
    if (busca && !`${l.numero} ${l.titulo} ${l.parceiros}`.toLowerCase().includes(busca))
      return false
    return true
  })
}

export function totalizar(linhas: LinhaRelatorio[]): TotaisRelatorio {
  /* somas em decimal exato (B-04): somar Float de muitos contratos errava centavos */
  const porSituacao = new Map<string, { contratos: number; valor: Decimal }>()
  const porNatureza = new Map<string, { contratos: number; valor: Decimal }>()
  let valorTotal: Decimal = 0n

  for (const l of linhas) {
    valorTotal += somar(l.valor)
    const s = porSituacao.get(l.situacao) ?? { contratos: 0, valor: 0n }
    s.contratos++
    s.valor += somar(l.valor)
    porSituacao.set(l.situacao, s)

    const chaveNat = l.natureza || '(não informada)'
    const n = porNatureza.get(chaveNat) ?? { contratos: 0, valor: 0n }
    n.contratos++
    n.valor += somar(l.valor)
    porNatureza.set(chaveNat, n)
  }

  const arred = (v: Decimal) => centavos(v)
  return {
    contratos: linhas.length,
    valorTotal: arred(valorTotal),
    porSituacao: [...porSituacao.entries()]
      .map(([situacao, v]) => ({ situacao, contratos: v.contratos, valor: arred(v.valor) }))
      .sort((a, b) => b.valor - a.valor),
    porNatureza: [...porNatureza.entries()]
      .map(([natureza, v]) => ({ natureza, contratos: v.contratos, valor: arred(v.valor) }))
      .sort((a, b) => b.valor - a.valor),
  }
}

export type CampoOrdenacao =
  | 'numero'
  | 'titulo'
  | 'situacao'
  | 'terminoVigencia'
  | 'valor'
  | 'parceiros'
  | 'contratada'
  | 'contratante'

export function ordenar(
  linhas: LinhaRelatorio[],
  campo: CampoOrdenacao = 'numero',
  desc = false,
): LinhaRelatorio[] {
  const sinal = desc ? -1 : 1
  return [...linhas].sort((a, b) => {
    const va = a[campo],
      vb = b[campo]
    /* Nulo sempre por último, independentemente da direção: contrato sem término é
       "não se aplica", e jogá-lo para o topo ao inverter a ordem esconderia os
       contratos com data — que são o que a pessoa está procurando. */
    if (va === null) return 1
    if (vb === null) return -1
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * sinal
    return String(va).localeCompare(String(vb), 'pt-BR') * sinal
  })
}
