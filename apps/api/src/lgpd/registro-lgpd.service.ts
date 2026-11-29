import { Injectable } from '@nestjs/common'
import { PrismaService } from '../prisma.service'

export type TipoRegistroLgpd =
  | 'PERMISSAO_CONCEDIDA'
  | 'PERMISSAO_RETIRADA'
  | 'TITULAR_EXPORTACAO'
  | 'TITULAR_CORRECAO'
  | 'TITULAR_ELIMINACAO'
  | 'RETENCAO_EXECUCAO'
  | 'RETENCAO_CONFIGURADA'

export type AlvoLgpd = 'USUARIO' | 'PARCEIRO' | 'SISTEMA'

/** Autor de uma operação de LGPD. `id` nulo = rotina automática. */
export interface AutorLgpd {
  id: string | null
  nome: string
}

/** O que `registrar` precisa do cliente — o PrismaService ou o `tx` de uma transação. */
export type ClienteRegistro = {
  registroLgpd: { create(args: { data: Record<string, unknown> }): Promise<unknown> }
}

/**
 * Registro das operações de LGPD (tabela `lgpd_registros`, imutável por trigger).
 *
 * Regra: o `detalhe` NUNCA leva o dado pessoal — só o que permite prestar contas
 * (protocolo, quem pediu, contagens, antes/depois de uma marca). Os testes de cada
 * chamada conferem.
 */
@Injectable()
export class RegistroLgpdService {
  constructor(private readonly prisma: PrismaService) {}

  /** Grava um registro. Aceita o cliente da transação para gravar junto com a operação. */
  async registrar(
    e: {
      organizationId: string
      tipo: TipoRegistroLgpd
      autor: AutorLgpd
      alvoTipo: AlvoLgpd
      alvoId?: string | null
      detalhe?: Record<string, unknown>
    },
    db: ClienteRegistro = this.prisma as unknown as ClienteRegistro,
  ): Promise<void> {
    await db.registroLgpd.create({
      data: {
        organizationId: e.organizationId,
        tipo: e.tipo,
        autorId: e.autor.id,
        autorNome: e.autor.nome,
        alvoTipo: e.alvoTipo,
        alvoId: e.alvoId ?? null,
        detalhe: JSON.stringify(e.detalhe ?? {}),
      },
    })
  }

  /** Últimos registros da organização (mais novo primeiro), com o detalhe já lido. */
  async listar(organizationId: string, limite = 200) {
    const linhas = await this.prisma.registroLgpd.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(1, limite), 1000),
    })
    return linhas.map((l) => {
      let detalhe: unknown = {}
      try {
        detalhe = JSON.parse(l.detalhe)
      } catch {
        detalhe = {}
      }
      return { ...l, detalhe }
    })
  }
}
