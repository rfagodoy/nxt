import { Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { RegistroLgpdService, type AutorLgpd, type ClienteRegistro } from './registro-lgpd.service'

/** Chave "ver dados pessoais" do usuário (P-03): o admin concede e retira; cada mudança
 *  fica no registro de LGPD, na mesma transação da gravação. */
@Injectable()
export class LgpdUsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registro: RegistroLgpdService,
  ) {}

  async definirPermissao(organizationId: string, id: string, permitir: boolean, autor: AutorLgpd) {
    const alvo = await this.prisma.user.findFirst({
      where: { id, organizationId },
      select: { id: true, name: true, podeVerDadosPessoais: true },
    })
    if (!alvo) throw new NotFoundException('Usuário não encontrado')
    if (alvo.podeVerDadosPessoais === permitir) return { id, podeVerDadosPessoais: permitir }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { podeVerDadosPessoais: permitir } })
      await this.registro.registrar(
        {
          organizationId,
          tipo: permitir ? 'PERMISSAO_CONCEDIDA' : 'PERMISSAO_RETIRADA',
          autor,
          alvoTipo: 'USUARIO',
          alvoId: id,
          detalhe: { usuario: alvo.name, antes: alvo.podeVerDadosPessoais, depois: permitir },
        },
        tx as unknown as ClienteRegistro,
      )
    })
    return { id, podeVerDadosPessoais: permitir }
  }
}
