import { Injectable } from '@nestjs/common'
import { PrismaService } from '../prisma.service'

/**
 * Quem pode ver os dados pessoais de parceiros (P-03). O modelo de papéis continua
 * admin/user (decisão do PO, 29/11/2026), então a permissão é uma marca no usuário:
 * o admin vê sempre; o usuário comum só com `podeVerDadosPessoais`.
 *
 * Lê do BANCO a cada pedido, não do token: retirar a permissão vale na próxima
 * requisição, sem esperar o token vencer. Usuário inativo ou de outra organização não vê.
 */
@Injectable()
export class PermissaoDadosPessoaisService {
  constructor(private readonly prisma: PrismaService) {}

  async podeVer(actor: { sub: string }, organizationId: string): Promise<boolean> {
    const u = await this.prisma.user.findFirst({
      where: { id: actor.sub, organizationId, status: 'ATIVO' },
      select: { role: true, podeVerDadosPessoais: true },
    })
    if (!u) return false
    return u.role === 'admin' || u.podeVerDadosPessoais
  }
}
