/* Ordenação da lista de parceiros (aderência E-01, 29/11/2026).
 *
 * Toda ordenação termina em `id`: sem desempate, duas linhas com o mesmo valor na coluna
 * ordenada podem trocar de lugar entre uma página e outra — a pessoa vê a mesma linha
 * duas vezes e outra nunca. O SQL Server não garante ordem nenhuma além do ORDER BY. */

export type Direcao = 'asc' | 'desc'

/** ORDER BY do Prisma para a coluna pedida (mapa coluna da tela → campo do model). */
export function ordemDaLista(
  sort: { col: string; dir: Direcao } | undefined,
  campos: Record<string, string>,
): Array<Record<string, Direcao>> {
  const campo = sort ? campos[sort.col] : undefined
  const principal = campo ? { [campo]: sort!.dir } : { createdAt: 'desc' as const }
  return [principal, { id: 'asc' }]
}

/** Comparador da ordenação em memória (campo personalizado): vazios sempre por último,
 *  texto em pt-BR com número dentro do texto, e desempate por id. */
export function compararValoresDaLista(
  va: string,
  vb: string,
  idA: string,
  idB: string,
  dir: Direcao,
): number {
  const desempate = idA < idB ? -1 : idA > idB ? 1 : 0
  if (va === vb) return desempate
  if (!va) return 1
  if (!vb) return -1
  const c =
    (dir === 'asc' ? 1 : -1) * va.localeCompare(vb, 'pt-BR', { numeric: true, sensitivity: 'base' })
  return c || desempate
}
