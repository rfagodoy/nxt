import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { Prisma } from '@nxt/database'
import { PrismaService } from '../prisma.service'
import { hashPassword } from '../auth/password'
import { assertStrongPassword } from '../auth/password-policy'
import { normalizeEmail } from '../auth/auth.service'
import { cacheDeSessao } from '../auth/cache-de-sessao'
import { SEM_SEGUNDO_FATOR } from '../auth/segundo-fator/segundo-fator.service'
import { CreateUserDto } from './dto/create-user.dto'
import { UpdateUserDto } from './dto/update-user.dto'
import { consultaDeSelecionaveis, type ParametrosSelecionaveis } from './usuarios-selecionaveis'
import {
  derrubaSessoes,
  eventoDaMudanca,
  mudancasDoUsuario,
  type EventoDoUsuario,
  type MudancaDoUsuario,
} from './trilha-de-usuario'

// Nunca expõe passwordHash.
const USER_SELECT = {
  id: true,
  organizationId: true,
  email: true,
  name: true,
  role: true,
  status: true,
  mustChangePassword: true,
  lastLoginAt: true,
  // LGPD (P-03, Etapa 6): a tela de Usuários mostra a chave "ver dados pessoais"
  podeVerDadosPessoais: true,
  // S-08: a tela mostra quem tem segundo fator (a data, nunca o segredo)
  segundoFatorAtivadoEm: true,
  createdAt: true,
  updatedAt: true,
} as const

/** Quem fez a alteração (da sessão, nunca do pedido). */
export interface AutorDaAlteracao {
  sub: string
  name: string
}

type Tx = Prisma.TransactionClient

const SERIALIZAVEL = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }

/** Duas alterações de usuário ao mesmo tempo, em transação serializável: o SQL Server
 *  escolhe uma para desistir, e o Prisma devolve P2034. */
