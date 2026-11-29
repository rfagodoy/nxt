/* Consulta da lista de instâncias (monitoramento do admin e tela de Processos).
 * Aderência E-01 (29/11/2026): antes a lista não tinha `take` e crescia sem limite com o
 * histórico; agora traz as mais recentes até o teto, com desempate por id para a ordem
 * não variar entre duas leituras. O painel (dashboard) conta todas e pede `limite: null`. */

export const LIMITE_DA_LISTA_DE_INSTANCIAS = 1000

export interface OpcoesDaListagem {
  status?: string
  /** a aba de acompanhamento relê só a SUA linha (mesmo formato da lista) */
  id?: string
  /** quantas trazer; `null` = todas (só para contagens internas) */
  limite?: number | null
}

export function consultaDaListagem(organizationId: string, opts: OpcoesDaListagem) {
  const where: Record<string, unknown> = { processDefinition: { organizationId } }
  if (opts.status) where.status = opts.status
  if (opts.id) where.id = opts.id
  const limite = opts.limite === undefined ? LIMITE_DA_LISTA_DE_INSTANCIAS : opts.limite
  return {
    where,
    orderBy: [{ updatedAt: 'desc' as const }, { id: 'desc' as const }],
    ...(limite === null
      ? {}
      : { take: Math.min(Math.max(1, Math.trunc(limite)), LIMITE_DA_LISTA_DE_INSTANCIAS) }),
  }
}
