import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { RegistroLgpdService, type AutorLgpd, type ClienteRegistro } from './registro-lgpd.service'
import { planoDeRetencao, validarPrazos, SEM_PRAZOS, type PrazosRetencao } from './retencao'
import { anonimizarParceiro, contratosEmAndamento } from './anonimizacao'
import { isContratoEncerrado } from '@nxt/contracts-core'

/** Teto por rodada: a rotina não pode virar uma transação gigante; o resto vai amanhã. */
const LOTE_PARCEIROS = 500

export interface ResumoRetencao {
  configurado: boolean
  parceirosAnonimizados: number
  parceirosMantidosPorContrato: number
  /** linhas de trilha (parceiro, contrato, processo) além do prazo — eliminação pelo DBA */
  trilhaParaODba: number | null
  /** contratos encerrados além do prazo dos anexos — eliminação pelo DBA */
  contratosComAnexosParaODba: number | null
  mensagem: string
}

/**
 * Rotina de retenção (P-02). Faz pela aplicação só o que a aplicação pode fazer sem
 * contornar a trilha imutável: anonimizar o parceiro (UPDATE no cadastro + INSERT na
 * trilha). Trilha e anexos ela CONTA e registra; quem elimina é o DBA, pelo
 * procedimento de docs/lgpd/retencao.md.
 */
@Injectable()
export class RetencaoService {
  private readonly logger = new Logger('RetencaoLgpd')
  constructor(
    private readonly prisma: PrismaService,
    private readonly registro: RegistroLgpdService,
  ) {}

  async obter(organizationId: string): Promise<PrazosRetencao> {
    const r = await this.prisma.retencaoLgpd.findUnique({ where: { organizationId } })
    if (!r) return { ...SEM_PRAZOS }
    return {
      parceiroInativoDias: r.parceiroInativoDias,
      trilhaDias: r.trilhaDias,
      anexosDias: r.anexosDias,
    }
  }

  async salvar(
    organizationId: string,
    prazos: PrazosRetencao,
    autor: AutorLgpd,
  ): Promise<PrazosRetencao> {
    const novos: PrazosRetencao = {
      parceiroInativoDias: prazos.parceiroInativoDias ?? null,
      trilhaDias: prazos.trilhaDias ?? null,
      anexosDias: prazos.anexosDias ?? null,
    }
    const erro = validarPrazos(novos)
    if (erro) throw new BadRequestException(erro)
    const antes = await this.obter(organizationId)
    await this.prisma.retencaoLgpd.upsert({
      where: { organizationId },
      create: { organizationId, ...novos, atualizadoPor: autor.nome },
      update: { ...novos, atualizadoPor: autor.nome },
    })
    await this.registro.registrar({
      organizationId,
      tipo: 'RETENCAO_CONFIGURADA',
      autor,
      alvoTipo: 'SISTEMA',
      detalhe: { antes, depois: novos },
    })
    return novos
  }

