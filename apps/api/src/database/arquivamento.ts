import { ConflictException } from '@nestjs/common'

/* Exclusão lógica: "Excluir" virou "Arquivar" (L-04/L-06, decisão do PO de 29/11/2026).
 *
 * Contrato, parceiro e workflow não são mais apagados pela aplicação. Arquivar marca
 * quando e por quem (`arquivadoEm`, `arquivadoPor`, `arquivadoPorId`); as listas escondem
 * o arquivado por padrão ("Mostrar arquivados" traz de volta) e só o administrador
 * restaura. A trilha registra os dois eventos, com antes e depois, na mesma transação.
 *
 * Por que não apagar: o contrato apagado levava junto a trilha (cascade) e os anexos — e
 * com eles a resposta a "quem fez o quê" que a auditoria e o jurídico perguntam depois.
 * Arquivar tira do caminho sem perder a história; restaurar desfaz um engano.
 */

export type Entidade = 'contrato' | 'parceiro' | 'workflow'

const NOME: Record<Entidade, { o: string; artigo: string }> = {
  contrato: { o: 'contrato', artigo: 'Este' },
  parceiro: { o: 'parceiro', artigo: 'Este' },
  workflow: { o: 'workflow', artigo: 'Este' },
}

export interface Arquivavel {
  arquivadoEm: Date | null
  arquivadoPor?: string | null
}

export interface Autor {
  nome: string
  id?: string | null
}

const quando = (d: Date) =>
  `${d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} às ${d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })}`

/** null = pode arquivar; texto = por que não. */
export function motivoParaNaoArquivar(e: Entidade, r: Arquivavel): string | null {
  if (!r.arquivadoEm) return null
  return `${NOME[e].artigo} ${NOME[e].o} já foi arquivado${r.arquivadoPor ? ` por ${r.arquivadoPor}` : ''} em ${quando(r.arquivadoEm)}.`
}

/** null = pode restaurar; texto = por que não. */
export function motivoParaNaoRestaurar(e: Entidade, r: Arquivavel): string | null {
  return r.arquivadoEm ? null : `${NOME[e].artigo} ${NOME[e].o} não está arquivado.`
}

/** Alteração em registro arquivado é recusada: restaura-se antes, de propósito. */
export function conferirNaoArquivado(e: Entidade, r: Arquivavel): void {
  if (r.arquivadoEm)
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'ARQUIVADO',
      message: `${NOME[e].artigo} ${NOME[e].o} está arquivado. Peça a um administrador para restaurá-lo antes de alterar.`,
    })
}

/** Lança 409 com o motivo, se houver. */
export function exigir(motivo: string | null): void {
  if (motivo)
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'ARQUIVAMENTO',
      message: motivo,
    })
}

/** Dados de gravação do arquivamento. */
export const dadosDeArquivar = (autor: Autor, agora = new Date()) => ({
  arquivadoEm: agora,
  arquivadoPor: autor.nome,
  arquivadoPorId: autor.id ?? null,
})

/** Dados de gravação da restauração. */
export const dadosDeRestaurar = () => ({
  arquivadoEm: null,
  arquivadoPor: null,
  arquivadoPorId: null,
})

export interface Mudanca {
  field: string
  label: string
  before: string
  after: string
}

/** Antes/depois do arquivamento para a trilha. */
export function mudancasDoArquivamento(
  evento: 'ARQUIVADO' | 'RESTAURADO',
  antes: Arquivavel,
  depoisEm: Date | null,
  autor: Autor,
): Mudanca[] {
  const situacao = (em: Date | null, por?: string | null) =>
    em ? `Arquivado em ${quando(em)}${por ? ` por ${por}` : ''}` : 'Em uso'
  return [
    {
      field: 'arquivamento',
      label: 'Arquivamento',
      before: situacao(antes.arquivadoEm, antes.arquivadoPor),
      after: evento === 'ARQUIVADO' ? situacao(depoisEm, autor.nome) : 'Em uso',
    },
  ]
}

/** Filtro das listas: arquivado fica de fora, a menos que peçam para mostrar. */
export function filtroDeArquivados(
  mostrar?: boolean | string | null,
): { arquivadoEm: null } | Record<string, never> {
  return mostrar === true || mostrar === 'true' || mostrar === '1' ? {} : { arquivadoEm: null }
}

/** Status para o qual o workflow volta ao ser restaurado. Um workflow ATIVO volta
 *  INATIVO: restaurar não pode, sozinho, recolocar um fluxo em "Novo processo". */
export function statusAoRestaurarWorkflow(statusAntes: string | null | undefined): string {
  if (!statusAntes || statusAntes === 'ARCHIVED') return 'INACTIVE'
  return statusAntes === 'ACTIVE' ? 'INACTIVE' : statusAntes
}
