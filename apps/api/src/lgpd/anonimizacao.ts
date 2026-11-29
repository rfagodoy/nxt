import { isContratoEncerrado } from '@nxt/contracts-core'
import { dadosAnonimizados } from './retencao'
import type { AutorLgpd } from './registro-lgpd.service'

/* Peças de banco comuns à retenção (P-02) e ao pedido do titular (P-08). */

type ClienteContratos = {
  contract: {
    findMany(
      args: unknown,
    ): Promise<Array<{ id: string; numero?: string | null; situacao: string; partes: unknown }>>
  }
}

function refsDasPartes(partes: unknown): string[] {
  let lista = partes
  if (typeof lista === 'string') {
    try {
      lista = JSON.parse(lista)
    } catch {
      return []
    }
  }
  return Array.isArray(lista)
    ? lista.map((p) => String((p as { ref_id?: unknown })?.ref_id ?? '')).filter(Boolean)
    : []
}

/** Contratos NÃO encerrados (nem rescindidos/cancelados) em que o parceiro é parte. Enquanto
 *  houver um, o dado ainda serve à execução do contrato e não é anonimizado. */
export async function contratosEmAndamento(
  db: ClienteContratos,
  organizationId: string,
  partnerId: string,
) {
  const candidatos = await db.contract.findMany({
    where: { organizationId, partes: { contains: partnerId } },
    select: { id: true, numero: true, situacao: true, partes: true },
  })
  return candidatos
    .filter((c) => refsDasPartes(c.partes).includes(partnerId) && !isContratoEncerrado(c.situacao))
    .map((c) => ({ id: c.id, numero: c.numero ?? null, situacao: c.situacao }))
}

type ClienteAnonimizacao = {
  partner: { update(args: unknown): Promise<unknown> }
  partnerAuditLog: { create(args: unknown): Promise<unknown> }
}

/**
 * Elimina os dados pessoais do parceiro e deixa o evento ANONIMIZADO na trilha (um
 * INSERT — a trilha imutável da Etapa 4 aceita). As linhas ANTIGAS da trilha ainda têm
 * os valores; eliminá-las é procedimento do DBA (docs/lgpd/retencao.md).
 */
export async function anonimizarParceiro(
  tx: ClienteAnonimizacao,
  p: { id: string; categoria: string },
  autor: AutorLgpd,
  motivo: string,
  agora: Date,
) {
  await tx.partner.update({ where: { id: p.id }, data: dadosAnonimizados(p, agora) })
  await tx.partnerAuditLog.create({
    data: {
      partnerId: p.id,
      user: autor.nome,
      userId: autor.id,
      event: 'ANONIMIZADO',
      motivo,
      changes: [{ field: 'lgpd', label: 'Dados pessoais', before: '—', after: 'Anonimizados' }],
    },
  })
}
