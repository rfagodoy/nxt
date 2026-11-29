import { Prisma } from '@nxt/database'
import type { PrismaService } from '../../prisma.service'
import { decryptSecret } from '../../notifications/secret-box'
import { conferirCodigo, normalizarCodigo } from './totp'
import { pareceCodigoDeRecuperacao, qualCodigoConfere } from './codigos-de-recuperacao'

/* Conferência do código do segundo fator contra o banco (S-08), usada pelo login em dois
 * passos e pela desativação. CONSOME o que confere: o passo TOTP aceito é gravado e o
 * código de recuperação é marcado como usado — nos dois casos por gravação condicional
 * (`updateMany` com a condição no `where`), para que duas requisições simultâneas com o
 * mesmo código não passem as duas. */

type Banco = PrismaService | Prisma.TransactionClient

export interface DonoDoSegundoFator {
  id: string
  segundoFatorSegredo: string | null
  segundoFatorUltimoPasso: number | null
}

export type CodigoAceito = { tipo: 'totp' } | { tipo: 'recuperacao'; restantes: number }

export async function consumirCodigo(
  banco: Banco,
  dono: DonoDoSegundoFator,
  codigo: string,
  agora: Date,
): Promise<CodigoAceito | null> {
  if (pareceCodigoDeRecuperacao(codigo)) {
    const guardados = await banco.codigoDeRecuperacao.findMany({
      where: { userId: dono.id, usadoEm: null },
      select: { id: true, codigoHash: true },
    })
    const id = await qualCodigoConfere(codigo, guardados)
    if (!id) return null
    const { count } = await banco.codigoDeRecuperacao.updateMany({
      where: { id, usadoEm: null },
      data: { usadoEm: agora },
    })
    return count === 1 ? { tipo: 'recuperacao', restantes: guardados.length - 1 } : null
  }

  // Segredo indecifrável (chave do secret-box trocada sem rodar a rotação) recusa: o
  // administrador redefine o segundo fator da pessoa, que cadastra de novo.
  const segredo = decryptSecret(dono.segundoFatorSegredo)
  if (!segredo) return null
  const passo = conferirCodigo(
    segredo,
    normalizarCodigo(codigo),
    agora,
    dono.segundoFatorUltimoPasso,
  )
  if (passo === null) return null
  const { count } = await banco.user.updateMany({
    where: {
      id: dono.id,
      OR: [{ segundoFatorUltimoPasso: null }, { segundoFatorUltimoPasso: { lt: passo } }],
    },
    data: { segundoFatorUltimoPasso: passo },
  })
  return count === 1 ? { tipo: 'totp' } : null
}