  async executar(
    organizationId: string,
    autor: AutorLgpd,
    agora = new Date(),
  ): Promise<ResumoRetencao> {
    const plano = planoDeRetencao(await this.obter(organizationId), agora)
    const resumo: ResumoRetencao = {
      configurado: plano.configurado,
      parceirosAnonimizados: 0,
      parceirosMantidosPorContrato: 0,
      trilhaParaODba: null,
      contratosComAnexosParaODba: null,
      mensagem: '',
    }

    if (!plano.configurado) {
      resumo.mensagem = 'Nenhum prazo de retenção configurado: nada foi feito.'
      await this.registro.registrar({
        organizationId,
        tipo: 'RETENCAO_EXECUCAO',
        autor,
        alvoTipo: 'SISTEMA',
        detalhe: { ...resumo },
      })
      return resumo
    }

    if (plano.parceiros) {
      const candidatos = await this.prisma.partner.findMany({
        where: {
          organizationId,
          anonimizadoEm: null,
          updatedAt: { lt: plano.parceiros },
          // inativo, ou arquivado (exclusão lógica da Etapa 4, marcada em `arquivadoEm`), sem
          // alteração no prazo
          OR: [{ status: 'INATIVO' }, { arquivadoEm: { not: null } }],
        },
        select: { id: true, categoria: true },
        orderBy: { updatedAt: 'asc' },
        take: LOTE_PARCEIROS,
      })
      for (const p of candidatos) {
        if ((await contratosEmAndamento(this.prisma as never, organizationId, p.id)).length) {
          resumo.parceirosMantidosPorContrato++
          continue
        }
        await this.prisma.$transaction(async (tx) => {
          await anonimizarParceiro(
            tx as never,
            p,
            autor,
            'Retenção: prazo de parceiro inativo vencido',
            agora,
          )
        })
        resumo.parceirosAnonimizados++
      }
    }

    if (plano.trilha) {
      const antes = { lt: plano.trilha }
      /* As trilhas não têm FK para o registro (L-06: sobrevivem a ele), então a organização
         vem do cadastro que cada linha descreve. Só conta: apagar é do DBA (retencao.md). */
      const limite = antes.lt
      const contar = (sql: Promise<Array<{ n: number | bigint }>>) =>
        sql.then((r) => Number(r[0]?.n ?? 0))
      const [parc, contr, proc] = await Promise.all([
        contar(
          this.prisma
            .$queryRaw`SELECT COUNT(*) AS n FROM partner_audit_logs a JOIN partners p ON p.id = a.partnerId WHERE p.organizationId = ${organizationId} AND a.createdAt < ${limite}`,
        ),
        contar(
          this.prisma
            .$queryRaw`SELECT COUNT(*) AS n FROM contract_audit_logs a JOIN contracts c ON c.id = a.contractId WHERE c.organizationId = ${organizationId} AND a.createdAt < ${limite}`,
        ),
        contar(
          this.prisma
            .$queryRaw`SELECT COUNT(*) AS n FROM process_audit_logs a JOIN process_definitions d ON d.id = a.processId WHERE d.organizationId = ${organizationId} AND a.createdAt < ${limite}`,
        ),
      ])
      resumo.trilhaParaODba = parc + contr + proc
    }

    if (plano.anexos) {
      const contratos = await this.prisma.contract.findMany({
        where: { organizationId, updatedAt: { lt: plano.anexos } },
        select: { situacao: true },
      })
      resumo.contratosComAnexosParaODba = contratos.filter((c) =>
        isContratoEncerrado(c.situacao),
      ).length
    }

    resumo.mensagem =
      [
        `${resumo.parceirosAnonimizados} parceiro(s) anonimizado(s)`,
        resumo.parceirosMantidosPorContrato
          ? `${resumo.parceirosMantidosPorContrato} mantido(s) por contrato em andamento`
          : '',
        resumo.trilhaParaODba !== null
          ? `${resumo.trilhaParaODba} linha(s) de trilha aguardam o procedimento do DBA`
          : '',
        resumo.contratosComAnexosParaODba !== null
          ? `${resumo.contratosComAnexosParaODba} contrato(s) com anexos aguardam o procedimento do DBA`
          : '',
      ]
        .filter(Boolean)
        .join('; ') + '.'
    await this.registro.registrar(
      {
        organizationId,
        tipo: 'RETENCAO_EXECUCAO',
        autor,
        alvoTipo: 'SISTEMA',
        detalhe: { ...resumo },
      },
      this.prisma as unknown as ClienteRegistro,
    )
    return resumo
  }

  /** Rodada diária: todas as organizações, com o autor "rotina". */
  async executarTodas(): Promise<void> {
    const orgs = await this.prisma.organization.findMany({ select: { id: true } })
    for (const o of orgs) {
      try {
        const r = await this.executar(o.id, { id: null, nome: 'Rotina de retenção' })
        this.logger.log(`organização ${o.id}: ${r.mensagem}`)
      } catch (e) {
        this.logger.error(`retenção da organização ${o.id} falhou: ${String(e)}`)
      }
    }
  }
}