function conflitoDeSerializacao(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034'
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  list(organizationId: string) {
    return this.prisma.user.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
      select: USER_SELECT,
    })
  }

  /** Seletor de pessoas: busca no servidor por nome/e-mail, ou nomes por ids — ver
   *  `usuarios-selecionaveis.ts`. Qualquer autenticado: só id/nome/e-mail de ATIVOS. */
  selectable(organizationId: string, params: ParametrosSelecionaveis = {}) {
    return this.prisma.user.findMany({
      ...consultaDeSelecionaveis(organizationId, params),
      select: { id: true, name: true, email: true },
    })
  }

  private async getOwned(organizationId: string, id: string, db: Tx | PrismaService = this.prisma) {
    const user = await db.user.findFirst({ where: { id, organizationId } })
    if (!user) throw new NotFoundException('Usuário não encontrado')
    return user
  }

  private async registrar(
    db: Tx,
    organizationId: string,
    userId: string,
    autor: AutorDaAlteracao,
    evento: EventoDoUsuario,
    mudancas: MudancaDoUsuario[] = [],
  ) {
    await db.userAuditLog.create({
      data: {
        organizationId,
        userId,
        autorId: autor.sub,
        autor: autor.name,
        evento,
        changes: JSON.stringify(mudancas),
      },
    })
  }

  /** Sessões derrubadas DENTRO da transação da alteração: a versão nova e a revogação
   *  dos refresh entram junto com o papel/status/senha, ou nada entra. */
  private async revogarRefresh(db: Tx, userId: string) {
    await db.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    })
  }

  async create(organizationId: string, dto: CreateUserDto, autor: AutorDaAlteracao) {
    const email = normalizeEmail(dto.email)
    assertStrongPassword(dto.password, email)
    /* E-mail único no SISTEMA, não só na organização (S-47): o login é por e-mail, sem
       escolher a organização, e dois cadastros com o mesmo e-mail tornariam ambíguo quem
       está entrando. A mensagem é a mesma do caso da própria organização: dizer "existe
       em outra" contaria a um admin que alguém de fora usa o sistema. */
    const exists = await this.prisma.user.findFirst({ where: { email }, select: { id: true } })
    if (exists) throw new ConflictException('Já existe um usuário com esse e-mail')
    const passwordHash = await hashPassword(dto.password)
    return this.prisma.$transaction(async (tx) => {
      const criado = await tx.user.create({
        data: {
          organizationId,
          email,
          name: dto.name.trim(),
          role: dto.role ?? 'user',
          passwordHash,
          // A senha foi definida pelo admin, então outra pessoa a conhece: vale só para o
          // primeiro acesso, e o servidor exige a troca (S-05).
          mustChangePassword: true,
        },
        select: USER_SELECT,
      })
      await this.registrar(tx, organizationId, criado.id, autor, 'CRIADO', [
        { campo: 'role', antes: '', depois: criado.role },
        { campo: 'status', antes: '', depois: criado.status },
      ])
      return criado
    })
  }

  async update(organizationId: string, id: string, dto: UpdateUserDto, autor: AutorDaAlteracao) {
    try {
      /* Serializável (S-24): a contagem de admins e a gravação ficam na mesma transação.
         Sem isso, duas pessoas rebaixando os dois últimos admins ao mesmo tempo passariam
         as duas pela conferência e deixariam a organização sem administrador. */
      const { atualizado, derrubou } = await this.prisma.$transaction(async (tx) => {
        const alvo = await this.getOwned(organizationId, id, tx)
        await this.assertNotLastAdmin(tx, organizationId, alvo, dto)
        const mudancas = mudancasDoUsuario(alvo, dto)
        const derrubou = derrubaSessoes(mudancas)
        const atualizado = await tx.user.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(dto.role !== undefined ? { role: dto.role } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            // Papel ou status mudou: as sessões abertas morrem na próxima requisição (S-16).
            ...(derrubou ? { sessionVersion: { increment: 1 } } : {}),
          },
          select: USER_SELECT,
        })
        if (derrubou) await this.revogarRefresh(tx, id)
        if (mudancas.length)
          await this.registrar(tx, organizationId, id, autor, eventoDaMudanca(mudancas), mudancas)
        return { atualizado, derrubou }
      }, SERIALIZAVEL)
      if (derrubou) cacheDeSessao.esquecer(id)
      return atualizado
    } catch (e) {
      if (conflitoDeSerializacao(e)) {
        throw new ConflictException(
          'Outra alteração de usuário aconteceu ao mesmo tempo. Tente de novo.',
        )
      }
      throw e
    }
  }

  async changePassword(
    organizationId: string,
    id: string,
    password: string,
    autor: AutorDaAlteracao,
  ) {
    const target = await this.getOwned(organizationId, id)
    assertStrongPassword(password, target.email)
    const passwordHash = await hashPassword(password)
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        // Redefinida pelo admin = provisória: a pessoa escolhe a dela no próximo acesso.
        data: { passwordHash, mustChangePassword: true, sessionVersion: { increment: 1 } },
      })
      await this.revogarRefresh(tx, id)
      await this.registrar(tx, organizationId, id, autor, 'SENHA_REDEFINIDA')
    })
    cacheDeSessao.esquecer(id)
    return { ok: true }
  }

  /** Redefine o segundo fator de outra pessoa (perdeu o celular, S-08): apaga o segredo e
   *  os códigos de recuperação e derruba as sessões, tudo na transação da trilha. No
   *  próximo login a pessoa entra só com a senha e, se for admin, é obrigada a cadastrar
   *  de novo antes de qualquer outra coisa. */
  async redefinirSegundoFator(organizationId: string, id: string, autor: AutorDaAlteracao) {
    const alvo = await this.getOwned(organizationId, id)
    if (!alvo.segundoFatorAtivadoEm && !alvo.segundoFatorPendente) {
      throw new BadRequestException('Esta pessoa não tem segundo fator cadastrado.')
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { ...SEM_SEGUNDO_FATOR, sessionVersion: { increment: 1 } },
      })
      await tx.codigoDeRecuperacao.deleteMany({ where: { userId: id } })
      await tx.desafioDeSegundoFator.deleteMany({ where: { userId: id } })
      await this.revogarRefresh(tx, id)
      await this.registrar(tx, organizationId, id, autor, 'SEGUNDO_FATOR_REDEFINIDO')
    })
    cacheDeSessao.esquecer(id)
    return { ok: true }
  }

  /** Impede deixar o tenant sem nenhum administrador ativo. Roda DENTRO da transação
   *  serializável do update (S-24). */
  private async assertNotLastAdmin(
    tx: Tx,
    organizationId: string,
    target: { id: string; role: string; status: string },
    dto: UpdateUserDto,
  ) {
    const losesAdmin =
      target.role === 'admin' &&
      target.status === 'ATIVO' &&
      ((dto.role !== undefined && dto.role !== 'admin') || dto.status === 'INATIVO')
    if (!losesAdmin) return
    const others = await tx.user.count({
      where: { organizationId, role: 'admin', status: 'ATIVO', id: { not: target.id } },
    })
    if (others === 0) {
      throw new BadRequestException('Não é possível remover o último administrador ativo')
    }
  }
}
