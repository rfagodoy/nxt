/**
 * Quem define os Responsáveis de cada tipo de cadastro.
 *
 * Os Responsáveis decidem para quem vão as tarefas do workflow, então trocá-los é
 * dar trabalho (e acesso) a alguém. Usuário comum só mexe nos Responsáveis de UM
 * contrato ou de UM parceiro, dentro do cadastro que ele já está editando (rotina
 * operacional, PR #13). Os globais (sem cadastro), os de empresa e os de unidade
 * valem para muita coisa de uma vez e ficam com os administradores — a estrutura
 * da organização já é só de admin.
 */
const TIPOS_DO_DIA_A_DIA = new Set(['CONTRATO', 'PARCEIRO'])

export function exigeAdmin(entityType: string, entityId?: string): boolean {
  return !(TIPOS_DO_DIA_A_DIA.has(entityType) && !!entityId)
}
