import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { RegistroLgpdService, type AutorLgpd, type ClienteRegistro } from './registro-lgpd.service'
import { anonimizarParceiro, contratosEmAndamento } from './anonimizacao'
import type { PedidoTitularDto } from './dto/pedido-titular.dto'

/** Só o que identifica o pedido — nunca o dado do titular. */
function detalheDoPedido(p: PedidoTitularDto): Record<string, string> {
  const d: Record<string, string> = {}
  if (p.protocolo?.trim()) d.protocolo = p.protocolo.trim()
  if (p.canal?.trim()) d.canal = p.canal.trim()
  if (p.observacao?.trim()) d.observacao = p.observacao.trim()
  return d
}

/**
 * Atendimento ao titular (LGPD art. 18, P-08), por parceiro, só pelo admin:
 * - exportar: tudo o que o sistema guarda sobre ele, em JSON;
 * - corrigir: registra o pedido; a correção em si é a edição normal do cadastro (que tem trilha);
 * - eliminar: anonimiza, se não houver contrato em andamento com ele.
 * Cada pedido fica no registro de LGPD.
 */
@Injectable()
export class TitularService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registro: RegistroLgpdService,
  ) {}

  private async parceiro(organizationId: string, id: string) {
    const p = await this.prisma.partner.findFirst({ where: { id, organizationId } })
    if (!p) throw new NotFoundException('Parceiro não encontrado')
    return p
  }

  async exportar(organizationId: string, id: string, pedido: PedidoTitularDto, autor: AutorLgpd) {
    const parceiro = await this.parceiro(organizationId, id)
    const [valores, historico, contratos] = await Promise.all([
      this.prisma.screenFieldValue.findMany({
        where: { organizationId, subjectType: 'PARTNER', subjectId: id },
        select: { fieldId: true, fieldLabelSnapshot: true, value: true },
      }),
      this.prisma.partnerAuditLog.findMany({
        where: { partnerId: id },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.contract.findMany({
        where: { organizationId, partes: { contains: id } },
        select: { id: true, numero: true, titulo: true, situacao: true, partes: true },
      }),
    ])
    const ehParte = (partes: unknown) => {
      let l = partes
      if (typeof l === 'string') {
        try {
          l = JSON.parse(l)
        } catch {
          return false
        }
      }
      return Array.isArray(l) && l.some((x) => (x as { ref_id?: string })?.ref_id === id)
    }
    await this.registro.registrar({
      organizationId,
      tipo: 'TITULAR_EXPORTACAO',
      autor,
      alvoTipo: 'PARCEIRO',
      alvoId: id,
      detalhe: detalheDoPedido(pedido),
    })
    return {
      geradoEm: new Date().toISOString(),
      aviso:
        'Dados pessoais do titular guardados no Nxt. Trate este arquivo com o mesmo cuidado do cadastro.',
      parceiro,
      camposPersonalizados: valores.map((v) => ({ campo: v.fieldLabelSnapshot, valor: v.value })),
      historico,
      contratos: contratos
        .filter((c) => ehParte(c.partes))
        .map((c) => ({ numero: c.numero, titulo: c.titulo, situacao: c.situacao })),
    }
  }

  async registrarCorrecao(
    organizationId: string,
    id: string,
    pedido: PedidoTitularDto,
    autor: AutorLgpd,
  ) {
    await this.parceiro(organizationId, id)
    await this.registro.registrar({
      organizationId,
      tipo: 'TITULAR_CORRECAO',
      autor,
      alvoTipo: 'PARCEIRO',
      alvoId: id,
      detalhe: detalheDoPedido(pedido),
    })
    return { ok: true }
  }

  async anonimizar(organizationId: string, id: string, pedido: PedidoTitularDto, autor: AutorLgpd) {
    const p = await this.parceiro(organizationId, id)
    if (p.anonimizadoEm)
      throw new BadRequestException('Os dados deste parceiro já foram eliminados.')
    const abertos = await contratosEmAndamento(this.prisma as never, organizationId, id)
    if (abertos.length) {
      const lista = abertos.map((c) => c.numero || c.id).join(', ')
      throw new BadRequestException(
        `Não é possível eliminar os dados: o parceiro é parte de contrato em andamento (${lista}). Encerre o contrato antes.`,
      )
    }
    const agora = new Date()
    await this.prisma.$transaction(async (tx) => {
      await anonimizarParceiro(tx as never, p, autor, 'Pedido do titular', agora)
      await this.registro.registrar(
        {
          organizationId,
          tipo: 'TITULAR_ELIMINACAO',
          autor,
          alvoTipo: 'PARCEIRO',
          alvoId: id,
          detalhe: detalheDoPedido(pedido),
        },
        tx as unknown as ClienteRegistro,
      )
    })
    return { ok: true, anonimizadoEm: agora.toISOString() }
  }
}
