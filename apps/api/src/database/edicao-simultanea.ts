import { BadRequestException, ConflictException } from '@nestjs/common'

/* Edição simultânea (B-16, padrão adotado em 29/11/2026: contrato e parceiro).
 *
 * A tela envia a VERSÃO do registro que ela leu (o `updatedAt` que veio no GET). A gravação
 * só acontece se o registro ainda estiver nessa versão — conferido no próprio UPDATE
 * (`updateMany … where updatedAt = versão`), então duas gravações simultâneas não passam
 * as duas. Quem perde recebe 409 dizendo quem alterou e quando, e nada é gravado.
 *
 * Sem versão (conectores do workflow, rotina automática, importação), grava como antes:
 * esses caminhos não têm uma "tela aberta há dez minutos" para proteger.
 */

export type EntidadeEditada = 'contrato' | 'parceiro'

export interface UltimaAlteracao {
  user: string
  createdAt: Date
}

const quando = (d: Date) =>
  `${d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} às ${d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })}`

export function fraseDeConflito(entidade: EntidadeEditada, ultima: UltimaAlteracao | null): string {
  const quem = ultima ? ` por ${ultima.user} em ${quando(ultima.createdAt)}` : ''
  return `Este ${entidade} foi alterado${quem}, depois que você o abriu. Recarregue para ver a versão atual — nada do que você fez agora foi gravado.`
}

export function conflitoDeEdicao(
  entidade: EntidadeEditada,
  ultima: UltimaAlteracao | null,
): ConflictException {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    code: 'EDICAO_SIMULTANEA',
    message: fraseDeConflito(entidade, ultima),
  })
}

/** Versão enviada pela tela → Date. Ausente = sem controle (undefined). Inválida = 400. */
export function versaoDoPedido(versao: unknown): Date | undefined {
  if (versao === undefined || versao === null || versao === '') return undefined
  const d = new Date(String(versao))
  if (Number.isNaN(d.getTime()))
    throw new BadRequestException('Versão do registro inválida. Recarregue a tela e tente de novo.')
  return d
}

/** A versão lida pela tela ainda é a gravada? */
export const mesmaVersao = (gravada: Date, lida: Date) => gravada.getTime() === lida.getTime()
